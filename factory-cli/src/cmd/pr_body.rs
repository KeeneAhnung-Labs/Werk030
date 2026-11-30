use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::process::Command;

use super::github_read;

const BLOCKS: &[&str] = &["redcheck", "status", "problem", "solution", "ac", "history", "visual", "risk"];

// The block-splice logic from pr-body.sh (embedded Python)
const SPLICE_PY: &str = r#"
import sys
old_path, src_path, block, mode, order = sys.argv[1:6]
order = order.split()
body = open(old_path, encoding="utf-8").read()
content = open(src_path, encoding="utf-8").read().strip("\n")
open_m, close_m = f"<!-- factory:{block} -->", f"<!-- /factory:{block} -->"

def find(name, text):
    o, c = f"<!-- factory:{name} -->", f"<!-- /factory:{name} -->"
    i = text.find(o)
    if i < 0: return None
    j = text.find(c, i)
    return None if j < 0 else (i, j + len(c))

span = find(block, body)
if span:
    inner = body[span[0] + len(open_m):span[1] - len(close_m)].strip("\n")
    if mode == "append":
        lines = inner.split("\n") if inner else []
        tail = []
        if lines and lines[-1].strip() == "</details>":
            tail = [lines.pop()]
            while lines and not lines[-1].strip():
                tail.insert(0, lines.pop())
        for l in content.split("\n"):
            if l.strip() and l in lines: continue
            lines.append(l)
        inner = "\n".join(lines + tail).strip("\n")
    else:
        inner = content
    out = body[:span[0]] + f"{open_m}\n{inner}\n{close_m}" + body[span[1]:]
else:
    new_block = f"{open_m}\n{content}\n{close_m}"
    idx = order.index(block)
    pos = None
    for later in order[idx + 1:]:
        s = find(later, body)
        if s:
            pos = s[0]
            out = body[:pos] + new_block + "\n\n" + body[pos:]
            break
    if pos is None:
        for earlier in reversed(order[:idx]):
            s = find(earlier, body)
            if s:
                pos = s[1]
                out = body[:pos] + "\n\n" + new_block + body[pos:]
                break
    if pos is None:
        out = (body.rstrip("\n") + "\n\n" if body.strip() else "") + new_block + "\n"
sys.stdout.write(out)
"#;

