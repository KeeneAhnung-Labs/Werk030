use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const EXTRA_BASES: &[&str] = &["staging", "develop", "dev"];

pub fn git_env() -> HashMap<String, String> {
    let mut env: HashMap<String, String> = std::env::vars().filter(|(k, _)| !k.starts_with("GIT_")).collect();
    env.insert("GIT_TERMINAL_PROMPT".into(), "0".into());
    env.insert("GIT_OPTIONAL_LOCKS".into(), "0".into());
    env.insert("GIT_AUTHOR_NAME".into(), "cleanup-wt".into());
    env.insert("GIT_AUTHOR_EMAIL".into(), "cleanup-wt@localhost".into());
    env.insert("GIT_COMMITTER_NAME".into(), "cleanup-wt".into());
    env.insert("GIT_COMMITTER_EMAIL".into(), "cleanup-wt@localhost".into());
    env
}

pub fn git(cwd: &str, args: &[&str]) -> (i32, String, String) {
    let mut cmd_args = vec!["-C", cwd];
    cmd_args.extend(args);
    match Command::new("git").args(&cmd_args).envs(&git_env()).output() {
        Ok(o) => (
            o.status.code().unwrap_or(1),
            String::from_utf8_lossy(&o.stdout).trim().to_string(),
            String::from_utf8_lossy(&o.stderr).trim().to_string(),
        ),
        Err(e) => (1, String::new(), e.to_string()),
    }
}

pub fn git_out(cwd: &str, args: &[&str]) -> Option<String> {
    let (code, out, _) = git(cwd, args);
    if code == 0 { Some(out) } else { None }
}

#[derive(Clone, PartialEq)]
pub struct Worktree {
    pub path: String,
    pub head: String,
    pub branch: Option<String>,
    pub locked: bool,
    pub prunable: bool,
    pub bare: bool,
}

pub fn list_worktrees(cwd: &str) -> Vec<Worktree> {
    let out = git_out(cwd, &["worktree", "list", "--porcelain"]).unwrap_or_default();
    let mut wts = Vec::new();
    for block in out.split("\n\n") {
        let mut wt = Worktree { path: String::new(), head: String::new(), branch: None, locked: false, prunable: false, bare: false };
        for line in block.lines() {
            let (key, val) = line.split_once(' ').unwrap_or((line, ""));
            match key {
                "worktree" => wt.path = val.to_string(),
                "HEAD" => wt.head = val.to_string(),
                "branch" => wt.branch = Some(val.strip_prefix("refs/heads/").unwrap_or(val).to_string()),
                "locked" => wt.locked = true,
                "prunable" => wt.prunable = true,
                "bare" => wt.bare = true,
                _ => {}
            }
        }
        if !wt.path.is_empty() { wts.push(wt); }
    }
    wts
}

fn ref_exists(cwd: &str, r: &str) -> bool {
    git_out(cwd, &["rev-parse", "-q", "--verify", r]).is_some()
}

