use regex::Regex;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::shell::{expand, segments};
use super::{deny, read_payload};

const ALLOWED_DIR: &str = ".claude/worktrees";
const ADD_VALUE_OPTS: &[&str] = &["-b", "-B", "--reason"];
const GIT_VALUE_OPTS: &[&str] = &["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"];

fn worktree_targets(
    command: &str,
    cwd: &str,
    env: &HashMap<String, String>,
) -> Vec<(String, String, Option<String>)> {
    let mut found = Vec::new();
    let mut d = cwd.to_string();
    for tokens in segments(command) {
        let mut tokens = tokens;
        // skip variable assignments
        while !tokens.is_empty() && Regex::new(r"^[A-Za-z_][A-Za-z0-9_]*=").unwrap().is_match(&tokens[0]) {
            tokens.remove(0);
        }
        if tokens.is_empty() {
            continue;
        }
        let cmd = &tokens[0];
        let args: Vec<String> = tokens[1..].to_vec();
        if cmd == "cd" {
            if let Some(target) = args.first().and_then(|a| expand(a, env)).or_else(|| env.get("HOME").cloned()) {
                let p = PathBuf::from(&d).join(&target);
                d = normalize(&p);
            }
            continue;
        }
        if !Path::new(cmd).file_name().map_or(false, |n| n == "git") {
            continue;
        }
        let mut git_dir = d.clone();
        let mut i = 0;
        while i < args.len() && args[i].starts_with('-') {
            if args[i] == "-C" {
                if let Some(target) = args.get(i + 1).and_then(|a| expand(a, env)) {
                    let p = PathBuf::from(&git_dir).join(&target);
                    git_dir = normalize(&p);
                }
                i += 2;
            } else if GIT_VALUE_OPTS.contains(&args[i].as_str()) {
                i += 2;
            } else {
                i += 1;
            }
        }
        if i >= args.len() || args[i] != "worktree" || i + 1 >= args.len() {
            continue;
        }
        let sub = &args[i + 1];
        if sub != "add" && sub != "move" {
            continue;
        }
        let mut positional = Vec::new();
        let mut j = i + 2;
        while j < args.len() {
            let a = &args[j];
            if a == "--" {
                positional.extend(args[j + 1..].iter().cloned());
                break;
            }
            if ADD_VALUE_OPTS.contains(&a.as_str()) {
                j += 1;
            } else if !a.starts_with('-') && !Regex::new(r"^\d*[<>]").unwrap().is_match(a) {
                positional.push(a.clone());
            }
            j += 1;
        }
        let idx = if sub == "add" { 0 } else { 1 };
        if positional.len() <= idx {
            continue;
        }
        let raw = positional[idx].clone();
        let ex = expand(&raw, env);
        let resolved = ex.map(|e| normalize(&PathBuf::from(&git_dir).join(&e)));
        found.push((raw, git_dir.clone(), resolved));
    }
    found
}

fn repo_root(toplevel: &str) -> String {
    let marker = format!("{}{}{}", std::path::MAIN_SEPARATOR, ALLOWED_DIR, std::path::MAIN_SEPARATOR);
    if let Some(at) = toplevel.find(&marker) {
        toplevel[..at].to_string()
    } else {
        toplevel.to_string()
    }
}

fn toplevel_of(d: &str) -> Option<String> {
    let mut env: HashMap<String, String> = std::env::vars().collect();
    env.retain(|k, _| !k.starts_with("GIT_"));
    let r = Command::new("git")
        .args(["-C", d, "rev-parse", "--show-toplevel"])
        .envs(&env)
        .output()
        .ok()?;
    if r.status.success() {
        Some(String::from_utf8_lossy(&r.stdout).trim().to_string())
    } else {
        None
    }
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

fn check(command: &str, cwd: &str, env: &HashMap<String, String>) -> Option<String> {
    if !Regex::new(r"\bworktree\b").unwrap().is_match(command) {
        return None;
    }
    for (raw, git_dir, resolved) in worktree_targets(command, cwd, env) {
        let root_of = |d: &str| -> Option<String> {
            toplevel_of(d)
                .or_else(|| {
                    if d == cwd {
                        std::env::var("CLAUDE_PROJECT_DIR").ok()
                    } else {
                        None
                    }
                })
                .map(|top| repo_root(&top))
        };
        let repo = root_of(&git_dir).or_else(|| root_of(cwd));
        let repo = match repo {
            Some(r) => r,
            None => continue,
        };
        let allowed = format!("{}/{}", repo, ALLOWED_DIR);
        if let Some(ref res) = resolved {
            if res.starts_with(&format!("{}/", allowed)) {
                continue;
            }
        }
        let where_str = match &resolved {
            Some(r) => format!("resolves to {}", r),
            None => "cannot be resolved before it runs".to_string(),
        };
        return Some(format!(
            "Blocked: worktree path \"{}\" {}, outside {}/.\n\
             Worktrees live only under .claude/worktrees/ so cleanup-wt and Claude Code's sweep can see them.\n\
             Prefer the Agent tool's isolation: \"worktree\" or `claude --worktree <name>`. If you need git directly:\n\
             \x20 git worktree add .claude/worktrees/<name> -b <branch> <base>\n\
             (from the repo root, with a literal path).",
            raw, where_str, allowed
        ));
    }
    None
}

pub fn run() {
    let result: Result<(), Box<dyn std::error::Error>> = (|| {
        let payload = match read_payload() {
            Some(p) => p,
            None => return Ok(()),
        };
        let command = match payload.tool_input["command"].as_str() {
            Some(c) => c.to_string(),
            None => return Ok(()),
        };
        let env: HashMap<String, String> = std::env::vars().collect();
        if let Some(reason) = check(&command, &payload.cwd, &env) {
            deny(&reason);
        }
        Ok(())
    })();
    let _ = result;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_env(repo: &str) -> HashMap<String, String> {
        let mut env = HashMap::new();
        env.insert("HOME".to_string(), "/Users/test".to_string());
        env.insert("CLAUDE_PROJECT_DIR".to_string(), repo.to_string());
        env
    }

    #[test]
    fn test_allowed_dir() {
        let targets = worktree_targets(
            "git worktree add .claude/worktrees/x -b feat main",
            "/repo",
            &test_env("/repo"),
        );
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].2, Some("/repo/.claude/worktrees/x".to_string()));
    }

    #[test]
    fn test_sibling_blocked() {
        let targets = worktree_targets(
            "git worktree add ../proj-feature -b feat",
            "/repo",
            &test_env("/repo"),
        );
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].2, Some("/proj-feature".to_string()));
    }

    #[test]
    fn test_list_not_add() {
        let targets = worktree_targets("git worktree list", "/repo", &test_env("/repo"));
        assert!(targets.is_empty());
    }

    #[test]
    fn test_quoted_text_not_command() {
        let targets = worktree_targets(
            r#"echo "git worktree add ../x""#,
            "/repo",
            &test_env("/repo"),
        );
        assert!(targets.is_empty());
    }

    #[test]
    fn test_repo_root_worktree() {
        assert_eq!(
            repo_root("/repo/.claude/worktrees/feat"),
            "/repo"
        );
    }

    #[test]
    fn test_repo_root_normal() {
        assert_eq!(repo_root("/repo"), "/repo");
    }

    #[test]
    fn test_move_out_blocked() {
        let targets = worktree_targets(
            "git worktree move .claude/worktrees/a ../a",
            "/repo",
            &test_env("/repo"),
        );
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].2, Some("/a".to_string()));
    }
}
