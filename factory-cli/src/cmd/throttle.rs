use serde_json::{json, Value};
use std::fs;
use std::io::Write as IoWrite;
use std::process::Command;

pub fn run(args: Vec<String>) -> i32 {
    let mut config_path: Option<String> = None;
    let mut results_path: Option<String> = None;
    let mut rate_path: Option<String> = None;
    let mut dry = false;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--config"  => { config_path  = args.get(i + 1).cloned(); i += 2; }
            "--results" => { results_path = args.get(i + 1).cloned(); i += 2; }
            "--rate"    => { rate_path    = args.get(i + 1).cloned(); i += 2; }
            "--dry-run" => { dry = true; i += 1; }
            s => { eprintln!("unknown arg: {}", s); return 64; }
        }
    }
    let cfg_path = match config_path { Some(p) => p, None => { eprintln!("config not found: <unset>"); return 66; } };
    if !std::path::Path::new(&cfg_path).exists() { eprintln!("config not found: {}", cfg_path); return 66; }
    let cfg_text = match fs::read_to_string(&cfg_path) { Ok(s) => s, Err(_) => { return 66; } };
    let cfg: Value = match serde_json::from_str(&cfg_text) { Ok(v) => v, Err(_) => { return 66; } };
    let from = cfg.get("max_workers").and_then(Value::as_i64).unwrap_or(0);

    // Determine the graphql remaining
    let gql_remaining = if let Some(ref rate_file) = rate_path {
        fs::read_to_string(rate_file).ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.pointer("/resources/graphql/remaining").and_then(Value::as_i64))
            .unwrap_or(5000)
    } else {
        // REST misreports graphql; query GraphQL directly like factory_gh_quota_merge
        let rest_rem = Command::new("gh").args(["api", "rate_limit"]).output().ok()
            .and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok())
            .and_then(|v| v.pointer("/resources/graphql/remaining").and_then(Value::as_i64))
            .unwrap_or(5000);
        // Prefer the live GraphQL rateLimit query (REST misreports)
        let gql = Command::new("gh").args(["api", "graphql", "-f",
            "query=query{rateLimit{limit remaining used resetAt}}"]).output().ok()
            .and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok())
            .and_then(|v| v.pointer("/data/rateLimit/remaining").and_then(Value::as_i64));
        gql.unwrap_or(rest_rem)
    };

    // Check results file for rate-limit failure text
    let lane_hit = results_path.as_ref().and_then(|p| fs::read_to_string(p).ok())
        .map(|s| {
            let sl = s.to_lowercase();
            sl.contains("rate limit exceeded") || sl.contains("api rate limit")
                || sl.contains("secondary rate limit") || sl.contains("was submitted too quickly")
                || sl.contains("rate-limit") || sl.contains("graphql") && sl.contains("quota")
        }).unwrap_or(false);

    let mut why: Option<String> = None;
    if gql_remaining == 0 { why = Some("graphql remaining 0".into()); }
    if why.is_none() && lane_hit { why = Some("a lane result reports a GitHub rate-limit failure".into()); }

    if why.is_none() {
        println!("{}", json!({"hit": false, "why": null, "from": from, "to": from, "wrote": false}));
        return 0;
    }

    let why_str = why.unwrap();
    // Step down: unlimited (0) → 3, then 3 → 2, 2 → 1, 1 stays 1 (floor)
    let to = match from { 0 => 3, 1 => 1, n => n - 1 };

    if dry || to == from {
        println!("{}", json!({"hit": true, "why": why_str, "from": from, "to": to, "wrote": false}));
        return 0;
    }

    // Write updated max_workers back to config
    let mut new_cfg: Value = serde_json::from_str(&cfg_text).unwrap_or(json!({}));
    new_cfg["max_workers"] = json!(to);
    let tmp = format!("{}.tmp", cfg_path);
    if let Ok(mut f) = fs::File::create(&tmp) {
        let _ = f.write_all(serde_json::to_string_pretty(&new_cfg).unwrap_or_default().as_bytes());
        let _ = f.write_all(b"\n");
        let _ = fs::rename(&tmp, &cfg_path);
        println!("{}", json!({"hit": true, "why": why_str, "from": from, "to": to, "wrote": true}));
    } else {
        println!("{}", json!({"hit": true, "why": why_str, "from": from, "to": to, "wrote": false}));
    }
    0
}
