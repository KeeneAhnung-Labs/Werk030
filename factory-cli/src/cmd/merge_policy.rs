use regex::Regex;
use serde_json::{json, Value};
use std::fs;

const DEFAULT_AUTO_MAX_LINES: i64 = 400;

const DEFAULT_SIZE_EXCLUDE: &[&str] = &[
    "**/package-lock.json", "**/yarn.lock", "**/pnpm-lock.yaml", "**/bun.lockb", "**/bun.lock",
    "**/npm-shrinkwrap.json", "**/Cargo.lock", "**/poetry.lock", "**/uv.lock", "**/Pipfile.lock",
    "**/Gemfile.lock", "**/composer.lock", "**/go.sum", "**/Podfile.lock", "**/pubspec.lock",
    "**/generated/**", "**/__generated__/**", "**/*.generated.*", "**/*.gen.*",
    "**/*.min.js", "**/*.min.css", "**/*.map", "**/*.pb.go", "**/*_pb2.py",
    "**/__snapshots__/**", "**/*.snap",
];

const DEFAULT_MIGRATION_GLOBS: &[&str] = &[
    "supabase/migrations/**", "prisma/migrations/**", "drizzle/**",
    "**/migrations/*.sql", "db/migrate/**", "alembic/versions/**",
];

const DEFAULT_ALLOWED_ENVS: &[&str] = &["test", "staging"];

fn glob_re(pattern: &str) -> Regex {
    let mut out = String::from("^");
    let chars: Vec<char> = pattern.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i..].starts_with(&['*', '*', '/']) { out.push_str("(?:.*/)?"); i += 3; }
        else if chars[i..].starts_with(&['*', '*']) { out.push_str(".*"); i += 2; }
        else if chars[i] == '*' { out.push_str("[^/]*"); i += 1; }
        else if chars[i] == '?' { out.push_str("[^/]"); i += 1; }
        else { out.push_str(&regex::escape(&chars[i].to_string())); i += 1; }
    }
    out.push('$');
    Regex::new(&out).unwrap()
}

fn matches_globs(path: &str, globs: &[&str]) -> Option<String> {
    for g in globs { if glob_re(g).is_match(path) { return Some(g.to_string()); } }
    None
}

fn matches_value_globs(path: &str, globs: &[Value]) -> Option<String> {
    let strs: Vec<&str> = globs.iter().filter_map(Value::as_str).collect();
    matches_globs(path, &strs)
}

