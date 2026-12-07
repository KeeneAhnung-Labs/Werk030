use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::process::Command;

use super::helpers;

fn labels_of(item: &Value) -> Vec<String> {
    let mut labels: Vec<String> = Vec::new();
    // labels on the item itself
    if let Some(arr) = item.get("labels").and_then(Value::as_array) {
        for l in arr {
            if let Some(s) = l.as_str() { labels.push(s.to_lowercase()); }
            else if let Some(s) = l.get("name").and_then(Value::as_str) { labels.push(s.to_lowercase()); }
        }
    }
    // labels on item.content
    if let Some(content) = item.get("content") {
        if let Some(arr) = content.get("labels").and_then(Value::as_array) {
            for l in arr {
                if let Some(s) = l.as_str() { labels.push(s.to_lowercase()); }
                else if let Some(s) = l.get("name").and_then(Value::as_str) { labels.push(s.to_lowercase()); }
            }
        }
    }
    labels.sort(); labels.dedup();
    labels
}

fn lane_of(status: &str, labels: &[String]) -> &'static str {
    if status == "Review" { return "review"; }
    if status == "QA" { return "qa"; }
    if labels.iter().any(|l| l == "qa") { return "qa"; }
    if labels.iter().any(|l| l == "lane:spec") { return "spec"; }
    if labels.iter().any(|l| l == "lane:launch") { return "launch"; }
    "build"
}

fn is_free(deps: &HashMap<String, Value>, n: i64) -> bool {
    deps.get(&n.to_string()).and_then(|d| d.get("runnable").and_then(Value::as_bool)).unwrap_or(false)
}

fn has_no_assignees(item: &Value) -> bool {
    item.pointer("/content/assignees").and_then(Value::as_array).map(|a| a.is_empty()).unwrap_or(true)
}

type Deps = HashMap<String, Value>;

fn parse_deps(text: &str) -> Option<Deps> {
    let graph: Value = serde_json::from_str(text).ok()?;
    Some(graph.as_object().map(|m| m.iter().filter(|(k, _)| !k.starts_with('$')).map(|(k, v)| (k.clone(), v.clone())).collect()).unwrap_or_default())
}

// --items and --deps inject the board and the graph; whichever is missing is read from GitHub.
fn load_inputs(cfg: &Value, items_file: Option<&str>, deps_file: Option<&str>) -> Result<(Value, Deps), i32> {
    let remote = cfg.pointer("/repo/remote").and_then(Value::as_str).unwrap_or("");
    if deps_file.is_none() && remote.is_empty() {
        eprintln!("config.repo.remote is required to derive dependencies");
        return Err(66);
    }
    let items = match items_file {
        Some(path) => fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok())
            .ok_or_else(|| { eprintln!("items file not found: {}", path); 66 })?,
        None => live_items(cfg)?,
    };
    let deps = match deps_file {
        Some(path) => fs::read_to_string(path).ok().and_then(|s| parse_deps(&s))
            .ok_or_else(|| { eprintln!("deps file not found: {}", path); 66 })?,
        None => {
            let repo = helpers::repo_slug(remote);
            parse_deps(&super::deps::graph(&repo, "", None)?)
                .ok_or_else(|| { eprintln!("could not derive the dependency graph for {}", repo); 1 })?
        }
    };
    Ok((items, deps))
}

fn live_items(cfg: &Value) -> Result<Value, i32> {
    let owner = cfg.pointer("/project/owner").and_then(Value::as_str).unwrap_or("");
    let number = cfg.pointer("/project/number").and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from))).unwrap_or_default();
    if owner.is_empty() || number.is_empty() {
        eprintln!("config.project.owner and config.project.number are required to read the board");
        return Err(66);
    }
    super::card::board_items(owner, &number)
}

