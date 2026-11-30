use serde_json::{json, Value};
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Path, PathBuf};

pub fn run(args: Vec<String>) -> i32 {
    let dry = args.iter().any(|a| a == "--dry-run");
    let factory_dir_flag = args.iter().position(|a| a == "--factory-dir")
        .and_then(|i| args.get(i + 1))
        .map(String::as_str);
    let positional: Vec<&str> = args.iter()
        .filter(|a| *a != "--dry-run" && !a.starts_with("--"))
        .map(String::as_str)
        .collect();

    if positional.is_empty() {
        eprintln!("usage: factory factory-adopt <target-repo-path> [--factory-dir <path>] [--dry-run]");
        return 64;
    }
    let target_str = positional[0];
    let target = Path::new(target_str);
    if !target.is_dir() {
        eprintln!("error: target '{}' is not a directory", target_str);
        return 64;
    }

    let factory_root = match resolve_factory_root(factory_dir_flag) {
        Some(p) => p,
        None => {
            eprintln!("error: cannot determine factory root. Set FACTORY_DIR or use --factory-dir <path>");
            return 64;
        }
    };

    let skills_src = factory_root.join("skills");
    let snippet_path = factory_root.join("hooks").join("settings-lean-snippet.json");
    if !skills_src.is_dir() {
        eprintln!("error: factory skills dir not found at {}", skills_src.display());
        return 64;
    }
    if !snippet_path.exists() {
        eprintln!("error: hooks snippet not found at {}", snippet_path.display());
        return 64;
    }

    let target_skills_dir = target.join(".claude").join("skills");
    let settings_path = target.join(".claude").join("settings.json");
    let repo_name = target.file_name().and_then(|n| n.to_str()).unwrap_or("unknown");

    println!("SoulTech Factory adoption for: {}", target_str);
    println!("  Factory root:  {}", factory_root.display());
    println!("  Multi-host pattern: .agents/ shared tree");
    println!();

    // Detect host folders
    let mut hosts = vec!["claude"];
    for h in &["codex", "opencode"] {
        if target.join(format!(".{}", h)).is_dir() {
            hosts.push(h);
        }
    }
    println!("Detected hosts: {}", hosts.join(", "));
    println!();

    let agents_dir = target.join(".agents");

    // Step 1: Create .agents/{skills,bin,workflows,hooks} and symlink factory content
    let agents_skills = agents_dir.join("skills");
    let agents_bin = agents_dir.join("bin");
    let agents_workflows = agents_dir.join("workflows");
    let agents_hooks = agents_dir.join("hooks");

    if !dry {
        for d in &[&agents_skills, &agents_bin, &agents_workflows, &agents_hooks] {
            if !d.exists() {
                fs::create_dir_all(d).map_err(|e| {
                    eprintln!("error: cannot create {}: {}", d.display(), e);
                    return 1;
                }).ok();
            }
        }
    }

    // Symlink factory skills → .agents/skills/
    let skill_names = collect_skill_names(&skills_src);
    let mut skills_linked = 0usize;
    let mut skills_already = 0usize;
    for name in &skill_names {
        let link = agents_skills.join(name);
        let dest = skills_src.join(name);
        if link.exists() || link.is_symlink() {
            skills_already += 1;
            continue;
        }
        if dry {
            println!("+ symlink .agents/skills/{} → {}", name, dest.display());
            skills_linked += 1;
            continue;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            if let Err(e) = symlink(&dest, &link) {
                eprintln!("error: cannot symlink {}: {}", name, e);
                return 1;
            }
        }
        skills_linked += 1;
    }

    // Symlink factory scripts → .agents/bin/
    let scripts_src = factory_root.join("scripts");
    let script_names = collect_board_script_names(&scripts_src);
    let mut scripts_linked = 0usize;
    let mut scripts_already = 0usize;
    for name in &script_names {
        let link = agents_bin.join(name);
        let dest = scripts_src.join(name);
        if link.exists() || link.is_symlink() {
            scripts_already += 1;
            continue;
        }
        if dry {
            println!("+ symlink .agents/bin/{} → {}", name, dest.display());
            scripts_linked += 1;
            continue;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            if let Err(e) = symlink(&dest, &link) {
                eprintln!("error: cannot symlink {}: {}", name, e);
                return 1;
            }
        }
        scripts_linked += 1;
    }

    // Step 2: For each host, symlink host/{skills,bin} → .agents/{skills,bin}
    let mut host_links = 0usize;
    let mut host_already = 0usize;
    for host in &hosts {
        let host_dir = target.join(format!(".{}", host));
        let host_skills = host_dir.join("skills");
        let host_bin = host_dir.join("bin");

        if !dry && !host_skills.exists() {
            fs::create_dir_all(&host_skills).ok();
        }
        if !dry && !host_bin.exists() {
            fs::create_dir_all(&host_bin).ok();
        }

        // Link each skill
        for name in &skill_names {
            let link = host_skills.join(name);
            let dest = PathBuf::from("../../.agents/skills").join(name);
            if link.exists() || link.is_symlink() {
                host_already += 1;
                continue;
            }
            if dry {
                println!("+ symlink .{}/skills/{} → .agents/skills/{}", host, name, name);
                host_links += 1;
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::symlink;
                if let Err(e) = symlink(&dest, &link) {
                    eprintln!("warning: cannot symlink .{}/skills/{}: {}", host, name, e);
                }
            }
            host_links += 1;
        }

        // Link each script
        for name in &script_names {
            let link = host_bin.join(name);
            let dest = PathBuf::from("../../.agents/bin").join(name);
            if link.exists() || link.is_symlink() {
                host_already += 1;
                continue;
            }
            if dry {
                println!("+ symlink .{}/bin/{} → .agents/bin/{}", host, name, name);
                host_links += 1;
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::symlink;
                if let Err(e) = symlink(&dest, &link) {
                    eprintln!("warning: cannot symlink .{}/bin/{}: {}", host, name, e);
                }
            }
            host_links += 1;
        }
    }

    // Step 3: merge guard hooks into target/.claude/settings.json
    let snippet_text = fs::read_to_string(&snippet_path).unwrap_or_default();
    let snippet: Value = serde_json::from_str(&snippet_text).unwrap_or(json!({}));
    let settings_path_str = settings_path.to_str().unwrap_or("");
    let mut settings = load_settings(settings_path_str);
    let changed_hooks = merge_hooks(&mut settings, &snippet);

    if dry {
        for h in &changed_hooks { println!("+ hook: {}", h); }
    } else if !changed_hooks.is_empty() {
        if let Err(e) = save_settings(settings_path_str, &settings) {
            eprintln!("error: cannot save settings.json: {}", e);
            return 1;
        }
    }

    // Report
    if dry {
        println!("\n(dry-run — no files changed)");
        return 0;
    }

    println!();
    println!("  .agents/ shared tree:");
    println!("    Skills:  {} linked, {} already present", skills_linked, skills_already);
    println!("    Scripts: {} linked, {} already present", scripts_linked, scripts_already);
    println!("  Host folders ({}):", hosts.join(", "));
    println!("    Links:   {} created, {} already present", host_links, host_already);
    println!("  Hooks:   {} merged into .claude/settings.json", changed_hooks.len());
    println!();
    println!("Next steps:");

    let profile_skill = skills_src.join(repo_name);
    if profile_skill.is_dir() {
        println!("  ✓ /{} skill profile exists in factory", repo_name);
    } else {
        println!("  ⚠ Create skills/{}/SKILL.md in the factory for repo-specific rules", repo_name);
    }
    println!("  ⚠ Run: scripts/factory-org-bootstrap.sh {} \"<Display Name>\"", repo_name);
    println!("  ⚠ Provide GitHub App installation ID to CTO for auto-PR capability");

    0
}

