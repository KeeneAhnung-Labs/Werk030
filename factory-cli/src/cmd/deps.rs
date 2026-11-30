use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::process::{Command, Stdio};

use super::github_read;

const JQ_SCRIPT: &str = include_str!("impl/deps_jq.jq");

pub fn run(args: Vec<String>) -> i32 {
    env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    let mut repo = String::new();
    let mut limit = "200".to_string();
    let mut only = String::new();
    let mut from_path: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--repo" => { repo = args.get(i+1).cloned().unwrap_or_default(); i += 2; }
            "--limit" => { limit = args.get(i+1).cloned().unwrap_or("200".into()); i += 2; }
            "--issues" => { only = args.get(i+1).cloned().unwrap_or_default(); i += 2; }
            "--from" => { from_path = args.get(i+1).cloned(); i += 2; }
            s => { eprintln!("unknown arg: {}", s); return 64; }
        }
    }

    // Load issues
    let issues_json = if let Some(ref path) = from_path {
        match fs::read_to_string(path) { Ok(s) => s, Err(_) => { eprintln!("could not read --from file"); return 64; } }
    } else {
        if repo.is_empty() { eprintln!("--repo <owner/name> is required"); return 64; }
        let query = "query($owner:String!,$repo:String!,$endCursor:String){\
            repository(owner:$owner,name:$repo){\
            issues(states:OPEN,first:100,after:$endCursor){\
            pageInfo{ hasNextPage endCursor }\
            nodes{ number title body state labels(first:30){ nodes{ name } } comments(last:8){ nodes{ body } } }\
            }}}";
        let gh_args: Vec<String> = ["api", "graphql", "--paginate", "--slurp",
            "-f", &format!("query={}", query),
            "-F", &format!("owner={}", repo.split('/').next().unwrap_or("")),
            "-F", &format!("repo={}", repo.split('/').nth(1).unwrap_or(""))]
            .iter().map(|s| s.to_string()).collect();
        let (pages_txt, _) = match github_read::read(&gh_args, "issues", None, false) {
            Ok(r) => r, Err(c) => return c,
        };
        // Extract nodes from all pages
        let pages: serde_json::Value = match serde_json::from_str(&pages_txt) { Ok(v) => v, Err(_) => return 64 };
        let empty = vec![];
        let pages_arr = pages.as_array().unwrap_or(&empty);
        let nodes: Vec<serde_json::Value> = pages_arr.iter().flat_map(|p| {
            p.pointer("/data/repository/issues/nodes").and_then(serde_json::Value::as_array).into_iter().flatten().cloned()
        }).collect();
        serde_json::to_string(&nodes).unwrap_or_else(|_| "[]".into())
    };

    // Run the jq script
    let result = run_jq(JQ_SCRIPT, &only, &issues_json);
    let graph_json = match result { Ok(s) => s, Err(e) => { eprintln!("deps jq error: {}", e); return 1; } };

    // Approval enrichment: with empty repo, just set needsYouDone=false (approval.py --deps --repo "")
    if repo.is_empty() || from_path.is_some() {
        // Offline mode: needsYouDone already false from jq; just print
        print!("{}", graph_json);
        return 0;
    }

    // Online mode: call approval.py --deps --repo
    let approval_script = find_script("factory-approval.py");
    let final_json = if let Some(ref script) = approval_script {
        let mut child = Command::new("python3")
            .arg(script).args(["--deps", "--repo", &repo])
            .stdin(Stdio::piped()).stdout(Stdio::piped())
            .spawn();
        if let Ok(mut child) = child {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(graph_json.as_bytes());
            }
            child.wait_with_output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or(graph_json)
        } else { graph_json }
    } else { graph_json };

    print!("{}", final_json);
    0
}

fn run_jq(script: &str, only: &str, issues_json: &str) -> Result<String, String> {
    let mut cmd = Command::new("jq");
    cmd.args(["--arg", "only", only, script]);
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("jq: {}", e))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(issues_json.as_bytes());
    }
    let out = child.wait_with_output().map_err(|e| format!("jq: {}", e))?;
    if !out.status.success() { return Err(String::from_utf8_lossy(&out.stderr).into_owned()); }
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
