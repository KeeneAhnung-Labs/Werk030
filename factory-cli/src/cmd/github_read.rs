use anyhow::Result;
use serde_json::Value;
use std::collections::HashSet;
use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use super::validate;

pub const HALTED: i32 = 79;

pub static FORMS: &[(&str, &str)] = &[
    ("issue", "issue view <N> --json number,title,body"),
    ("comments", "api repos/{owner}/{repo}/issues/<N>/comments --paginate --slurp"),
    ("json", "<gh args> (JSON output; no --jq that prints a plain string)"),
    ("head", "pr view <N> --json headRefName,headRefOid --jq '\"\\(.headRefName) \\(.headRefOid)\"'"),
    ("body", "pr view <N> --json body,headRefOid"),
    ("metadata", "pr view <N> --json files,labels,body,additions,deletions,changedFiles"),
    ("diff", "pr diff <N> --repo <owner/repo>, with --meta <file> from metadata"),
    ("state", "issue view <N> --json state --jq .state"),
    ("merge-state", "pr view <N> --json state,headRefOid,mergeCommit"),
    ("prs-open", "pr list --state open --json number,title,body,url,headRefName,files"),
    ("prs-merged", "pr list --state merged --json number,title,body,url"),
    ("issues-closed", "issue list --state closed --json number,title,body,stateReason"),
    ("quota", "api rate_limit"),
];

pub fn halt_path() -> PathBuf {
    if let Ok(p) = env::var("FACTORY_GITHUB_HALT_FILE") {
        return PathBuf::from(p);
    }
    let cwd = env::var("FACTORY_REPO_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let common = Command::new("git")
        .args(["rev-parse", "--path-format=absolute", "--git-common-dir"])
        .current_dir(&cwd)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| PathBuf::from(String::from_utf8_lossy(&o.stdout).trim().to_owned()));
    match common {
        Some(ref c) if c.file_name().map(|n| n == ".git").unwrap_or(false) => {
            c.parent().unwrap().join(".claude/factory-board/github-halt.json")
        }
        Some(c) => c.join("factory-board/github-halt.json"),
        None => cwd.join(".claude/factory-board/github-halt.json"),
    }
}

pub fn check_halt() -> Result<(), i32> {
    if halt_path().exists() {
        eprintln!(
            "[github-read] HALT: GitHub reads are halted; inspect the saved reason and explicitly restart the run. Saved at {}",
            halt_path().display()
        );
        Err(HALTED)
    } else {
        Ok(())
    }
}

pub fn halt(reason: &str, attempts: u32, operation: Option<&Value>) -> i32 {
    let path = halt_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let record = serde_json::json!({"reason": reason, "attempts": attempts, "at": now, "operation": operation});
    if let Ok(mut f) = fs::OpenOptions::new().write(true).create_new(true).open(&path) {
        let _ = f.write_all(record.to_string().as_bytes());
    }
    eprintln!("[github-read] HALT: {}. Saved at {}", reason, path.display());
    HALTED
}

pub fn read_only(args: &[String]) -> bool {
    if args.len() < 2 { return false; }
    let (a0, a1) = (args[0].as_str(), args[1].as_str());
    if matches!(a0, "pr" | "issue" | "project" | "repo") {
        return matches!(a1, "view" | "list" | "diff" | "checks" | "item-list" | "field-list");
    }
    if a0 != "api" { return false; }
    if args.iter().any(|a| a == "--input" || a.starts_with("--input=")) { return false; }
    if args.iter().any(|a| a == "graphql") {
        let queries: Vec<&str> = args.iter().filter_map(|a| a.strip_prefix("query=")).collect();
        if queries.len() != 1 { return false; }
        let q = queries[0];
        let re_query = regex::Regex::new(r"(?s)^\s*query\b").unwrap();
        let re_mut = regex::Regex::new(r"\b(?:mutation|subscription)\b").unwrap();
        return re_query.is_match(q) && !re_mut.is_match(q) && !args.iter().any(|a| a.starts_with("operationName="));
    }
    for (i, arg) in args.iter().enumerate() {
        let a = arg.as_str();
        if (a == "-X" || a == "--method") && (i + 1 == args.len() || args[i + 1] != "GET") { return false; }
        if a.starts_with("-X") && !matches!(a, "-X" | "-XGET") { return false; }
        if a.starts_with("--method=") && a != "--method=GET" { return false; }
        if matches!(a, "-f" | "-F" | "--field" | "--raw-field" | "--input")
            || a.starts_with("--field=") || a.starts_with("--raw-field=") || a.starts_with("--input=") { return false; }
    }
    true
}

pub fn permanent_error(text: &str) -> bool {
    let re_rate = regex::Regex::new(r"(?i)rate limit|secondary rate").unwrap();
    if re_rate.is_match(text) { return false; }
    regex::Regex::new(
        r"(?i)Cannot query field|Unknown (?:argument|type)|Syntax Error|Parse error on|GRAPHQL_VALIDATION_FAILED|undefinedField|variableRequiresValidType|HTTP 40[134]|Bad credentials|requires authentication|Resource not accessible|Could not resolve to (?:a|an) |missing required scopes",
    ).unwrap().is_match(text)
}

