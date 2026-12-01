use serde_json::Value;
use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use super::github_read;

fn now_secs() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0) }

struct LockGuard { path: PathBuf }

impl LockGuard {
    fn acquire(lock_dir: &Path, timeout: i64, stale_after: i64) -> Option<Self> {
        let mut waited = 0i64;
        loop {
            if fs::create_dir(lock_dir).is_ok() {
                let _ = fs::write(lock_dir.join("at"), now_secs().to_string());
                let _ = fs::write(lock_dir.join("pid"), std::process::id().to_string());
                return Some(LockGuard { path: lock_dir.to_owned() });
            }
            // Check if stale
            if let Ok(s) = fs::read_to_string(lock_dir.join("at")) {
                if let Ok(at) = s.trim().parse::<i64>() {
                    let age = now_secs() - at;
                    if age > stale_after {
                        let pid = fs::read_to_string(lock_dir.join("pid")).unwrap_or_else(|_| "?".into());
                        eprintln!("[merge-gate] reaping a lock abandoned {}s ago (stale-after {}s) by pid {}", age, stale_after, pid.trim());
                        let _ = fs::remove_dir_all(lock_dir);
                        continue;
                    }
                }
            }
            if waited >= timeout { return None; }
            std::thread::sleep(std::time::Duration::from_secs(5));
            waited += 5;
        }
    }
}

impl Drop for LockGuard {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.path); }
}

fn say(pr: &str, msg: &str) { eprintln!("[merge-gate #{}] {}", pr, msg); }

fn find_script(here: &Path, name: &str) -> PathBuf { here.join(name) }

fn pr_head(github_read_path: &str, pr: &str, repo: &str) -> Result<(String, String), i32> {
    let mut args = vec!["pr".to_string(), "view".to_string(), pr.to_string(),
        "--json".to_string(), "headRefName,headRefOid".to_string(), "-q".to_string(),
        ".headRefName + \" \" + .headRefOid".to_string()];
    if !repo.is_empty() { args.push("--repo".to_string()); args.push(repo.to_string()); }
    // Use python github-read if available, otherwise call gh directly
    let txt = if !github_read_path.is_empty() && Path::new(github_read_path).exists() {
        let full_args: Vec<String> = std::iter::once("--kind".to_string())
            .chain(std::iter::once("head".to_string()))
            .chain(std::iter::once("--".to_string()))
            .chain(args).collect();
        let full_path_args: Vec<String> = std::iter::once(github_read_path.to_string())
            .chain(full_args).collect();
        let out = Command::new("python3").args(&full_path_args).output().map_err(|_| 1i32)?;
        if !out.status.success() { return Err(out.status.code().unwrap_or(1)); }
        String::from_utf8_lossy(&out.stdout).into_owned()
    } else {
        // Use factory github-read
        let (txt, _) = github_read::read(&args, "head", None, false).map_err(|e| e)?;
        txt
    };
    let txt = txt.trim();
    let mut parts = txt.splitn(2, ' ');
    let head_ref = parts.next().unwrap_or("").to_string();
    let head_sha = parts.next().unwrap_or("").to_string();
    if head_sha.is_empty() { return Err(1); }
    Ok((head_ref, head_sha))
}

fn pr_state(github_read_path: &str, pr: &str, repo: &str) -> Result<Value, i32> {
    let mut args = vec!["pr".to_string(), "view".to_string(), pr.to_string(),
        "--json".to_string(), "state,mergeCommit,headRefOid".to_string()];
    if !repo.is_empty() { args.push("--repo".to_string()); args.push(repo.to_string()); }
    if !github_read_path.is_empty() && Path::new(github_read_path).exists() {
        let full: Vec<String> = ["python3", github_read_path, "--kind", "merge-state", "--"].iter().map(|s| s.to_string()).chain(args).collect();
        let out = Command::new(&full[0]).args(&full[1..]).output().map_err(|_| 1i32)?;
        if !out.status.success() { return Err(out.status.code().unwrap_or(1)); }
        serde_json::from_slice(&out.stdout).map_err(|_| 1i32)
    } else {
        let (_, v) = github_read::read(&args, "merge-state", None, false)?;
        Ok(v)
    }
}