pub fn run(config_path: &str, meta_path: &str, diff_path: &str) -> i32 {
    let cfg: Value = match fs::read_to_string(config_path).ok().and_then(|s| serde_json::from_str(&s).ok()) {
        Some(v) => v,
        None => { eprintln!("merge-policy: could not read config"); return 2; }
    };
    let meta: Value = match fs::read_to_string(meta_path).ok().and_then(|s| serde_json::from_str(&s).ok()) {
        Some(v) => v,
        None => { eprintln!("merge-policy: could not read meta"); return 2; }
    };
    if !meta.is_object() || !meta.get("files").map(Value::is_array).unwrap_or(false) { return 2; }
    let diff = fs::read_to_string(diff_path).unwrap_or_default();

    let labels: std::collections::HashSet<String> = meta.get("labels").and_then(Value::as_array).unwrap_or(&vec![])
        .iter().filter_map(|l| l.get("name").and_then(Value::as_str)).map(|s| s.to_lowercase()).collect();
    let paths: Vec<String> = meta.get("files").and_then(Value::as_array).unwrap_or(&vec![])
        .iter().filter_map(|f| f.get("path").and_then(Value::as_str)).map(String::from).collect();
    let added: String = diff.lines().filter(|l| l.starts_with('+') && !l.starts_with("+++"))
        .map(|l| &l[1..]).collect::<Vec<_>>().join("\n").to_lowercase();
    let body = meta.get("body").and_then(Value::as_str).unwrap_or("");

    let policy = cfg.get("merge_policy").cloned().unwrap_or(json!({}));
    let mut human: Vec<Value> = Vec::new();
    let host = cfg.get("host").and_then(Value::as_str);
    let default_policy = policy.get("default").and_then(Value::as_str);
    if default_policy == Some("human") {
        human.push(json!({"category": "default", "why": "merge_policy.default is \"human\""}));
    } else if default_policy.is_none() && host.is_some() && host != Some("claude") {
        // non-Claude host with no explicit default → human (must opt in with "auto")
        human.push(json!({"category": "default", "why": format!("host {}: auto-merge not turned on (set merge_policy.default to \"auto\")", host.unwrap())}));
    }

    let mig_cfg = cfg.get("migrations").cloned().unwrap_or(json!({}));
    let mig_globs: Vec<&str> = mig_cfg.get("globs").and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_else(|| DEFAULT_MIGRATION_GLOBS.to_vec());
    let mig_files: Vec<String> = paths.iter().filter(|p| matches_globs(p, &mig_globs).is_some()).cloned().collect();

    let cap = policy.get("auto_max_lines").and_then(Value::as_i64).unwrap_or(DEFAULT_AUTO_MAX_LINES);
    let files_arr = meta.get("files").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let excl_arr: Vec<&str> = policy.get("size_exclude").and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_else(|| DEFAULT_SIZE_EXCLUDE.to_vec());
    let (size, mig_lines) = if !files_arr.is_empty() && files_arr.iter().all(|f| f.get("additions").is_some()) {
        let (mut s, mut m) = (0i64, 0i64);
        for f in files_arr {
            let n = f.get("additions").and_then(Value::as_i64).unwrap_or(0) + f.get("deletions").and_then(Value::as_i64).unwrap_or(0);
            let p = f.get("path").and_then(Value::as_str).unwrap_or("");
            if mig_files.contains(&p.to_string()) { m += n; } else if matches_globs(p, &excl_arr).is_none() { s += n; }
        }
        (s, m)
    } else {
        (meta.get("additions").and_then(Value::as_i64).unwrap_or(0) + meta.get("deletions").and_then(Value::as_i64).unwrap_or(0), 0)
    };
    if cap > 0 && size > cap {
        let extra = if mig_lines > 0 { format!(" (+{} migration lines counted separately)", mig_lines) } else { String::new() };
        human.push(json!({"category": "size", "why": format!("big PR — please review: {} changed lines > auto_max_lines {}{}", size, cap, extra)}));
    }

    let always_obj = policy.get("always_human");
    if !always_obj.map(Value::is_object).unwrap_or(false) {
        // default categories
        for (cat, lbl_vals, path_globs, kw_list) in &[
            ("money",  vec!["money","payments","billing","pricing"],        vec!["**/billing/**","**/payments/**","**/stripe/**","**/checkout/**"], vec!["stripe.","payment_intent","price_id","invoice.create"]),
            ("auth",   vec!["auth","security"],                              vec!["**/auth/**","**/authz/**","**/permissions/**"],                   vec!["jwt.sign","bcrypt","password_hash","service_role"]),
            ("schema", vec!["schema","destructive"],                         vec![],                                                                 vec!["drop table","drop column","truncate table","rename column","drop schema"]),
        ] {
            let mut hit: Option<String> = None;
            if hit.is_none() { for l in lbl_vals { if labels.contains(&l.to_lowercase()) { hit = Some(format!("label {}", l)); break; } } }
            if hit.is_none() { for p in &paths { if let Some(g) = matches_globs(p, path_globs) { hit = Some(format!("path {} (matches {})", p, g)); break; } } }
            if hit.is_none() { for k in kw_list { if added.contains(&k.to_lowercase()) { hit = Some(format!("keyword \"{}\" in an added line", k)); break; } } }
            if let Some(h) = hit { human.push(json!({"category": cat, "why": h})); }
        }
    } else {
        let always = always_obj.unwrap().as_object().unwrap();
        for (cat, rule) in always {
            let mut hit: Option<String> = None;
            if hit.is_none() { if let Some(lbls) = rule.get("labels").and_then(Value::as_array) { for l in lbls { if let Some(ls) = l.as_str() { if labels.contains(&ls.to_lowercase()) { hit = Some(format!("label {}", ls)); break; } } } } }
            if hit.is_none() { if let Some(pths) = rule.get("paths").and_then(Value::as_array) { for p in &paths { if let Some(g) = matches_value_globs(p, pths) { hit = Some(format!("path {} (matches {})", p, g)); break; } } } }
            if hit.is_none() { if let Some(kws) = rule.get("keywords").and_then(Value::as_array) { for k in kws { if let Some(ks) = k.as_str() { if added.contains(&ks.to_lowercase()) { hit = Some(format!("keyword \"{}\" in an added line", ks)); break; } } } } }
            if let Some(h) = hit { human.push(json!({"category": cat, "why": h})); }
        }
    }

    let mut run: Vec<Value> = Vec::new();
    let mut needs: Vec<String> = Vec::new();
    if !mig_files.is_empty() {
        let allowed: Vec<&str> = mig_cfg.get("allowed_envs").and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_else(|| DEFAULT_ALLOWED_ENVS.to_vec());
        let base = cfg.get("base_branch").and_then(Value::as_str).unwrap_or("main");
        let target = mig_cfg.get("target_env").and_then(Value::as_str)
            .unwrap_or(if base == "main" || base == "master" { "live" } else { "staging" });
        let empty = json!({});
        let cmds = mig_cfg.get("commands").unwrap_or(&empty);
        for env in &allowed {
            let cmd = cmds.get(env).and_then(Value::as_str).unwrap_or("").trim().to_string();
            if !cmd.is_empty() && cmd != "-" { run.push(json!({"env": env, "cmd": cmd})); }
            else if *env == target && cmd.is_empty() { needs.push(format!("<your {} migrate command>   # {}: allowed, but migrations.commands.{} is not set", env, env, env)); }
        }
        if !allowed.contains(&target) {
            let cmd = cmds.get(target).and_then(Value::as_str).unwrap_or("").trim().to_string();
            if cmd != "-" { needs.push(format!("{}   # {}: the base deploys here and it is not in allowed_envs", if cmd.is_empty() { format!("<your {} migrate command>", target) } else { cmd }, target)); }
        }
        if let Some(hs) = mig_cfg.get("human_steps").and_then(Value::as_array) {
            for s in hs { if let Some(ss) = s.as_str() { needs.push(ss.to_string()); } }
        }
    }
    let needs_re = Regex::new(r"(?i)^\s*(?:>\s*)?(?:[-*]\s*)?needs-you:\s*(.+?)\s*$").unwrap();
    for line in body.lines() {
        if let Some(caps) = needs_re.captures(line) {
            let v = caps.get(1).unwrap().as_str().trim_matches('`');
            if v.to_lowercase() != "done" { needs.push(v.to_string()); }
        }
    }
    println!("{}", json!({"human": human, "migrations": mig_files, "run": run, "needs_you": needs, "done": false}));
    0
}