pub fn read(args: &[String], kind: &str, meta: Option<&Value>, recovering: bool) -> Result<(String, Value), i32> {
    if !read_only(args) { eprintln!("[github-read] retry helper accepts read-only GitHub commands only"); return Err(64); }
    if kind == "diff" && meta.is_none() { eprintln!("[github-read] --kind diff needs --meta; this call failed, the run continues."); return Err(64); }
    if !recovering { check_halt()?; }
    let operation = serde_json::json!({"args": args, "kind": kind, "meta": meta});
    let mut last = String::from("GitHub read failed");
    let mut shape_only = true;
    let delay: f64 = env::var("FACTORY_GITHUB_RETRY_DELAY").ok().and_then(|s| s.parse().ok()).unwrap_or(1.0);
    let strict = env::var("FACTORY_GITHUB_READ_STRICT").is_ok();

    for attempt in 1u32..=3 {
        if !recovering { check_halt()?; }
        match Command::new("gh").args(args).output() {
            Ok(output) => {
                let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
                let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
                let mut diagnostic = stderr.clone();
                if !output.status.success() {
                    diagnostic.push_str(&stdout);
                } else if kind != "diff" {
                    if let Ok(payload) = serde_json::from_str::<Value>(&stdout) {
                        let pages = if payload.is_array() { payload.as_array().unwrap().clone() } else { vec![payload] };
                        let errors: Vec<Value> = pages.iter().filter_map(|p| p.get("errors").cloned()).collect();
                        if let Ok(s) = serde_json::to_string(&errors) { diagnostic.push_str(&s); }
                    }
                }
                if permanent_error(&diagnostic) {
                    return Err(halt("GitHub rejected a required read (query, authentication, or permission error); fix it before restarting", attempt, Some(&operation)));
                }
                if !output.status.success() {
                    shape_only = false;
                    let m = regex::Regex::new(r"HTTP [0-9]{3}").unwrap();
                    last = format!("GitHub required read failed{}", m.find(&stderr).map(|m| format!(" ({})", m.as_str())).unwrap_or_default());
                } else {
                    match validate::validate(&stdout, kind, meta) {
                        Ok(value) => { if !recovering { check_halt()?; } return Ok((stdout, value)); }
                        Err(e) => {
                            last = format!("GitHub required read returned incomplete evidence: {}", e);
                            shape_only = shape_only && !e.to_string().contains("GraphQL returned errors");
                        }
                    }
                }
            }
            Err(_) => { shape_only = false; last = String::from("GitHub required read timed out or could not start"); }
        }
        if attempt < 3 {
            eprintln!("[github-read] {}; retry {}/3", last, attempt + 1);
            std::thread::sleep(std::time::Duration::from_millis((delay.max(0.0) * attempt as f64 * 1000.0) as u64));
        }
    }
    if shape_only && !strict {
        if let Some((_, form)) = FORMS.iter().find(|(k, _)| *k == kind) {
            eprintln!("[github-read] {}; this call failed, the run continues. Valid form: --kind {} -- {}", last, kind, form);
            return Err(64);
        }
    }
    Err(halt(&format!("{}; stopped after 3 failed attempts", last), 3, Some(&operation)))
}

pub fn run(args: Vec<String>) -> i32 {
    let mut kind: Option<String> = None;
    let mut meta_path: Option<String> = None;
    let mut check = false;
    let mut halt_msg: Option<String> = None;
    let mut resume = false;
    let mut issue_history: Option<String> = None;
    let mut command: Vec<String> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--kind" => { kind = args.get(i + 1).cloned(); i += 2; }
            "--meta" => { meta_path = args.get(i + 1).cloned(); i += 2; }
            "--check" => { check = true; i += 1; }
            "--halt" => { halt_msg = args.get(i + 1).cloned(); i += 2; }
            "--resume" => { resume = true; i += 1; }
            "--issue-history" => { issue_history = args.get(i + 1).cloned(); i += 2; }
            "--" => { command = args[i + 1..].to_vec(); break; }
            _ => { command = args[i..].to_vec(); break; }
        }
    }
    if let Some(msg) = halt_msg { return halt(&msg, 1, None); }
    if resume { return run_resume(kind.as_deref(), meta_path.as_deref(), &command); }
    if check { return match check_halt() { Ok(()) => 0, Err(code) => code }; }
    if let Some(repo) = issue_history { return run_issue_history(&repo); }
    let meta: Option<Value> = meta_path.as_ref().and_then(|p| {
        fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok())
    });
    let k = kind.as_deref().unwrap_or("json");
    match read(&command, k, meta.as_ref(), false) {
        Ok((output, _)) => { print!("{}", output); 0 }
        Err(code) => code,
    }
}