pub fn run(args: Vec<String>) -> i32 {
    env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    if args.iter().any(|a| a == "--skeleton") { return skeleton(); }
    if args.iter().any(|a| a == "--time") {
        return time_mode(args.iter().find(|a| *a == "--config")
            .and_then(|_| args.windows(2).find(|w| w[0] == "--config").map(|w| w[1].clone())));
    }

    let mut pr: Option<String> = None;
    let mut block: Option<String> = None;
    let mut head: Option<String> = None;
    let mut body_file: Option<String> = None;
    let mut append_file: Option<String> = None;
    let mut repo: Option<String> = None;
    let mut dry = false;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--pr" => { pr = args.get(i+1).cloned(); i += 2; }
            "--block" => { block = args.get(i+1).cloned(); i += 2; }
            "--expect-head" => { head = args.get(i+1).cloned(); i += 2; }
            "--body-file" => { body_file = args.get(i+1).cloned(); i += 2; }
            "--append-file" => { append_file = args.get(i+1).cloned(); i += 2; }
            "--repo" => { repo = args.get(i+1).cloned(); i += 2; }
            "--config" => { i += 2; } // consumed above
            "--dry-run" => { dry = true; i += 1; }
            _ => { i += 1; }
        }
    }

    let pr = match pr { Some(p) => p, None => { eprintln!("pr-body: --pr is required"); return 64; } };
    let block = match block { Some(b) => b, None => { eprintln!("pr-body: --block is required"); return 64; } };
    if !BLOCKS.contains(&block.as_str()) {
        eprintln!("pr-body: --block must be one of: {} (got: {})", BLOCKS.join(" "), block); return 64;
    }
    if body_file.is_some() && append_file.is_some() {
        eprintln!("pr-body: use --body-file or --append-file, not both"); return 64;
    }
    let src = body_file.as_ref().or(append_file.as_ref());
    let src = match src { Some(s) => s.clone(), None => { eprintln!("pr-body: --body-file or --append-file is required"); return 64; } };
    if !std::path::Path::new(&src).exists() { eprintln!("pr-body: cannot read {}", src); return 66; }
    if !dry && head.is_none() { eprintln!("pr-body: --expect-head <sha> is required (the PR head your edit is based on)"); return 64; }

    // Read PR metadata - endpoint first, then --jq (matches gh stub patterns)
    let endpoint = if let Some(ref r) = repo {
        let r2 = r.trim_end_matches(".git");
        let r2 = r2.strip_prefix("https://github.com/").unwrap_or(r2);
        let r2 = r2.strip_prefix("git@github.com:").unwrap_or(r2);
        format!("repos/{}/pulls/{}", r2, pr)
    } else {
        format!("repos/{{owner}}/{{repo}}/pulls/{}", pr)
    };
    // Set GH_REPO if repo provided
    if let Some(ref r) = repo {
        let r2 = r.trim_end_matches(".git");
        let r2 = r2.strip_prefix("https://github.com/").unwrap_or(r2);
        let r2 = r2.strip_prefix("git@github.com:").unwrap_or(r2);
        env::set_var("GH_REPO", r2);
    }
    let gh_args: Vec<String> = ["api", &endpoint, "--jq", "{headRefOid: .head.sha, body: (.body // \"\")}"]
        .iter().map(|s| s.to_string()).collect();
    let (meta_txt, _) = match github_read::read(&gh_args, "body", None, false) {
        Ok(r) => r,
        Err(code) => return code,
    };
    let meta: serde_json::Value = serde_json::from_str(&meta_txt).unwrap_or_default();
    let now_sha = meta.get("headRefOid").and_then(serde_json::Value::as_str).unwrap_or("");
    let old_body = meta.get("body").and_then(serde_json::Value::as_str).unwrap_or("");

    if let Some(ref h) = head {
        if !now_sha.starts_with(h.as_str()) {
            eprintln!("pr-body: PR #{} head is {}, not {} — re-read the PR and redo the edit", pr, now_sha, h);
            return 6;
        }
    }

    // Write old body to temp, run splice
    let tmp_dir = std::env::temp_dir();
    let old_tmp = tmp_dir.join(format!("pr-body-old-{}.md", std::process::id()));
    let new_tmp = tmp_dir.join(format!("pr-body-new-{}.md", std::process::id()));
    let py_tmp = tmp_dir.join(format!("pr-body-splice-{}.py", std::process::id()));
    let _cleanup = scopeguard(|| { let _ = fs::remove_file(&old_tmp); let _ = fs::remove_file(&new_tmp); let _ = fs::remove_file(&py_tmp); });

    fs::write(&old_tmp, old_body).unwrap_or_default();
    fs::write(&py_tmp, SPLICE_PY).unwrap_or_default();
    let mode_flag = if append_file.is_some() { "append" } else { "replace" };
    let status = Command::new("python3")
        .arg(&py_tmp)
        .arg(&old_tmp).arg(&src).arg(&block).arg(mode_flag).arg(BLOCKS.join(" "))
        .stdout(std::process::Stdio::piped()).status();
    // Use python3 -c for the splice
    let new_body_out = Command::new("python3")
        .arg(&py_tmp)
        .arg(&old_tmp).arg(&src).arg(&block).arg(mode_flag).arg(BLOCKS.join(" "))
        .output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    drop(status);

    if dry { print!("{}", new_body_out); return 0; }
    if old_body == new_body_out.trim_end_matches('\n') || old_body == new_body_out { println!("unchanged"); return 0; }

    if let Err(code) = github_read::check_halt() { return code; }
    let patch_endpoint = if let Some(ref r) = repo {
        let r2 = r.trim_end_matches(".git");
        let r2 = r2.strip_prefix("https://github.com/").unwrap_or(r2);
        format!("repos/{}/pulls/{}", r2, pr)
    } else {
        format!("repos/{{owner}}/{{repo}}/pulls/{}", pr)
    };
    let patch_ok = Command::new("gh")
        .args(["api", "-X", "PATCH", &patch_endpoint, "--input", "-"])
        .stdin(std::process::Stdio::piped())
        .spawn()
        .and_then(|mut child| {
            if let Some(mut stdin) = child.stdin.take() {
                let body_json = serde_json::json!({"body": new_body_out});
                let _ = stdin.write_all(body_json.to_string().as_bytes());
            }
            child.wait()
        })
        .map(|s| s.success()).unwrap_or(false);

    if patch_ok { println!("updated"); 0 }
    else {
        github_read::halt(&format!("PR body update outcome unknown for #{}", pr), 1, None)
    }
}

fn skeleton() -> i32 {
    for b in BLOCKS {
        if *b == "redcheck" { continue; }
        if *b == "history" {
            println!("<!-- factory:history -->\n<details><summary>Iteration history</summary>\n\n| Lane | Done | Time | Details |\n|---|---|---|---|\n\n</details>\n<!-- /factory:history -->\n");
            continue;
        }
        println!("<!-- factory:{} -->\n<!-- /factory:{} -->\n", b, b);
    }
    0
}

fn time_mode(config: Option<String>) -> i32 {
    let tz = config.and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("timezone").and_then(serde_json::Value::as_str).map(String::from));
    let out = if let Some(ref tzv) = tz {
        Command::new("date").args(["+%b %e, %H:%M %Z"])
            .env("TZ", tzv).output()
    } else {
        Command::new("date").args(["+%b %e, %H:%M %Z"]).output()
    };
    let s = out.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned()).unwrap_or_default();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    println!("{}", s);
    0
}

struct _Cleanup<F: FnOnce()>(Option<F>);
impl<F: FnOnce()> Drop for _Cleanup<F> {
    fn drop(&mut self) { if let Some(f) = self.0.take() { f(); } }
}
fn scopeguard<F: FnOnce()>(f: F) -> _Cleanup<F> { _Cleanup(Some(f)) }
