// Which agent host runs this shell: claude, codex or opencode. Ported from the upstream
// super-board-host.sh (MIT, see NOTICE). A shell with no known sign gets no answer (exit 65):
// guessing Claude there would start the wrong backend.
//
// Signals: Codex sets CODEX_THREAD_ID / CODEX_SESSION_ID in every shell; OpenCode sets
// OPENCODE=1 (checked before CLAUDECODE, which leaks into OpenCode started from Claude);
// Claude Code sets CLAUDECODE=1. Not used: CODEX_HOME and AGENT=1 (other tools set them).
// Order: FACTORY_HOST, Codex ids, OPENCODE, CLAUDECODE, then the config's top-level "host".
use serde_json::Value;
use std::env;
use std::fs;

const HOSTS: [&str; 3] = ["claude", "codex", "opencode"];

fn set(name: &str) -> bool {
    env::var(name).map(|v| !v.is_empty()).unwrap_or(false)
}

pub fn run(args: Vec<String>) -> i32 {
    let config = match args.as_slice() {
        [] => None,
        [flag, path] if flag == "--config" => Some(path.clone()),
        _ => { eprintln!("usage: factory host [--config <config.json>]"); return 64; }
    };
    if let Ok(forced) = env::var("FACTORY_HOST") {
        if !forced.is_empty() {
            if HOSTS.contains(&forced.as_str()) { println!("{}", forced); return 0; }
            eprintln!("factory host: FACTORY_HOST must be claude, codex or opencode");
            return 64;
        }
    }
    let sign = if set("CODEX_THREAD_ID") || set("CODEX_SESSION_ID") { Some("codex") }
        else if set("OPENCODE") { Some("opencode") }
        else if set("CLAUDECODE") { Some("claude") }
        else { None };
    if let Some(host) = sign { println!("{}", host); return 0; }
    let saved = config
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|value| value.get("host").and_then(Value::as_str).map(String::from))
        .filter(|host| !host.is_empty());
    match saved {
        Some(host) if HOSTS.contains(&host.as_str()) => { println!("{}", host); 0 }
        Some(host) => { eprintln!("factory host: config host must be claude, codex or opencode, got '{}'", host); 64 }
        None => {
            eprintln!("factory host: unknown agent host. Pick one: FACTORY_HOST=claude|codex|opencode, or set \"host\" in the board config");
            65
        }
    }
}