pub fn run(args: Vec<String>) -> i32 {
    // Fixed read commands: a malformed payload is GitHub's, so it halts (#32)
    env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    let mut config_path: Option<String> = None;
    let mut pr: Option<String> = None;
    let mut expect_head: Option<String> = None;
    let mut subject: Option<String> = None;
    let mut body_file: Option<String> = None;
    let mut lock_timeout: i64 = 1800;
    let mut stale_after: Option<i64> = None;
    let mut dry = false;
    let mut scripts_dir: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--config" => { config_path = args.get(i + 1).cloned(); i += 2; }
            "--pr" => { pr = args.get(i + 1).cloned(); i += 2; }
            "--expect-head" => { expect_head = args.get(i + 1).cloned(); i += 2; }
            "--subject" => { subject = args.get(i + 1).cloned(); i += 2; }
            "--body-file" => { body_file = args.get(i + 1).cloned(); i += 2; }
            "--lock-timeout" => { lock_timeout = args.get(i + 1).and_then(|s| s.parse().ok()).unwrap_or(1800); i += 2; }
            "--stale-after" => { stale_after = args.get(i + 1).and_then(|s| s.parse().ok()); i += 2; }
            "--dry-run" => { dry = true; i += 1; }
            "--scripts-dir" => { scripts_dir = args.get(i + 1).cloned(); i += 2; }
            s => { eprintln!("unknown arg: {}", s); return 64; }
        }
    }

    let cfg_path = match config_path { Some(p) => p, None => { eprintln!("config not found: <unset>"); return 66; } };
    if !Path::new(&cfg_path).exists() { eprintln!("config not found: {}", cfg_path); return 66; }
    let pr_num = match pr { Some(p) => p, None => { eprintln!("--pr <number> is required"); return 64; } };
    if let Some(ref bf) = body_file { if !Path::new(bf).exists() { eprintln!("--body-file not readable: {}", bf); return 66; } }

    let stale_floor: i64 = 1800;
    let stale_after = stale_after.unwrap_or_else(|| (lock_timeout * 3).max(stale_floor));

    let cfg_text = match fs::read_to_string(&cfg_path) { Ok(s) => s, Err(_) => { eprintln!("config not found: {}", cfg_path); return 66; } };
    let cfg: Value = match serde_json::from_str(&cfg_text) { Ok(v) => v, Err(e) => { eprintln!("config parse error: {}", e); return 66; } };

    // Determine scripts directory
    let here = scripts_dir.as_ref().map(PathBuf::from).unwrap_or_else(|| {
        env::current_exe().ok().and_then(|e| {
            for anc in e.ancestors().skip(1).take(5) {
                let p = anc.join("scripts");
                if p.exists() { return Some(p); }
            }
            None
        }).unwrap_or_else(|| PathBuf::from("scripts"))
    });
    let vr_script = here.join("factory-verification-ready.py");
    let github_read_script = here.join("factory-github-read.py");
    let github_read_path = if github_read_script.exists() { github_read_script.to_string_lossy().into_owned() } else { String::new() };
    let merge_policy_script = here.join("factory-merge-policy.py");
    let approval_script = here.join("factory-approval.py");

    // verification-ready check (before lock)
    if vr_script.exists() {
        let status = Command::new("python3").arg(&vr_script).arg("--config").arg("-")
            .stdin(std::process::Stdio::piped()).spawn()
            .ok().and_then(|mut child| {
                if let Some(mut stdin) = child.stdin.take() { let _ = stdin.write_all(cfg_text.as_bytes()); }
                child.wait().ok()
            });
        if let Some(s) = status { if !s.success() { return s.code().unwrap_or(9); } }
    }

    let base = cfg.get("base_branch").and_then(Value::as_str).unwrap_or("main").to_string();
    let repo = cfg.pointer("/repo/remote").and_then(Value::as_str).unwrap_or("")
        .to_string().trim_end_matches(".git").to_string();
    let repo = regex::Regex::new(r"^(?:https?://github\.com/|git@github\.com:)").unwrap().replace(&repo, "").to_string();
    let repo_path = cfg.pointer("/repo/path").and_then(Value::as_str).unwrap_or(".").to_string();

    // Parse verify_commands, filtering out blank/null/NUL entries
    let verify: Vec<String> = cfg.get("verify_commands").and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_str)
            .filter(|s| s.chars().any(|c| c != ' ' && c != '\t' && c != '\n' && c != '\r' && c != '\0'))
            .filter(|s| !s.contains('\0'))
            .map(String::from).collect())
        .unwrap_or_default();
    if verify.is_empty() {
        eprintln!("verification-readiness: verify_commands yielded no usable shell commands; repair the project config and restart the board.");
        return 9;
    }

    if let Err(code) = github_read::check_halt() { return code; }

    let lock_dir = PathBuf::from(&repo_path).join(".claude/factory-board/inflight/merge.lock");
    if let Some(parent) = lock_dir.parent() { let _ = fs::create_dir_all(parent); }

    let _lock = match LockGuard::acquire(&lock_dir, lock_timeout, stale_after) {
        Some(l) => l,
        None => { say(&pr_num, &format!("could not take the merge lock within {}s", lock_timeout)); return 4; }
    };
    say(&pr_num, &format!("lock taken; verifying against {} as it is now", base));

    // HEAD guard
    let (head_ref, head_sha) = match pr_head(&github_read_path, &pr_num, &repo) {
        Ok(r) => r,
        Err(_) => { say(&pr_num, "could not read the PR head from GitHub"); return 1; }
    };
    let state_val = match pr_state(&github_read_path, &pr_num, &repo) {
        Ok(v) => v,
        Err(code) => return code,
    };
    if state_val.get("state").and_then(Value::as_str) == Some("MERGED") {
        say(&pr_num, "already merged; no verification, migration, or merge is repeated"); return 0;
    }
    if state_val.get("state").and_then(Value::as_str) != Some("OPEN") {
        say(&pr_num, "PR is closed; refusing merge"); return 3;
    }
    if let Some(ref exp) = expect_head {
        if !head_sha.starts_with(exp.as_str()) {
            say(&pr_num, &format!("head moved: reviewed {}, PR head is now {}", exp, head_sha));
            say(&pr_num, "the review evidence is void — send the card back to Review");
            return 6;
        }
    } else {
        say(&pr_num, &format!("WARNING: no --expect-head; pinning the head read now ({}), not the reviewed one", head_sha));
    }

    // Merge policy
    let (meta_tmp, diff_tmp) = (tempfile(), tempfile());
    if meta_tmp.is_none() || diff_tmp.is_none() { return 1; }
    let (meta_path, diff_path) = (meta_tmp.unwrap(), diff_tmp.unwrap());

    if let Err(code) = fetch_pr_json(&github_read_path, &pr_num, &repo, "metadata", "labels,files,additions,deletions,changedFiles,body", &meta_path) {
        if code == github_read::HALTED { return code; }
        println!("human-gate: policy — could not classify the PR (unreadable metadata)");
        say(&pr_num, "merge policy could not be evaluated — a human merges this one"); return 7;
    }
    if let Err(code) = fetch_pr_diff(&github_read_path, &pr_num, &repo, &meta_path, &diff_path) {
        if code == github_read::HALTED { return code; }
        println!("human-gate: policy — could not classify the PR (unreadable metadata)");
        say(&pr_num, "merge policy could not be evaluated — a human merges this one"); return 7;
    }

    let plan = run_merge_policy(&merge_policy_script, &cfg_path, &meta_path, &diff_path);
    let plan = match plan { Ok(p) => p, Err(_) => { println!("human-gate: policy — could not classify the PR (unreadable metadata)"); say(&pr_num, "merge policy could not be evaluated — a human merges this one"); return 7; } };

    let human: Vec<&str> = plan.get("human").and_then(Value::as_array).unwrap_or(&vec![])
        .iter().filter_map(|h| {
            let cat = h.get("category").and_then(Value::as_str)?;
            let why = h.get("why").and_then(Value::as_str)?;
            Some((cat, why))
        }).map(|(c, w)| Box::leak(format!("human-gate: {} — {}", c, w).into_boxed_str()) as &str)
        .collect();
    let needs_you: Vec<String> = plan.get("needs_you").and_then(Value::as_array).unwrap_or(&vec![])
        .iter().filter_map(Value::as_str).map(String::from).collect();

    let mut approved = false;
    if !human.is_empty() || !needs_you.is_empty() {
        approved = check_approval(&approval_script, &repo, &pr_num, &head_sha, &plan);
        if let Err(code) = github_read::check_halt() { return code; }
    }

    if !human.is_empty() && !approved {
        for h in &human { println!("{}", h); }
        for n in &needs_you { println!("needs-you: {}", n); }
        request_approval(&approval_script, &repo, &pr_num, &head_sha, &plan);
        say(&pr_num, "merge policy: waiting for a trusted human to approve this exact head");
        return 7;
    }

    // Fetch and merge base
    let _ = Command::new("git").args(["-C", &repo_path, "fetch", "origin", &head_ref, &base, "--quiet"]).status();
    let scratch = std::env::temp_dir().join(format!("factory-merge-scratch-{}", std::process::id()));
    let _ = fs::create_dir_all(&scratch);
    let _scratch_guard = ScratchGuard { repo: repo_path.clone(), path: scratch.clone() };
    let wt_ok = Command::new("git")
        .args(["-C", &repo_path, "worktree", "add", "--detach", &scratch.to_string_lossy(), &head_sha, "--quiet"])
        .status().map(|s| s.success()).unwrap_or(false);
    if !wt_ok { say(&pr_num, &format!("could not create a scratch worktree for {}@{}", head_ref, head_sha)); return 5; }
    let merge_ok = Command::new("git").args(["-C", &scratch.to_string_lossy(), "merge", &format!("origin/{}", base), "--no-edit", "--quiet"]).status().map(|s| s.success()).unwrap_or(false);
    if !merge_ok {
        let conflicts = Command::new("git").args(["-C", &scratch.to_string_lossy(), "diff", "--name-only", "--diff-filter=U"])
            .output().map(|o| String::from_utf8_lossy(&o.stdout).replace('\n', " ")).unwrap_or_default();
        say(&pr_num, &format!("the base does not merge in cleanly — conflicts: {}", conflicts));
        say(&pr_num, "this is a rebase pass for the Builder lane, not a Blocked card");
        return 5;
    }

    // Run verify commands
    for cmd in &verify {
        say(&pr_num, &format!("verify: {}", cmd));
        let log_path = scratch.join(".verify.log");
        let log_file = fs::File::create(&log_path).ok();
        let status = Command::new("sh").args(["-c", cmd]).current_dir(&scratch)
            .stdout(log_file.as_ref().map(|_| std::process::Stdio::piped()).unwrap_or_else(std::process::Stdio::null))
            .stderr(log_file.as_ref().map(|_| std::process::Stdio::piped()).unwrap_or_else(std::process::Stdio::null))
            .status().map(|s| s.success()).unwrap_or(false);
        if !status {
            say(&pr_num, &format!("FAILED: {}", cmd));
            if let Ok(log) = fs::read_to_string(&log_path) { for line in log.lines().rev().take(30).collect::<Vec<_>>().iter().rev() { eprintln!("{}", line); } }
            say(&pr_num, &format!("the branch is stale against {} — send it back to Build for a rebase pass", base));
            return 2;
        }
    }
    say(&pr_num, &format!("verified green against {} ({} command(s))", base, verify.len()));
    if let Err(code) = github_read::check_halt() { return code; }

    // Migrations
    let migrations: Vec<String> = plan.get("migrations").and_then(Value::as_array).unwrap_or(&vec![])
        .iter().filter_map(Value::as_str).map(String::from).collect();
    let mut failed_needs: Vec<String> = needs_you.clone();
    if !migrations.is_empty() {
        say(&pr_num, &format!("migrations in this PR: {}", migrations.join(" ")));
        for item in plan.get("run").and_then(Value::as_array).unwrap_or(&vec![]) {
            let env_name = item.get("env").and_then(Value::as_str).unwrap_or("");
            let cmd = item.get("cmd").and_then(Value::as_str).unwrap_or("");
            if cmd.is_empty() { continue; }
            if dry { say(&pr_num, &format!("dry run: would migrate {}: {}", env_name, cmd)); continue; }
            say(&pr_num, &format!("migrate {}: {}", env_name, cmd));
            if let Err(code) = github_read::check_halt() { return code; }
            let ok = Command::new("sh").args(["-c", cmd]).current_dir(&scratch).status().map(|s| s.success()).unwrap_or(false);
            if !ok { say(&pr_num, &format!("FAILED: migrate {}", env_name)); failed_needs.push(format!("{}   # {}: failed in the merge gate — fix, run it, then mark done", cmd, env_name)); }
        }
    }
    if !failed_needs.is_empty() {
        if approved && needs_you.len() == failed_needs.len() {
            say(&pr_num, "a trusted human confirmed the current head and human steps");
        } else {
            for n in &failed_needs { println!("needs-you: {}", n); }
            request_approval(&approval_script, &repo, &pr_num, &head_sha, &plan);
            say(&pr_num, "🙋 needs you before this merges — card → Blocked with the commands above");
            return 8;
        }
    }

    if approved {
        // Re-read policy and re-check approval before merging
        let _ = fetch_pr_json(&github_read_path, &pr_num, &repo, "metadata", "labels,files,additions,deletions,changedFiles,body", &meta_path);
        if let Ok(refreshed) = run_merge_policy(&merge_policy_script, &cfg_path, &meta_path, &diff_path) {
            approved = check_approval(&approval_script, &repo, &pr_num, &head_sha, &refreshed);
        }
        if !approved {
            request_approval(&approval_script, &repo, &pr_num, &head_sha, &plan);
            say(&pr_num, "human approval changed during verification; keep the card Blocked");
            return if !human.is_empty() { 7 } else { 8 };
        }
    }

    if dry { say(&pr_num, &format!("dry run: would squash-merge PR #{}", pr_num)); return 0; }
    if let Err(code) = github_read::check_halt() { return code; }

    let mut merge_cmd = Command::new("gh");
    merge_cmd.args(["pr", "merge", &pr_num, "--squash", "--delete-branch", "--match-head-commit", &head_sha]);
    if !repo.is_empty() { merge_cmd.args(["--repo", &repo]); }
    if let Some(ref s) = subject { merge_cmd.args(["--subject", s]); }
    if let Some(ref bf) = body_file { merge_cmd.args(["--body-file", bf]); }
    let merge_ok = merge_cmd.status().map(|s| s.success()).unwrap_or(false);
    if merge_ok {
        say(&pr_num, &format!("merged {}", head_sha));
        // Post-merge cleanup: optional, failures never fail the merge
        let cleanup = PathBuf::from(&repo_path).join(".claude/hooks/cleanup-wt.py");
        if cleanup.exists() {
            let _ = Command::new("python3").args([cleanup.to_string_lossy().as_ref(), "--post-merge", "--base", &base])
                .current_dir(&repo_path).stdin(std::process::Stdio::null()).status();
        }
        return 0;
    }

    // Verify the state after a seemingly-failed merge
    if let Ok(state2) = pr_state(&github_read_path, &pr_num, &repo) {
        if state2.get("state").and_then(Value::as_str) == Some("MERGED") {
            say(&pr_num, "merge response was lost; GitHub confirms the merge commit"); return 0;
        }
        let now_sha = state2.get("headRefOid").and_then(Value::as_str).unwrap_or("");
        if now_sha != head_sha {
            say(&pr_num, &format!("head moved during the gate: verified {}, PR head is now {}", head_sha, now_sha));
            say(&pr_num, "the review evidence is void — send the card back to Review");
            return 6;
        }
    }
    github_read::halt(&format!("Merge response failed and GitHub has not confirmed a merge; reconcile PR #{} before restarting. No merge was retried.", pr_num), 1, None)
}

