use serde_json::{json, Value};
use std::fs;
use std::io::Write as IoWrite;
use std::time::SystemTime;

pub fn run(args: Vec<String>) -> i32 {
    let dry = args.iter().any(|a| a == "--dry-run");
    let argv: Vec<&str> = args.iter().filter(|a| *a != "--dry-run").map(String::as_str).collect();
    if argv.len() < 3 || !matches!(argv[0], "hooks" | "allow") {
        eprintln!("usage: settings hooks <settings.json> <snippet.json> [...] [--dry-run]");
        eprintln!("       settings allow <settings.json> <rule> [...] [--dry-run]");
        return 64;
    }
    let (verb, path, rest) = (argv[0], argv[1], &argv[2..]);
    let settings = load(path);
    let mut settings = match settings {
        Ok(s) => s,
        Err(code) => return code,
    };
    let added = match verb {
        "hooks" => {
            let snippets: Vec<Value> = rest.iter().filter_map(|p| {
                fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok())
            }).collect();
            merge_hooks(&mut settings, &snippets)
        }
        "allow" => merge_allow(&mut settings, rest),
        _ => unreachable!(),
    };
    if added.is_empty() {
        println!("    ✓ already present — nothing to change");
        return 0;
    }
    if dry {
        for a in &added { println!("+ {}", a); }
        return 0;
    }
    if let Err(code) = save(path, &settings) { return code; }
    let noun = if verb == "hooks" { "hook command(s)" } else { "permission rule(s)" };
    println!("    ✓ {} {} added", added.len(), noun);
    0
}

fn load(path: &str) -> Result<Value, i32> {
    if !std::path::Path::new(path).exists() { return Ok(json!({})); }
    let text = fs::read_to_string(path).map_err(|_| 2i32)?;
    let v: Value = serde_json::from_str(&text).map_err(|e| {
        eprintln!("    ✗ {} is not valid JSON ({}); left untouched — merge by hand", path, e);
        2i32
    })?;
    if !v.is_object() {
        eprintln!("    ✗ {} is not a JSON object; left untouched", path);
        return Err(2);
    }
    Ok(v)
}

fn save(path: &str, data: &Value) -> Result<(), i32> {
    let p = std::path::Path::new(path);
    if p.exists() {
        let ts = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH)
            .map(|d| d.as_secs()).unwrap_or(0);
        let backup = format!("{}.bak-{}", path, chrono_like_ts(ts));
        let _ = fs::copy(path, &backup);
        println!("    ✓ backup: {}", backup);
    }
    if let Some(parent) = p.parent() { let _ = fs::create_dir_all(parent); }
    let tmp = format!("{}.tmp", path);
    let mut f = fs::File::create(&tmp).map_err(|_| 1i32)?;
    let s = serde_json::to_string_pretty(data).map_err(|_| 1i32)?;
    f.write_all(s.as_bytes()).map_err(|_| 1i32)?;
    f.write_all(b"\n").map_err(|_| 1i32)?;
    f.flush().map_err(|_| 1i32)?;
    fs::rename(&tmp, path).map_err(|_| 1i32)
}

fn chrono_like_ts(ts: u64) -> String {
    // Format: YYYYMMDDHHmmss (approximate, good enough for backup names)
    let secs = ts % (24 * 3600);
    let days = ts / (24 * 3600);
    let h = (secs / 3600) % 24;
    let m = (secs / 60) % 60;
    let s = secs % 60;
    // Days since epoch → approximate date (good enough for backup file names)
    let year = 1970 + days / 365;
    let doy = days % 365;
    let month = doy / 30 + 1;
    let day = doy % 30 + 1;
    format!("{:04}{:02}{:02}{:02}{:02}{:02}", year, month, day, h, m, s)
}

// Two commands that run the same .claude/hooks/<script> are one hook, whatever wrapper an adopter
// put around it (existence check, exec, quoting); otherwise the guard would run twice.
fn hook_key(cmd: &str) -> String {
    let re = regex::Regex::new(r"\.claude/hooks/([A-Za-z0-9._-]+)").unwrap();
    re.captures(cmd).map(|c| c[1].to_string()).unwrap_or_else(|| cmd.to_string())
}

pub fn merge_hooks(settings: &mut Value, snippets: &[Value]) -> Vec<String> {
    if settings.get("hooks").is_none() { settings["hooks"] = json!({}); }
    let mut added = Vec::new();
    for snippet in snippets {
        let snippet_hooks = match snippet.get("hooks").and_then(Value::as_object) {
            Some(h) => h.clone(), None => continue,
        };
        for (event, entries) in &snippet_hooks {
            let entries = match entries.as_array() { Some(a) => a.clone(), None => continue };
            if settings["hooks"].get(event).is_none() { settings["hooks"][event] = json!([]); }
            for entry in &entries {
                let matcher = entry.get("matcher").and_then(Value::as_str).map(String::from);
                let entry_hooks = match entry.get("hooks").and_then(Value::as_array) {
                    Some(h) => h.clone(), None => continue,
                };
                // Collect existing commands for this matcher
                let have: Vec<String> = settings["hooks"][event].as_array().unwrap_or(&vec![]).iter()
                    .filter(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher)
                    .flat_map(|e| e.get("hooks").and_then(Value::as_array).map(Vec::clone).unwrap_or_default().into_iter()
                        .filter_map(|h| h.get("command").and_then(Value::as_str).map(hook_key)))
                    .collect();
                // Find or create the group
                let arr = settings["hooks"][event].as_array_mut().unwrap();
                let group_idx = arr.iter().position(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher);
                if group_idx.is_none() {
                    let new = if let Some(ref m) = matcher { json!({"matcher": m, "hooks": []}) } else { json!({"hooks": []}) };
                    arr.push(new);
                }
                let idx = arr.iter().position(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher).unwrap();
                for h in &entry_hooks {
                    let cmd = h.get("command").and_then(Value::as_str).unwrap_or("");
                    if !have.contains(&hook_key(cmd)) {
                        let arr = settings["hooks"][event].as_array_mut().unwrap();
                        arr[idx]["hooks"].as_array_mut().unwrap().push(h.clone());
                        added.push(format!("{} {}: {}", event, matcher.as_deref().unwrap_or("*"), cmd));
                    }
                }
            }
        }
    }
    added
}

fn merge_allow(settings: &mut Value, rules: &[&str]) -> Vec<String> {
    let perms = settings.as_object_mut().unwrap().entry("permissions").or_insert(json!({}));
    if !perms.is_object() { *perms = json!({}); }
    let allow = perms.as_object_mut().unwrap().entry("allow").or_insert(json!([]));
    if !allow.is_array() { *allow = json!([]); }
    let allow = allow.as_array_mut().unwrap();
    let existing: Vec<String> = allow.iter().filter_map(Value::as_str).map(String::from).collect();
    let mut added = Vec::new();
    for r in rules {
        if !existing.contains(&r.to_string()) {
            allow.push(json!(r));
            added.push(r.to_string());
        }
    }
    added
}
