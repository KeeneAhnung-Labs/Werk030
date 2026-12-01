use serde_json::Value;
use std::env;
use std::fs;
use std::process::Command;

const BUDGET_DEFAULT: i64 = 150;
const MIN_GRAPHQL_DEFAULT: i64 = 200;
const MIN_REST: i64 = 500;
pub const BUDGET_EXHAUSTED: i32 = 73;

fn state_file() -> String {
    env::var("FACTORY_GH_GUARD_STATE_FILE")
        .unwrap_or_else(|_| format!("{}/factory-board-gh-budget-{}", env::var("TMPDIR").unwrap_or_else(|_| "/tmp".into()), std::process::id()))
}

fn budget_read() -> i64 {
    fs::read_to_string(state_file()).ok().and_then(|s| s.trim().parse().ok()).unwrap_or(BUDGET_DEFAULT)
}

fn budget_write(n: i64) { let _ = fs::write(state_file(), n.to_string()); }

fn quota_graphql() -> Option<(i64, i64)> {
    let out = Command::new("gh").args(["api", "graphql", "-f", "query=query{rateLimit{remaining resetAt}}"]).output().ok()?;
    if !out.status.success() { return None; }
    let v: Value = serde_json::from_slice(&out.stdout).ok()?;
    let rl = v.pointer("/data/rateLimit")?;
    let rem = rl.get("remaining").and_then(Value::as_i64)?;
    // Parse ISO 8601 reset timestamp to unix seconds
    let reset = rl.get("resetAt").and_then(Value::as_str).and_then(|s| {
        Command::new("date").args(["-jf", "%Y-%m-%dT%H:%M:%SZ", s, "+%s"]).output().ok()
            .or_else(|| Command::new("date").args(["-d", s, "+%s"]).output().ok())
            .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse().ok())
    }).unwrap_or(0);
    Some((rem, reset))
}

fn rest_quota() -> (Value, i64, i64) {
    let raw = Command::new("gh").args(["api", "rate_limit"]).output().ok()
        .and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    let rest_rem = raw.pointer("/resources/core/remaining").and_then(Value::as_i64).unwrap_or(5000);
    let (mut gql_rem, mut gql_reset) = (raw.pointer("/resources/graphql/remaining").and_then(Value::as_i64).unwrap_or(5000), 0i64);
    if let Some((rem, reset)) = quota_graphql() { gql_rem = rem; gql_reset = reset; }
    let merged = serde_json::json!({
        "resources": {
            "graphql": {"remaining": gql_rem, "reset": gql_reset, "limit": raw.pointer("/resources/graphql/limit").and_then(Value::as_i64).unwrap_or(5000)},
            "core": {"remaining": rest_rem, "reset": raw.pointer("/resources/core/reset").and_then(Value::as_i64).unwrap_or(0), "limit": raw.pointer("/resources/core/limit").and_then(Value::as_i64).unwrap_or(5000)},
        }
    });
    (merged, gql_rem, rest_rem)
}

pub fn run(verb: &str, args: &[String]) -> i32 {
    match verb {
        "check" => {
            let min = args.first().and_then(|s| s.parse().ok()).unwrap_or(MIN_GRAPHQL_DEFAULT);
            let (payload, gql_rem, rest_rem) = rest_quota();
            if gql_rem < min {
                let reset = payload.pointer("/resources/graphql/reset").and_then(Value::as_i64).unwrap_or(0);
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
                let wait = (reset - now + 10).max(60).min(3600);
                eprintln!("[gh-guard] GraphQL low: {} left (<{}); sleeping {}s", gql_rem, min, wait);
                std::thread::sleep(std::time::Duration::from_secs(wait as u64));
            } else if rest_rem < MIN_REST {
                eprintln!("[gh-guard] REST low: {} left — pausing 60s to let the token breathe", rest_rem);
                std::thread::sleep(std::time::Duration::from_secs(60));
            }
            0
        }
        "summary" => {
            let (payload, _, _) = rest_quota();
            let gql_rem = payload.pointer("/resources/graphql/remaining").and_then(Value::as_i64).unwrap_or(0);
            let gql_lim = payload.pointer("/resources/graphql/limit").and_then(Value::as_i64).unwrap_or(0);
            let rest_rem = payload.pointer("/resources/core/remaining").and_then(Value::as_i64).unwrap_or(0);
            let rest_lim = payload.pointer("/resources/core/limit").and_then(Value::as_i64).unwrap_or(0);
            println!("[gh-guard] graphql={}/{} rest={}/{}", gql_rem, gql_lim, rest_rem, rest_lim);
            0
        }
        "budget-init" => {
            let n = args.first().and_then(|s| s.parse().ok()).unwrap_or(BUDGET_DEFAULT);
            budget_write(n); 0
        }
        "budget-spend" => {
            let cost = args.first().and_then(|s| s.parse().ok()).unwrap_or(1i64);
            let rem = budget_read() - cost;
            budget_write(rem);
            if rem <= 0 { eprintln!("[gh-guard] worker gh-call budget exhausted — halting to protect shared quota"); return BUDGET_EXHAUSTED; }
            0
        }
        "budget-remaining" => { println!("{}", budget_read()); 0 }
        _ => { eprintln!("[gh-guard] unknown verb: {}", verb); 64 }
    }
}