pub fn run(args: Vec<String>) -> i32 {
    // Fixed read commands: a malformed payload is GitHub's, so it halts (#32)
    std::env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    let mut config_path: Option<String> = None;
    let mut items_file: Option<String> = None;
    let mut deps_file: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        // A flag without its value must not silently turn into a live read.
        if matches!(args[i].as_str(), "--items" | "--deps") && i + 1 == args.len() {
            eprintln!("{} needs a value", args[i]);
            return 64;
        }
        match args[i].as_str() {
            "--config" => { config_path = args.get(i + 1).cloned(); i += 2; }
            "--items" => { items_file = args.get(i + 1).cloned(); i += 2; }
            "--deps" => { deps_file = args.get(i + 1).cloned(); i += 2; }
            s => { eprintln!("unknown arg: {}", s); return 64; }
        }
    }
    let cfg_path = match config_path { Some(p) => p, None => { eprintln!("config not found: <unset>"); return 66; } };
    let cfg_text = match fs::read_to_string(&cfg_path) { Ok(s) => s, Err(_) => { eprintln!("config not found: {}", cfg_path); return 66; } };
    let cfg: Value = match serde_json::from_str(&cfg_text) { Ok(v) => v, Err(e) => { eprintln!("config parse error: {}", e); return 66; } };

    // verification-ready check: call python if available
    if let Some(script) = helpers::find("factory-verification-ready.py") {
        let status = Command::new("python3").arg(script).args(["--config", "-"])
            .stdin(std::process::Stdio::piped()).spawn()
            .and_then(|mut child| { use std::io::Write; child.stdin.take().map(|mut s| s.write_all(cfg_text.as_bytes())); child.wait() });
        if let Ok(s) = status { if !s.success() { return s.code().unwrap_or(9); } }
    }

    // halt check
    if let Err(code) = super::github_read::check_halt() { return code; }

    let variant = cfg.get("variant").and_then(Value::as_str).unwrap_or("");
    if variant == "qa-only" {
        eprintln!("config still says variant \"qa-only\" — removed in v3.0.0. Run /factory-board onboard: it upgrades the config and labels those cards qa.");
        return 65;
    }
    if !variant.is_empty() && variant != "full" {
        eprintln!("invalid variant in config: {} (variant was removed in v3.0.0 — delete the key)", variant);
        return 65;
    }

    let max_workers = cfg.get("max_workers").and_then(Value::as_i64).unwrap_or(0);

    let (items, deps) = match load_inputs(&cfg, items_file.as_deref(), deps_file.as_deref()) {
        Ok(inputs) => inputs,
        Err(code) => return code,
    };

    let all_items = items.get("items").and_then(Value::as_array).map(Vec::clone).unwrap_or_default();

    // Build candidate list: unassigned Issues
    let all: Vec<Value> = all_items.iter().filter(|item| {
        item.pointer("/content/type").and_then(Value::as_str) == Some("Issue") && has_no_assignees(item)
    }).map(|item| {
        let status = item.get("status").and_then(Value::as_str).unwrap_or("");
        let number = item.pointer("/content/number").and_then(Value::as_i64).unwrap_or(0);
        let title = item.pointer("/content/title").and_then(Value::as_str).unwrap_or("");
        let labels = labels_of(item);
        let lane = lane_of(status, &labels);
        json!({"number": number, "status": status, "title": title, "lane": lane, "labels": labels})
    }).collect();

    // In-flight: Review then QA (downstream-first)
    let flight: Vec<Value> = ["Review", "QA"].iter().flat_map(|col| {
        all.iter().filter(|c| c.get("status").and_then(Value::as_str) == Some(col)).cloned()
    }).collect();

    // Ready: only those the dep graph says are free
    let ready: Vec<Value> = all.iter().filter(|c| {
        c.get("status").and_then(Value::as_str) == Some("Ready")
            && is_free(&deps, c.get("number").and_then(Value::as_i64).unwrap_or(0))
    }).cloned().collect();

    let mut picked: Vec<Value> = flight.iter().chain(ready.iter()).cloned().collect();
    if max_workers > 0 { picked.truncate(max_workers as usize); }

    // Sweep: Blocked cards whose blockers have all closed (runnable=true in deps)
    let sweep: Vec<Value> = all.iter().filter(|c| {
        c.get("status").and_then(Value::as_str) == Some("Blocked")
            && is_free(&deps, c.get("number").and_then(Value::as_i64).unwrap_or(0))
    }).map(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        let blockers = deps.get(&n.to_string()).and_then(|d| d.get("blockers")).cloned().unwrap_or(json!([]));
        json!({"number": n, "title": c.get("title"), "clearedBy": blockers})
    }).collect();

    // Resume: Blocked cards where needsYouDone=true
    let resume: Vec<Value> = all.iter().filter(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        c.get("status").and_then(Value::as_str) == Some("Blocked")
            && deps.get(&n.to_string()).and_then(|d| d.get("needsYouDone")).and_then(Value::as_bool).unwrap_or(false)
    }).map(|c| json!({"number": c.get("number"), "title": c.get("title")})).collect();

    // RefreshApproval: Blocked cards where approvalRefresh=true
    let refresh: Vec<Value> = all.iter().filter(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        c.get("status").and_then(Value::as_str) == Some("Blocked")
            && deps.get(&n.to_string()).and_then(|d| d.get("approvalRefresh")).and_then(Value::as_bool).unwrap_or(false)
    }).map(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        let why = deps.get(&n.to_string()).and_then(|d| d.get("approvalWhy")).cloned().unwrap_or(json!(""));
        json!({"number": n, "title": c.get("title"), "why": why})
    }).collect();

    // Flag: Ready/Blocked cards where parseable=false
    let flag: Vec<Value> = all.iter().filter(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        let status = c.get("status").and_then(Value::as_str).unwrap_or("");
        (status == "Ready" || status == "Blocked")
            && deps.get(&n.to_string()).map(|d| d.get("parseable").and_then(Value::as_bool) == Some(false)).unwrap_or(false)
    }).map(|c| {
        let n = c.get("number").and_then(Value::as_i64).unwrap_or(0);
        let why = deps.get(&n.to_string()).and_then(|d| d.get("why")).cloned().unwrap_or(json!(""));
        json!({"number": n, "title": c.get("title"), "why": why})
    }).collect();

    // Stranded: Building cards with no assignee (already filtered by has_no_assignees above)
    // But we need Building from ALL unassigned items, not just all (which excludes Done etc.)
    let stranded: Vec<Value> = all_items.iter().filter(|item| {
        item.pointer("/content/type").and_then(Value::as_str) == Some("Issue")
            && item.get("status").and_then(Value::as_str) == Some("Building")
            && has_no_assignees(item)
    }).map(|item| {
        json!({"number": item.pointer("/content/number"), "title": item.pointer("/content/title")})
    }).collect();

    println!("{}", json!({"cards": picked, "sweep": sweep, "resume": resume, "refreshApproval": refresh, "flag": flag, "stranded": stranded}));
    0
}