fn run_resume(kind: Option<&str>, meta_path: Option<&str>, command: &[String]) -> i32 {
    let path = halt_path();
    if !path.exists() { return 0; }
    let record: Value = match fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()) {
        Some(v) => v,
        None => { eprintln!("[github-read] could not read halt file"); return HALTED; }
    };
    let op = match record.get("operation").filter(|o| o.is_object()) {
        Some(o) => o.clone(),
        None => { eprintln!("[github-read] saved failure needs manual outcome reconciliation before restart"); return HALTED; }
    };
    if !command.is_empty() {
        let saved_kind = op.get("kind").and_then(Value::as_str).unwrap_or("json");
        if kind.is_some() && kind != Some(saved_kind) {
            eprintln!("[github-read] replacement recovery read must validate the same evidence kind"); return 64;
        }
        let k = kind.unwrap_or(saved_kind);
        let meta: Option<Value> = meta_path.and_then(|p| fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str(&s).ok())
            .or_else(|| op.get("meta").cloned());
        if let Err(code) = read(command, k, meta.as_ref(), true) { return code; }
    } else {
        let saved_args: Vec<String> = op.get("args").and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
        let k = op.get("kind").and_then(Value::as_str).unwrap_or("json");
        let meta = op.get("meta").cloned();
        if let Err(code) = read(&saved_args, k, meta.as_ref(), true) { return code; }
    }
    let quota_args: Vec<String> = ["api", "rate_limit"].iter().map(|s| s.to_string()).collect();
    if let Err(code) = read(&quota_args, "quota", None, true) { return code; }
    let ns = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let _ = fs::rename(&path, path.with_file_name(format!("github-halt-{}.json", ns)));
    0
}

fn run_issue_history(repo: &str) -> i32 {
    if !regex::Regex::new(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$").unwrap().is_match(repo) {
        eprintln!("[github-read] issue history requires owner/name"); return 64;
    }
    let mut parts = repo.splitn(2, '/');
    let (owner, name) = (parts.next().unwrap(), parts.next().unwrap());
    let query = format!("query($owner:String!,$repo:String!,$endCursor:String){{repository(owner:$owner,name:$repo){{issues(first:100,after:$endCursor,states:[OPEN,CLOSED]){{totalCount pageInfo{{hasNextPage endCursor}} nodes{{number state body}}}}}}}}");
    let args: Vec<String> = ["api", "graphql", "--paginate", "--slurp",
        "-f", &format!("query={}", query), "-F", &format!("owner={}", owner), "-F", &format!("repo={}", name)]
        .iter().map(|s| s.to_string()).collect();
    match read(&args, "issue-history", None, false) {
        Ok((_, value)) => {
            let nodes: Vec<&Value> = value.as_array().unwrap().iter().flat_map(|p| {
                p.pointer("/data/repository/issues/nodes").and_then(Value::as_array).into_iter().flatten()
            }).collect();
            println!("{}", serde_json::to_string(&nodes).unwrap()); 0
        }
        Err(code) => code,
    }
}

// issue-history validation (not in validate.rs to keep it small)
pub fn validate_issue_history(value: &Value) -> anyhow::Result<()> {
    anyhow::ensure!(value.is_array() && !value.as_array().unwrap().is_empty(), "issue history pages missing");
    let pages = value.as_array().unwrap();
    let mut numbers: HashSet<i64> = HashSet::new();
    let mut cursors: HashSet<String> = HashSet::new();
    let mut total: Option<i64> = None;
    for (index, page) in pages.iter().enumerate() {
        let conn = page.pointer("/data/repository/issues").ok_or_else(|| anyhow::anyhow!("issue history page malformed"))?;
        let count = conn.get("totalCount").and_then(Value::as_i64).ok_or_else(|| anyhow::anyhow!("issue count changed during pagination"))?;
        if let Some(t) = total { anyhow::ensure!(t == count, "issue count changed during pagination"); }
        total = Some(count);
        let nodes = conn.get("nodes").and_then(Value::as_array).ok_or_else(|| anyhow::anyhow!("issue history page malformed"))?;
        let info = conn.get("pageInfo").ok_or_else(|| anyhow::anyhow!("issue history page malformed"))?;
        let has_next = info.get("hasNextPage").and_then(Value::as_bool).ok_or_else(|| anyhow::anyhow!("issue history page malformed"))?;
        anyhow::ensure!(has_next == (index < pages.len() - 1), "issue history pagination incomplete");
        if has_next {
            let cursor = info.get("endCursor").and_then(Value::as_str).unwrap_or("");
            anyhow::ensure!(!cursor.is_empty() && !cursors.contains(cursor), "issue history cursor repeated/missing");
            cursors.insert(cursor.to_string());
        }
        for node in nodes {
            let n = node.get("number").and_then(Value::as_i64).ok_or_else(|| anyhow::anyhow!("issue history fields missing/duplicate"))?;
            anyhow::ensure!(n > 0 && !numbers.contains(&n), "issue history fields missing/duplicate");
            anyhow::ensure!(matches!(node.get("state").and_then(Value::as_str), Some("OPEN") | Some("CLOSED"))
                && node.get("body").map(Value::is_string).unwrap_or(false), "issue history fields missing/duplicate");
            numbers.insert(n);
        }
    }
    anyhow::ensure!(numbers.len() as i64 == total.unwrap_or(0), "issue history count incomplete");
    Ok(())
}
