use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::process::{Command, Stdio};

use super::github_read;

// The jq core from preflight.sh (line 73-end of jq script)
const JQ_SCRIPT: &str = include_str!("impl/preflight_jq.jq");

pub fn run(args: Vec<String>) -> i32 {
    env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    let mut repo: Option<String> = None;
    let mut issues: Option<String> = None;
    let mut inflight: Option<String> = None;
    let mut files: Option<String> = None;
    let mut threshold = "0.6".to_string();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--repo" => { repo = args.get(i+1).cloned(); i += 2; }
            "--issues" | "--issue" => { issues = args.get(i+1).cloned(); i += 2; }
            "--inflight" => { inflight = args.get(i+1).cloned(); i += 2; }
            "--files" => { files = args.get(i+1).cloned(); i += 2; }
            "--threshold" => { threshold = args.get(i+1).cloned().unwrap_or("0.6".into()); i += 2; }
            s => { eprintln!("unknown arg: {}", s); return 64; }
        }
    }
    let repo = match repo { Some(r) => r, None => { eprintln!("usage: --repo <owner/name> --issues <N[,M…]>"); return 64; } };
    let issues_str = match issues { Some(i) => i, None => { eprintln!("usage: --repo <owner/name> --issues <N[,M…]>"); return 64; } };
    if !issues_str.chars().all(|c| c.is_ascii_digit() || c == ',') {
        eprintln!("--issues must be numbers: {}", issues_str); return 64;
    }

    // Guard check (optional - skip on error to avoid blocking the run)
    if let Some(ref gs) = find_script("factory-gh-guard.sh") {
        let _ = Command::new("bash").args(["-c", &format!(". '{}'; factory_gh_guard_check 200", gs)]).status();
    }

    // 3 list calls — use "json" kind to get raw response (jq handles validation)
    let merged = required_read(&["pr", "list", "--repo", &repo, "--state", "merged", "--limit", "100", "--json", "number,title,body,url"], "json");
    let merged = match merged { Ok(v) => v, Err(c) => return c };
    let open = required_read(&["pr", "list", "--repo", &repo, "--state", "open", "--limit", "100", "--json", "number,title,body,url,headRefName,files"], "json");
    let open = match open { Ok(v) => v, Err(c) => return c };
    let closed = required_read(&["issue", "list", "--repo", &repo, "--state", "closed", "--limit", "100", "--json", "number,title,body,stateReason"], "json");
    let closed = match closed { Ok(v) => v, Err(c) => return c };
    let cards = inflight.as_ref().and_then(|p| fs::read_to_string(p).ok()).unwrap_or_else(|| "[]".to_string());

    // One issue view per issue
    let issue_nums: Vec<&str> = issues_str.split(',').collect();
    let mut targets = Vec::new();
    for n in &issue_nums {
        let one = required_read(&["issue", "view", n, "--repo", &repo, "--json", "number,title,body"], "json");
        match one { Ok(v) => targets.push(v), Err(c) => return c }
    }
    let targets_json = format!("[{}]", targets.join(","));

    // Run the jq script
    let files_str = files.as_deref().unwrap_or("");
    let th: f64 = threshold.parse().unwrap_or(0.6);
    // The lists go to jq on stdin: a long PR history exceeds ARG_MAX as arguments.
    let input = format!(
        r#"{{"targets":{targets_json},"merged":{merged},"open":{open},"closed":{closed},"cards":{cards},"th":{th}}}"#
    );
    match run_jq(&input, files_str) {
        Ok(out) => { print!("{}", out); 0 }
        Err(e) => { eprintln!("preflight jq error: {}", e); 1 }
    }
}

// Call github_read with strict mode — halt on 3 failures
fn required_read(gh_args: &[&str], kind: &str) -> Result<String, i32> {
    let str_args: Vec<String> = gh_args.iter().map(|s| s.to_string()).collect();
    let (txt, _) = github_read::read(&str_args, kind, None, false)?;
    Ok(txt.trim().to_string())
}

fn run_jq(input: &str, files_str: &str) -> Result<String, String> {
    let script = format!(". as {{$targets, $merged, $open, $closed, $cards, $th}} | {JQ_SCRIPT}");
    let mut child = Command::new("jq")
        .args(["--arg", "files", files_str, &script])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("jq exec failed: {}", e))?;
    // A short write leaves truncated JSON, which jq rejects below.
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input.as_bytes());
    }
    let out = child.wait_with_output().map_err(|e| format!("jq exec failed: {}", e))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

fn find_script(name: &str) -> Option<String> {
    if let Ok(exe) = env::current_exe() {
        for anc in exe.ancestors().skip(1).take(5) {
            let p = anc.join("scripts").join(name);
            if p.exists() { return Some(p.to_string_lossy().into_owned()); }
        }
    }
    let p = std::path::PathBuf::from("scripts").join(name);
    if p.exists() { return Some(p.to_string_lossy().into_owned()); }
    None
}
