use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;

use super::shell::segments;
use super::{deny, read_payload};

const GIT_VALUE_OPTS: &[&str] = &["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"];
const PUSH_VALUE_OPTS: &[&str] = &["--repo", "--receive-pack", "--exec", "-o", "--push-option", "--signed"];

fn force_re() -> Regex {
    Regex::new(r"^(-f|--force|--force-with-lease(=.*)?|--force-if-includes)$").unwrap()
}

fn branch_name(r: &str) -> &str {
    let r = r.trim_start_matches('+');
    r.strip_prefix("refs/heads/").unwrap_or(r)
}

struct PushInfo {
    git_dir: String,
    flags: Vec<String>,
    positional: Vec<String>,
}

fn pushes(command: &str, cwd: &str) -> Vec<PushInfo> {
    let mut found = Vec::new();
    let mut d = cwd.to_string();
    for tokens in segments(command) {
        let mut tokens = tokens;
        // skip variable assignments
        while !tokens.is_empty() && Regex::new(r"^[A-Za-z_][A-Za-z0-9_]*=").unwrap().is_match(&tokens[0]) {
            tokens.remove(0);
        }
        // skip sudo/command/env
        while !tokens.is_empty() && ["sudo", "command", "env"].contains(&tokens[0].as_str()) {
            tokens.remove(0);
        }
        if tokens.is_empty() {
            continue;
        }
        let cmd = &tokens[0];
        let args: Vec<String> = tokens[1..].to_vec();
        if cmd == "cd" {
            if let Some(target) = args.first() {
                if !target.contains('$') {
                    let expanded = if target.starts_with('~') {
                        target.replacen('~', &dirs_home(), 1)
                    } else {
                        target.clone()
                    };
                    let p = PathBuf::from(&d).join(&expanded);
                    d = normalize(&p);
                }
            }
            continue;
        }
        if !Path::new(cmd).file_name().map_or(false, |n| n == "git") {
            continue;
        }
        let mut git_dir = d.clone();
        let mut i = 0;
        while i < args.len() && args[i].starts_with('-') {
            if args[i] == "-C" && i + 1 < args.len() {
                let target = &args[i + 1];
                let expanded = if target.starts_with('~') {
                    target.replacen('~', &dirs_home(), 1)
                } else {
                    target.clone()
                };
                let p = PathBuf::from(&git_dir).join(&expanded);
                git_dir = normalize(&p);
                i += 2;
            } else if GIT_VALUE_OPTS.contains(&args[i].as_str()) {
                i += 2;
            } else {
                i += 1;
            }
        }
        if i >= args.len() || args[i] != "push" {
            continue;
        }
        let mut flags = Vec::new();
        let mut positional = Vec::new();
        let mut j = i + 1;
        while j < args.len() {
            let a = &args[j];
            if a == "--" {
                positional.extend(args[j + 1..].iter().cloned());
                break;
            }
            if PUSH_VALUE_OPTS.contains(&a.as_str()) {
                j += 1;
            } else if a.starts_with('-') {
                flags.push(a.clone());
            } else if !Regex::new(r"^\d*[<>]").unwrap().is_match(a) {
                positional.push(a.clone());
            }
            j += 1;
        }
        found.push(PushInfo {
            git_dir,
            flags,
            positional,
        });
    }
    found
}

fn current_branch(d: &str) -> Option<String> {
    let mut env: HashMap<String, String> = std::env::vars().collect();
    env.retain(|k, _| !k.starts_with("GIT_"));
    let r = Command::new("git")
        .args(["-C", d, "symbolic-ref", "--short", "-q", "HEAD"])
        .envs(&env)
        .output()
        .ok()?;
    if r.status.success() {
        let s = String::from_utf8_lossy(&r.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(s) }
    } else {
        None
    }
}

fn protected_branches(project_dir: &str) -> HashSet<String> {
    let mut names: HashSet<String> = ["main", "master"].iter().map(|s| s.to_string()).collect();
    let configs_dir = format!("{}/.claude/factory-board/configs", project_dir);
    if let Ok(entries) = std::fs::read_dir(&configs_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().map_or(false, |e| e == "json") {
                if let Ok(content) = std::fs::read_to_string(&p) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&content) {
                        if let Some(base) = v["base_branch"].as_str() {
                            if !base.is_empty() {
                                names.insert(base.to_string());
                            }
                        }
                    }
                }
            }
        }
    }
    if let Ok(extra) = std::env::var("FACTORY_PROTECTED_BRANCHES") {
        for n in extra.split(',') {
            let n = n.trim();
            if !n.is_empty() {
                names.insert(n.to_string());
            }
        }
    }
    names
}