pub fn base_names(cwd: &str, given: &[String]) -> Vec<String> {
    let given = if given.is_empty() {
        std::env::var("CLEANUP_WT_BASES").ok()
            .map(|s| s.split(',').filter(|b| !b.trim().is_empty()).map(|b| b.trim().to_string()).collect::<Vec<_>>())
            .unwrap_or_default()
    } else {
        given.to_vec()
    };
    if !given.is_empty() {
        let mut seen = HashSet::new();
        return given.into_iter().filter(|n| seen.insert(n.clone())).collect();
    }
    let mut names = Vec::new();
    if let Some(head) = git_out(cwd, &["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]) {
        if let Some(name) = head.strip_prefix("origin/") { names.push(name.to_string()); }
    }
    if names.is_empty() {
        let init = git_out(cwd, &["config", "--get", "init.defaultBranch"]);
        let candidates: Vec<String> = init.into_iter().chain(["main".into(), "master".into()]).collect();
        for n in candidates {
            if ref_exists(cwd, &format!("refs/remotes/origin/{n}")) || ref_exists(cwd, &format!("refs/heads/{n}")) {
                names.push(n);
                break;
            }
        }
    }
    for n in EXTRA_BASES {
        if ref_exists(cwd, &format!("refs/remotes/origin/{n}")) || ref_exists(cwd, &format!("refs/heads/{n}")) {
            names.push(n.to_string());
        }
    }
    let mut seen = HashSet::new();
    names.into_iter().filter(|n| seen.insert(n.clone())).collect()
}

#[derive(Clone)]
pub struct BaseRef {
    pub name: String,
    pub sha: String,
}

pub fn base_refs(cwd: &str, names: &[String]) -> Vec<BaseRef> {
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for n in names {
        for prefix in &["refs/remotes/origin/", "refs/heads/"] {
            let r = format!("{prefix}{n}");
            if let Some(sha) = git_out(cwd, &["rev-parse", "-q", "--verify", &r]) {
                if seen.insert(sha.clone()) {
                    found.push(BaseRef { name: r.splitn(3, '/').nth(2).unwrap_or(n).to_string(), sha });
                }
            }
        }
    }
    found
}

pub fn merged_state(cwd: &str, tip: &str, bases: &[BaseRef], merged_pr_oids: &[String]) -> Option<String> {
    for b in bases {
        if git(cwd, &["merge-base", "--is-ancestor", tip, &b.sha]).0 == 0 {
            return Some(format!("ancestor of {}", b.name));
        }
    }
    for b in bases {
        let lines: Vec<String> = git_out(cwd, &["cherry", &b.sha, tip])
            .unwrap_or_default().lines().filter(|l| !l.is_empty()).map(|s| s.to_string()).collect();
        if !lines.is_empty() && lines.iter().all(|l| l.starts_with('-')) {
            return Some(format!("every patch already in {}", b.name));
        }
    }
    for b in bases {
        let mb = match git_out(cwd, &["merge-base", &b.sha, tip]) { Some(m) => m, None => continue };
        if let Some(probe) = git_out(cwd, &["commit-tree", &format!("{tip}^{{tree}}"), "-p", &mb, "-m", "cleanup-wt squash probe"]) {
            if git_out(cwd, &["cherry", &b.sha, &probe]).map_or(false, |s| s.starts_with('-')) {
                return Some(format!("squash-merged into {}", b.name));
            }
        }
    }
    for oid in merged_pr_oids {
        if oid == tip || git(cwd, &["merge-base", "--is-ancestor", tip, oid]).0 == 0 {
            return Some("PR merged on GitHub".to_string());
        }
    }
    None
}

pub fn pull_requests(cwd: &str) -> Option<(HashMap<String, u64>, HashMap<String, Vec<String>>)> {
    let exe = std::env::var("CLEANUP_WT_GH").unwrap_or_else(|_| "gh".into());
    let mut env: HashMap<String, String> = std::env::vars().collect();
    env.insert("GH_PROMPT_DISABLED".into(), "1".into());
    env.insert("GH_NO_UPDATE_NOTIFIER".into(), "1".into());
    env.insert("GH_PAGER".into(), "cat".into());
    let gh = |args: &[&str]| -> Option<Value> {
        let o = Command::new(&exe).args(args).current_dir(cwd).envs(&env).output().ok()?;
        if o.status.success() { serde_json::from_slice(&o.stdout).ok() } else { None }
    };
    let opened = gh(&["pr", "list", "--state", "open", "--limit", "200", "--json", "number,headRefName,baseRefName"])?;
    let opened = opened.as_array()?;
    let merged = gh(&["pr", "list", "--state", "merged", "--limit", "300", "--json", "headRefName,headRefOid"])
        .and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let mut open_by = HashMap::new();
    for pr in opened {
        if let (Some(head), Some(num)) = (pr["headRefName"].as_str(), pr["number"].as_u64()) { open_by.entry(head.to_string()).or_insert(num); }
        if let (Some(base), Some(num)) = (pr["baseRefName"].as_str(), pr["number"].as_u64()) { open_by.entry(base.to_string()).or_insert(num); }
    }
    let mut merged_by: HashMap<String, Vec<String>> = HashMap::new();
    for pr in &merged {
        if let (Some(head), Some(oid)) = (pr["headRefName"].as_str(), pr["headRefOid"].as_str()) {
            merged_by.entry(head.to_string()).or_default().push(oid.to_string());
        }
    }
    Some((open_by, merged_by))
}

pub fn refs_list(cwd: &str, prefix: &str) -> Vec<(String, String, u64)> {
    let out = git_out(cwd, &["for-each-ref", prefix, "--format=%(refname:short)\t%(objectname)\t%(committerdate:unix)"]).unwrap_or_default();
    out.lines().map(|line| {
        let parts: Vec<&str> = line.splitn(3, '\t').collect();
        (parts.first().unwrap_or(&"").to_string(), parts.get(1).unwrap_or(&"").to_string(),
         parts.get(2).unwrap_or(&"0").parse().unwrap_or(0))
    }).collect()
}

pub fn is_today(ts: u64) -> bool {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    now / 86400 == ts / 86400
}

pub fn real(p: &str) -> String {
    std::fs::canonicalize(p).map(|p| p.to_string_lossy().to_string()).unwrap_or_else(|_| p.to_string())
}

pub fn now_iso() -> String {
    let d = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let (s, m, h) = (d % 60, (d / 60) % 60, (d / 3600) % 24);
    let days = d / 86400;
    let mut y = 1970u64;
    let mut rem = days;
    loop {
        let yd = if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) { 366 } else { 365 };
        if rem < yd { break; }
        rem -= yd;
        y += 1;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let mdays = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut mo = 0u64;
    for md in &mdays {
        if rem < *md as u64 { break; }
        rem -= *md as u64;
        mo += 1;
    }
    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", y, mo + 1, rem + 1, h, m, s)
}

pub fn stamp_str() -> String {
    let iso = now_iso();
    iso.replace('T', "-").replace(':', "-").split('Z').next().unwrap_or(&iso[..19]).to_string()
}