fn tempfile() -> Option<String> {
    let p = std::env::temp_dir().join(format!("factory-merge-{}-{}", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0)));
    fs::write(&p, "").ok()?;
    Some(p.to_string_lossy().into_owned())
}

struct ScratchGuard { repo: String, path: PathBuf }
impl Drop for ScratchGuard {
    fn drop(&mut self) {
        let _ = Command::new("git").args(["-C", &self.repo, "worktree", "remove", "--force", &self.path.to_string_lossy()]).status();
        let _ = fs::remove_dir_all(&self.path);
    }
}

// Returns Ok(()) on success, Err(code) on failure — propagates halt (79) exactly.
fn fetch_pr_json(github_read_path: &str, pr: &str, repo: &str, kind: &str, fields: &str, out_path: &str) -> Result<(), i32> {
    let mut args = vec!["pr".to_string(), "view".to_string(), pr.to_string(), "--json".to_string(), fields.to_string()];
    if !repo.is_empty() { args.push("--repo".to_string()); args.push(repo.to_string()); }
    let txt = if !github_read_path.is_empty() && Path::new(github_read_path).exists() {
        let full: Vec<String> = ["python3", github_read_path, "--kind", kind, "--"].iter().map(|s| s.to_string()).chain(args).collect();
        let out = Command::new(&full[0]).args(&full[1..]).output().map_err(|_| 1i32)?;
        if !out.status.success() { return Err(out.status.code().unwrap_or(1)); }
        String::from_utf8_lossy(&out.stdout).into_owned()
    } else {
        let (t, _) = github_read::read(&args, kind, None, false)?;
        t
    };
    fs::write(out_path, &txt).map_err(|_| 1i32)
}