fn resolve_factory_root(override_dir: Option<&str>) -> Option<PathBuf> {
    if let Some(d) = override_dir {
        let p = PathBuf::from(d);
        return if p.is_dir() && p.join("skills").is_dir() { Some(p) } else { None };
    }
    if let Ok(d) = std::env::var("FACTORY_DIR") {
        let p = PathBuf::from(d);
        if p.is_dir() && p.join("skills").is_dir() { return Some(p); }
    }
    // Derive from binary: <factory>/factory-cli/target/{release|debug}/factory
    // ancestors: factory -> target -> factory-cli -> factory root
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().skip(1) {
            if ancestor.join("skills").is_dir() && ancestor.join("factory-cli").is_dir() {
                return Some(ancestor.to_path_buf());
            }
        }
    }
    None
}

fn collect_skill_names(skills_dir: &Path) -> Vec<String> {
    fs::read_dir(skills_dir)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().to_str().map(String::from))
        .collect()
}

fn collect_board_script_names(scripts_dir: &Path) -> Vec<String> {
    fs::read_dir(scripts_dir)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .filter(|e| {
            let path = e.path();
            if !path.is_file() { return false; }
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                // Match factory-*.sh and factory-*.py
                name.starts_with("factory-") && (name.ends_with(".sh") || name.ends_with(".py"))
            } else {
                false
            }
        })
        .filter_map(|e| e.file_name().to_str().map(String::from))
        .collect()
}

