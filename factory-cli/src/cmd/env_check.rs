use std::env;
use std::fs;

pub fn run(args: Vec<String>) -> i32 {
    let mut file: Option<String> = None;
    let mut keys: Vec<String> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--file" => { file = args.get(i + 1).cloned(); i += 2; }
            "-h" | "--help" => { return 0; }
            s if s.starts_with('-') => { eprintln!("unknown option: {}", s); return 64; }
            _ => { keys.push(args[i].clone()); i += 1; }
        }
    }
    if keys.is_empty() {
        eprintln!("usage: env-check [--file <dotenv>] KEY [KEY ...]");
        return 64;
    }
    for k in &keys {
        if k.is_empty() || !k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            eprintln!("invalid key name: {}", k);
            return 64;
        }
    }

    // Find dotenv file
    let dotenv = file.or_else(|| {
        for f in &[".env.local", ".env"] {
            if std::path::Path::new(f).is_file() { return Some(f.to_string()); }
        }
        None
    });
    let content = dotenv.as_ref().and_then(|p| fs::read_to_string(p).ok()).unwrap_or_default();

    let mut rc = 0i32;
    for key in &keys {
        let state = find_key(&content, key);
        println!("{} {}", key, state);
        if state != "present" { rc = 1; }
    }
    rc
}

fn find_key(content: &str, key: &str) -> &'static str {
    let prefix = format!("{}=", key);
    for line in content.lines() {
        let line = line.trim_start();
        // strip `export ` prefix
        let line = line.strip_prefix("export").map(|l| l.trim_start()).unwrap_or(line);
        if line.starts_with(&prefix) {
            let val = line[prefix.len()..].trim_matches(|c| c == '"' || c == '\'' || c == ' ' || c == '\t' || c == '\r');
            return if val.is_empty() { "empty" } else { "present" };
        }
    }
    "missing"
}