fn fetch_pr_diff(github_read_path: &str, pr: &str, repo: &str, meta_path: &str, out_path: &str) -> Result<(), i32> {
    let meta = fs::read_to_string(meta_path).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let mut args = vec!["pr".to_string(), "diff".to_string(), pr.to_string()];
    if !repo.is_empty() { args.push("--repo".to_string()); args.push(repo.to_string()); }
    let txt = if !github_read_path.is_empty() && Path::new(github_read_path).exists() {
        let full: Vec<String> = ["python3", github_read_path, "--kind", "diff", "--meta", meta_path, "--"].iter().map(|s| s.to_string()).chain(args).collect();
        let out = Command::new(&full[0]).args(&full[1..]).output().map_err(|_| 1i32)?;
        if !out.status.success() { return Err(out.status.code().unwrap_or(1)); }
        String::from_utf8_lossy(&out.stdout).into_owned()
    } else {
        let (t, _) = github_read::read(&args, "diff", meta.as_ref(), false)?;
        t
    };
    fs::write(out_path, &txt).map_err(|_| 1i32)
}

fn run_merge_policy(script: &Path, config: &str, meta: &str, diff: &str) -> Result<Value, ()> {
    if script.exists() {
        let out = Command::new("python3").args([script.to_string_lossy().as_ref(), "--config", config, "--meta", meta, "--diff", diff])
            .output().map_err(|_| ())?;
        if !out.status.success() { return Err(()); }
        serde_json::from_slice(&out.stdout).map_err(|_| ())
    } else {
        // Use the Rust implementation directly
        // Fallback: call factory merge-policy via exec path
        let out = Command::new(env::current_exe().unwrap_or_else(|_| PathBuf::from("factory")))
            .args(["merge-policy", "--config", config, "--meta", meta, "--diff", diff])
            .output().map_err(|_| ())?;
        if !out.status.success() { return Err(()); }
        serde_json::from_slice(&out.stdout).map_err(|_| ())
    }
}

fn check_approval(script: &Path, repo: &str, pr: &str, head: &str, plan: &Value) -> bool {
    if !script.exists() { return false; }
    let plan_str = plan.to_string();
    let out = Command::new("python3").args([script.to_string_lossy().as_ref(), "--repo", repo, "--pr", pr, "--head", head, "--plan", &plan_str]).output();
    out.ok().filter(|o| o.status.success())
        .and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok())
        .and_then(|v| v.get("approved").and_then(Value::as_bool))
        .unwrap_or(false)
}

fn request_approval(script: &Path, repo: &str, pr: &str, head: &str, plan: &Value) {
    if !script.exists() { return; }
    let plan_str = plan.to_string();
    let _ = Command::new("python3").args([script.to_string_lossy().as_ref(), "--request", "--repo", repo, "--pr", pr, "--head", head, "--plan", &plan_str]).status();
}
