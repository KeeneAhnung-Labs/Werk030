//! One-time migration of an adopted repo from the pre-Werk030 names (docs/RENAME-PLAN.md, step 3).
//! Old state is copied to the new paths so the repo keeps working, and the untouched originals are
//! parked in `.factory-archive/` until someone deletes them.
use regex::Regex;
use serde_json::Value;
use std::fs;
use std::path::Path;
use std::process::Command;

pub const ARCHIVE: &str = ".factory-archive";
const HOSTS: [&str; 2] = [".claude", ".codex"];

/// Runs every migration step and returns one log line per action taken (or planned, when `dry`).
pub fn migrate(target: &Path, dry: bool) -> Vec<String> {
    let mut log = Vec::new();
    move_state(target, ".claude/super-board", ".claude/factory-board", "claude-super-board", dry, &mut log);
    move_state(target, "docs/super-board", "docs/factory-board", "docs-super-board", dry, &mut log);
    drop_legacy_links(target, dry, &mut log);
    rewrite_hook_commands(target, dry, &mut log);
    log
}

/// Links skills and scripts already in `.agents/` into each host folder that exists.
pub fn link_hosts(target: &Path, skills: &[String], scripts: &[String], dry: bool) -> usize {
    let mut linked = 0;
    for host in HOSTS {
        for (kind, names) in [("skills", skills), ("bin", scripts)] {
            let dir = target.join(host).join(kind);
            if !dir.is_dir() { continue; }
            for name in names {
                let link = dir.join(name);
                if link.exists() || link.is_symlink() || !target.join(".agents").join(kind).join(name).exists() { continue; }
                if dry { println!("+ symlink {}/{}/{} → .agents/{}/{}", host, kind, name, kind, name); linked += 1; continue; }
                #[cfg(unix)]
                {
                    if std::os::unix::fs::symlink(Path::new("../../.agents").join(kind).join(name), &link).is_ok() { linked += 1; }
                }
            }
        }
    }
    linked
}

fn move_state(t: &Path, old: &str, new: &str, archived: &str, dry: bool, log: &mut Vec<String>) {
    let (o, n, a) = (t.join(old), t.join(new), t.join(ARCHIVE).join(archived));
    if !o.is_dir() { return; }
    if n.exists() { log.push(format!("⚠ {} and {} both exist; left both alone, merge them by hand", old, new)); return; }
    if a.exists() { log.push(format!("⚠ {}/{} already exists; left {} alone", ARCHIVE, archived, old)); return; }
    log.push(format!("~ {} → {} (original kept in {}/{})", old, new, ARCHIVE, archived));
    if dry { return; }
    let copied = n.parent().map_or(false, |p| fs::create_dir_all(p).is_ok())
        && Command::new("cp").arg("-R").arg(&o).arg(&n).status().map_or(false, |s| s.success());
    if !copied { log.push(format!("✗ could not copy {} → {}; nothing archived", old, new)); return; }
    rewrite_names(&n);
    let archived_ok = a.parent().map_or(false, |p| fs::create_dir_all(p).is_ok()) && fs::rename(&o, &a).is_ok();
    if !archived_ok { log.push(format!("✗ copied, but could not move {} into {}", old, ARCHIVE)); }
}

/// Rewrites old names inside the copied state (config values, pointer files) so lookups still resolve.
fn rewrite_names(dir: &Path) {
    let rules = [
        (Regex::new(r"super[-_]board").unwrap(), "factory-board"),
        (Regex::new(r"super-(build|qa|review|collect)\b").unwrap(), "factory-$1"),
        (Regex::new(r"\b(?:SUPER_BOARD|SB)_([A-Z])").unwrap(), "FACTORY_$1"),
    ];
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let p = e.path();
        if p.is_symlink() { continue; }
        if p.is_dir() { rewrite_names(&p); continue; }
        let Ok(text) = fs::read_to_string(&p) else { continue };
        let mut out = text.clone();
        for (re, rep) in &rules { out = re.replace_all(&out, *rep).into_owned(); }
        if out != text { let _ = fs::write(&p, out); }
    }
}

/// Removes dangling links whose names come from the old skill and script names.
fn drop_legacy_links(t: &Path, dry: bool, log: &mut Vec<String>) {
    let legacy = |n: &str| n.starts_with("soultech-") || n.starts_with("super-") || n == "tatu";
    let mut dirs = vec![t.join(".agents/skills"), t.join(".agents/bin")];
    for h in HOSTS { dirs.push(t.join(h).join("skills")); dirs.push(t.join(h).join("bin")); }
    let mut removed = 0;
    for d in dirs {
        let Ok(entries) = fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            let (p, name) = (e.path(), e.file_name().to_string_lossy().into_owned());
            if !(p.is_symlink() && !p.exists() && legacy(&name)) { continue; }
            if dry || fs::remove_file(&p).is_ok() { removed += 1; }
        }
    }
    if removed > 0 { log.push(format!("- {} broken link(s) to old skill/script names removed", removed)); }
}

/// Points hook commands at the renamed CLI (`stf hook …` → `factory hook …`).
fn rewrite_hook_commands(t: &Path, dry: bool, log: &mut Vec<String>) {
    let path = t.join(".claude/settings.json");
    let Ok(text) = fs::read_to_string(&path) else { return };
    let Ok(mut settings) = serde_json::from_str::<Value>(&text) else { return };
    let mut n = 0;
    if let Some(h) = settings.get_mut("hooks") { rename_cli(h, &mut n); }
    if n == 0 { return; }
    log.push(format!("~ {} hook command(s): stf → factory (original kept in {}/claude-settings.json)", n, ARCHIVE));
    if dry { return; }
    let backup = t.join(ARCHIVE).join("claude-settings.json");
    if !backup.exists() {
        let _ = fs::create_dir_all(t.join(ARCHIVE));
        if fs::write(&backup, &text).is_err() { log.push("✗ could not back up settings.json; left it unchanged".into()); return; }
    }
    let saved = serde_json::to_string_pretty(&settings).map(|s| fs::write(&path, s + "\n").is_ok()).unwrap_or(false);
    if !saved { log.push("✗ could not write .claude/settings.json".into()); }
}

fn rename_cli(v: &mut Value, n: &mut usize) {
    match v {
        Value::String(s) if s.starts_with("stf ") => { *s = format!("factory {}", &s[4..]); *n += 1; }
        Value::Array(a) => a.iter_mut().for_each(|x| rename_cli(x, n)),
        Value::Object(o) => o.values_mut().for_each(|x| rename_cli(x, n)),
        _ => {}
    }
}