fn load_settings(path: &str) -> Value {
    if !Path::new(path).exists() { return json!({}); }
    fs::read_to_string(path).ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .filter(|v: &Value| v.is_object())
        .unwrap_or(json!({}))
}

fn save_settings(path: &str, data: &Value) -> Result<(), String> {
    let p = Path::new(path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = format!("{}.tmp", path);
    let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let s = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    f.write_all(s.as_bytes()).map_err(|e| e.to_string())?;
    f.write_all(b"\n").map_err(|e| e.to_string())?;
    f.flush().map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn merge_hooks(settings: &mut Value, snippet: &Value) -> Vec<String> {
    if settings.get("hooks").is_none() { settings["hooks"] = json!({}); }
    let mut added = Vec::new();
    let snippet_hooks = match snippet.get("hooks").and_then(Value::as_object) {
        Some(h) => h.clone(), None => return added,
    };
    for (event, entries) in &snippet_hooks {
        let entries = match entries.as_array() { Some(a) => a.clone(), None => continue };
        if settings["hooks"].get(event).is_none() { settings["hooks"][event] = json!([]); }
        for entry in &entries {
            let matcher = entry.get("matcher").and_then(Value::as_str).map(String::from);
            let entry_hooks = match entry.get("hooks").and_then(Value::as_array) {
                Some(h) => h.clone(), None => continue,
            };
            let have: Vec<String> = settings["hooks"][event].as_array().unwrap_or(&vec![])
                .iter()
                .filter(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher)
                .flat_map(|e| e.get("hooks").and_then(Value::as_array).map(Vec::clone).unwrap_or_default()
                    .into_iter().filter_map(|h| h.get("command").and_then(Value::as_str).map(String::from)))
                .collect();
            let arr = settings["hooks"][event].as_array_mut().unwrap();
            if !arr.iter().any(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher) {
                let new = if let Some(ref m) = matcher { json!({"matcher": m, "hooks": []}) } else { json!({"hooks": []}) };
                arr.push(new);
            }
            let idx = arr.iter().position(|e| e.get("matcher").and_then(Value::as_str).map(String::from) == matcher).unwrap();
            for h in &entry_hooks {
                let cmd = h.get("command").and_then(Value::as_str).unwrap_or("");
                if !have.contains(&cmd.to_string()) {
                    arr[idx]["hooks"].as_array_mut().unwrap().push(h.clone());
                    added.push(format!("{}/{}: {}", event, matcher.as_deref().unwrap_or("*"), cmd));
                }
            }
        }
    }
    added
}

#[cfg(not(unix))]
fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let dst_path = dst.join(entry.file_name());
        if entry.path().is_dir() { copy_dir_all(&entry.path(), &dst_path)?; }
        else { fs::copy(&entry.path(), &dst_path)?; }
    }
    Ok(())
}
