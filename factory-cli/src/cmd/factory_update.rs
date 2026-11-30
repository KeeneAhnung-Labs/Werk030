use serde_json::{json, Value};
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::legacy;

pub fn run(args: Vec<String>) -> i32 {
    let dry = args.iter().any(|a| a == "--dry-run");
    let no_pull = args.iter().any(|a| a == "--no-pull");
    let factory_dir_flag = args.iter().position(|a| a == "--factory-dir")
        .and_then(|i| args.get(i + 1))
        .map(String::as_str);
    let positional: Vec<&str> = args.iter()
        .filter(|a| *a != "--dry-run" && !a.starts_with("--"))
        .map(String::as_str)
        .collect();

    if positional.is_empty() {
        eprintln!("usage: factory factory-update <target-repo-path> [--factory-dir <path>] [--dry-run] [--no-pull]");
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

    let agents_dir = target.join(".agents");
    if !agents_dir.is_dir() {
        eprintln!("error: {} not adopted yet — run 'factory factory-adopt {}' first", target_str, target_str);
        return 64;
    }

    let repo_name = target.file_name().and_then(|n| n.to_str()).unwrap_or("unknown");
    println!("⏺ Factory update for: {}", repo_name);
    println!();

    // Step 0: Migrate pre-Werk030 names (state folders, dead links, hook commands)
    let migrated = legacy::migrate(target, dry);
    if !migrated.is_empty() {
        println!("Migrating old names:");
        for line in &migrated { println!("  {}", line); }
        println!("  Delete {} once the repo works as before.", legacy::ARCHIVE);
        println!();
    }

    // Step 1: Pull latest factory changes
    println!("Checking factory for updates...");
    if no_pull {
        println!("(--no-pull: skipped)");
    } else if !dry {
        let pull_output = Command::new("git")
            .arg("-C")
            .arg(&factory_root)
            .arg("pull")
            .arg("--ff-only")
            .output();

        match pull_output {
            Ok(output) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                if stdout.contains("Already up to date") {
                    println!("✓ Factory is up to date");
                } else {
                    println!("✓ Factory updated:");
                    for line in stdout.lines().take(5) {
                        println!("  {}", line);
                    }
                }
            },
            Err(e) => {
                eprintln!("⚠ Cannot pull factory updates: {}", e);
                eprintln!("  Continuing with current factory version...");
            }
        }
    } else {
        println!("(dry-run: would pull factory updates)");
    }
    println!();

    // Step 2: Re-symlink skills and scripts (picks up new ones)
    let skills_src = factory_root.join("skills");
    let scripts_src = factory_root.join("scripts");
    let agents_skills = agents_dir.join("skills");
    let agents_bin = agents_dir.join("bin");

    let skill_names = collect_skill_names(&skills_src);
    let script_names = collect_board_script_names(&scripts_src);

    let mut new_skills = 0usize;
    let mut new_scripts = 0usize;

    // Link new skills
    for name in &skill_names {
        let link = agents_skills.join(name);
        if link.exists() || link.is_symlink() { continue; }

        let dest = skills_src.join(name);
        if dry {
            println!("+ new skill: {}", name);
            new_skills += 1;
            continue;
        }

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            if symlink(&dest, &link).is_ok() {
                new_skills += 1;
            }
        }
    }

    // Link new scripts
    for name in &script_names {
        let link = agents_bin.join(name);
        if link.exists() || link.is_symlink() { continue; }

        let dest = scripts_src.join(name);
        if dry {
            println!("+ new script: {}", name);
            new_scripts += 1;
            continue;
        }

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            if symlink(&dest, &link).is_ok() {
                new_scripts += 1;
            }
        }
    }

    let host_links = legacy::link_hosts(target, &skill_names, &script_names, dry);

    // Step 3: Update GitHub templates
    let mut new_templates = Vec::new();
    let gh_templates_src = factory_root.join(".github");
    let gh_templates_target = target.join(".github");

    if gh_templates_src.is_dir() {
        if !dry && !gh_templates_target.exists() {
            fs::create_dir_all(&gh_templates_target).ok();
        }

        // PR template
        let pr_template_src = gh_templates_src.join("pull_request_template.md");
        let pr_template_dst = gh_templates_target.join("pull_request_template.md");
        if pr_template_src.exists() && !pr_template_dst.exists() {
            if dry {
                println!("+ new template: .github/pull_request_template.md");
                new_templates.push("pull_request_template.md".to_string());
            } else {
                fs::copy(&pr_template_src, &pr_template_dst).ok();
                new_templates.push("pull_request_template.md".to_string());
            }
        }

        // Issue templates
        let issue_templates_src = gh_templates_src.join("ISSUE_TEMPLATE");
        let issue_templates_dst = gh_templates_target.join("ISSUE_TEMPLATE");
        if issue_templates_src.is_dir() {
            if !dry && !issue_templates_dst.exists() {
                fs::create_dir_all(&issue_templates_dst).ok();
            }

            if let Ok(entries) = fs::read_dir(&issue_templates_src) {
                for entry in entries.flatten() {
                    let src_path = entry.path();
                    if !src_path.is_file() { continue; }

                    let name = match src_path.file_name().and_then(|n| n.to_str()) {
                        Some(n) => n,
                        None => continue,
                    };

                    let dst_path = issue_templates_dst.join(name);
                    if dst_path.exists() { continue; }

                    if dry {
                        println!("+ new template: .github/ISSUE_TEMPLATE/{}", name);
                        new_templates.push(name.to_string());
                    } else {
                        fs::copy(&src_path, &dst_path).ok();
                        new_templates.push(name.to_string());
                    }
                }
            }
        }
    }

    // Step 4: Update guard hooks
    let hooks_src = factory_root.join("hooks");
    let agents_hooks = agents_dir.join("hooks");
    let mut new_hooks = Vec::new();

    if let Ok(entries) = fs::read_dir(&hooks_src) {
        for entry in entries.flatten() {
            let src_path = entry.path();
            if !src_path.is_file() { continue; }

            let name = match src_path.file_name().and_then(|n| n.to_str()) {
                Some(n) if n.starts_with("guard-") && n.ends_with(".sh") => n,
                _ => continue,
            };

            let link = agents_hooks.join(name);
            if link.exists() || link.is_symlink() { continue; }

            if dry {
                println!("+ new hook: {}", name);
                new_hooks.push(name.to_string());
                continue;
            }

            #[cfg(unix)]
            {
                use std::os::unix::fs::symlink;
                if symlink(&src_path, &link).is_ok() {
                    new_hooks.push(name.to_string());
                }
            }
        }
    }

    // Step 5: Check AGENTS.md for rule 17
    let agents_md = target.join("AGENTS.md");
    let needs_rule17 = if agents_md.exists() {
        fs::read_to_string(&agents_md)
            .map(|content| !content.contains("### 17 · AI-first artifacts"))
            .unwrap_or(false)
    } else {
        false
    };

    // Report
    println!();
    if new_skills > 0 {
        println!("✓ Skills:    {} new", new_skills);
    }
    if new_scripts > 0 {
        println!("✓ Scripts:   {} new", new_scripts);
    }
    if !new_templates.is_empty() {
        println!("✓ Templates: {} new", new_templates.len());
        for t in &new_templates {
            println!("  → {}", t);
        }
    }
    if !new_hooks.is_empty() {
        println!("✓ Hooks:     {} new", new_hooks.len());
        for h in &new_hooks {
            println!("  → {}", h);
        }
    }

    if host_links > 0 {
        println!("✓ Host links: {} new (.claude/.codex → .agents)", host_links);
    }

    if new_skills == 0 && new_scripts == 0 && host_links == 0 && new_templates.is_empty() && new_hooks.is_empty() {
        println!("✓ No new files to link");
    }

    if needs_rule17 {
        println!();
        println!("⚠ AGENTS.md missing rule 17 (AI-first artifacts)");
        println!("  See: {}/AGENTS.md § 17", factory_root.display());
        println!("  Add manually or re-run factory-adopt");
    }

    println!();
    if dry {
        println!("(dry-run — no files changed)");
    }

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
                name.starts_with("factory-") && (name.ends_with(".sh") || name.ends_with(".py"))
            } else {
                false
            }
        })
        .filter_map(|e| e.file_name().to_str().map(String::from))
        .collect()
}