fn check(
    command: &str,
    cwd: &str,
    protected: &HashSet<String>,
    branch_of: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    if !Regex::new(r"\bpush\b").unwrap().is_match(command) {
        return None;
    }
    let force_pat = force_re();
    for p in pushes(command, cwd) {
        let force = p.flags.iter().any(|f| force_pat.is_match(f))
            || p.positional.get(1..).unwrap_or(&[]).iter().any(|s| s.starts_with('+'));
        let deleting = p.flags.iter().any(|f| f == "-d" || f == "--delete");
        let mut hit: Option<String> = None;

        if p.flags.iter().any(|f| f == "--all" || f == "--mirror" || f == "--branches") {
            let flag = p.flags.iter().find(|f| *f == "--all" || *f == "--mirror" || *f == "--branches").unwrap();
            hit = Some(format!("every branch ({})", flag));
        } else if p.positional.len() <= 1 {
            if !deleting && !p.flags.iter().any(|f| f == "--tags") {
                if let Some(cur) = branch_of(&p.git_dir) {
                    if protected.contains(&cur) {
                        hit = Some(cur);
                    }
                }
            }
        } else {
            for spec in p.positional.get(1..).unwrap_or(&[]) {
                let dst = if spec.contains(':') {
                    spec.split(':').nth(1).unwrap_or(spec)
                } else {
                    spec
                };
                let dst_trimmed = dst.trim_start_matches('+');
                let resolved = if dst_trimmed == "HEAD" || (!spec.contains(':') && spec.trim_start_matches('+') == "HEAD") {
                    branch_of(&p.git_dir).unwrap_or_else(|| dst.to_string())
                } else {
                    dst.to_string()
                };
                let name = branch_name(&resolved);
                if protected.contains(name) {
                    hit = Some(name.to_string());
                    break;
                }
            }
        }

        if let Some(h) = hit {
            let kind = if force {
                "Force push"
            } else if deleting {
                "Delete"
            } else {
                "Direct push"
            };
            let mut sorted: Vec<&String> = protected.iter().collect();
            sorted.sort();
            return Some(format!(
                "Blocked: {} to protected branch {}.\n\
                 Base branches change only through a reviewed PR and the merge gate \
                 (factory-merge-gate.sh). Push a feature branch and open a PR instead:\n\
                 \x20 git push -u origin <feature-branch>\n\
                 Protected here: {}. If this push really is intended, ask the user to run it, \
                 or start Claude Code with FACTORY_ALLOW_PROTECTED_PUSH=1.",
                kind,
                h,
                sorted.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")
            ));
        }
    }
    None
}

fn dirs_home() -> String {
    std::env::var("HOME").unwrap_or_else(|_| "~".to_string())
}

fn normalize(p: &Path) -> String {
    use std::path::Component;
    let mut parts = Vec::new();
    for c in p.components() {
        match c {
            Component::ParentDir => { parts.pop(); }
            Component::CurDir => {}
            _ => parts.push(c),
        }
    }
    if parts.is_empty() {
        return "/".to_string();
    }
    let r: PathBuf = parts.iter().collect();
    r.to_string_lossy().to_string()
}

pub fn run() {
    let result: Result<(), Box<dyn std::error::Error>> = (|| {
        if std::env::var("FACTORY_ALLOW_PROTECTED_PUSH").ok().as_deref() == Some("1") {
            return Ok(());
        }
        let payload = match read_payload() {
            Some(p) => p,
            None => return Ok(()),
        };
        let command = match payload.tool_input["command"].as_str() {
            Some(c) => c.to_string(),
            None => return Ok(()),
        };
        let project = std::env::var("CLAUDE_PROJECT_DIR").unwrap_or_else(|_| payload.cwd.clone());
        let protected = protected_branches(&project);
        if let Some(reason) = check(&command, &payload.cwd, &protected, &current_branch) {
            deny(&reason);
        }
        Ok(())
    })();
    let _ = result;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn protected() -> HashSet<String> {
        ["main", "master", "staging"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    }

    fn always_main(d: &str) -> Option<String> {
        let _ = d;
        Some("main".to_string())
    }

    fn on_feat(d: &str) -> Option<String> {
        let _ = d;
        Some("feat".to_string())
    }

    #[test]
    fn test_force_push_main_denied() {
        let r = check("git push --force origin main", "/repo", &protected(), &always_main);
        assert!(r.is_some());
        assert!(r.unwrap().contains("Force push"));
    }

    #[test]
    fn test_bare_push_on_main_denied() {
        let r = check("git push", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_push_head_on_main_denied() {
        let r = check("git push origin HEAD", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_plus_refspec_denied() {
        let r = check("git push origin +main", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_delete_main_denied() {
        let r = check("git push origin --delete main", "/repo", &protected(), &always_main);
        assert!(r.is_some());
        assert!(r.unwrap().contains("Delete"));
    }

    #[test]
    fn test_all_denied() {
        let r = check("git push --all origin", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_refspec_into_master_denied() {
        let r = check("git push origin feat:refs/heads/master", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_feature_branch_allowed() {
        let r = check("git push -u origin feat", "/repo", &protected(), &on_feat);
        assert!(r.is_none());
    }

    #[test]
    fn test_force_feature_allowed() {
        let r = check("git push --force-with-lease origin feat", "/repo", &protected(), &on_feat);
        assert!(r.is_none());
    }

    #[test]
    fn test_bare_push_on_feat_allowed() {
        let r = check("git push", "/repo", &protected(), &on_feat);
        assert!(r.is_none());
    }

    #[test]
    fn test_tags_only_allowed() {
        let r = check("git push origin --tags", "/repo", &protected(), &always_main);
        assert!(r.is_none());
    }

    #[test]
    fn test_quoted_text_allowed() {
        let r = check(r#"echo "git push --force origin main""#, "/repo", &protected(), &always_main);
        assert!(r.is_none());
    }

    #[test]
    fn test_cd_then_push() {
        let r = check("cd /repo && git push origin main", "/", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_force_with_lease_head_main() {
        let r = check("git push --force-with-lease origin HEAD:main", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }

    #[test]
    fn test_force_push_staging_denied() {
        let r = check("git push -f origin staging", "/repo", &protected(), &always_main);
        assert!(r.is_some());
    }
}
