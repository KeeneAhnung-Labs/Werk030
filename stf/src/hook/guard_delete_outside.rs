use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::shell::{expand_with_locals, segments_with_dollar_mark};
use super::{deny, read_payload};

const RM_CMDS: &[&str] = &["rm", "rmdir", "unlink", "trash"];
const TEMP_ROOTS: &[&str] = &["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];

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

fn under(path: &str, root: &str) -> bool {
    path == root || path.starts_with(&format!("{}/", root.trim_end_matches('/')))
}

fn verdict(path: &str, project: &str, env: &HashMap<String, String>) -> Option<String> {
    let home = env.get("HOME").map(|h| normalize(Path::new(h)));
    let real_dir = std::fs::canonicalize(Path::new(path).parent().unwrap_or(Path::new("/")))
        .map(|p| {
            let base = Path::new(path).file_name().unwrap_or_default();
            p.join(base).to_string_lossy().to_string()
        })
        .unwrap_or_default();
    let forms: Vec<&str> = if real_dir.is_empty() {
        vec![path]
    } else {
        vec![path, &real_dir]
    };
    if forms.iter().any(|p| *p == "/") || (home.is_some() && forms.iter().any(|p| Some(p.to_string()) == home)) {
        return Some("is the filesystem root or your home directory".to_string());
    }
    let real_project = std::fs::canonicalize(project)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let roots: Vec<&str> = if real_project.is_empty() {
        vec![project]
    } else {
        vec![project, &real_project]
    };
    if forms.iter().any(|p| roots.iter().any(|r| under(p, r))) {
        return None;
    }
    let mut temps: Vec<String> = TEMP_ROOTS.iter().map(|s| s.to_string()).collect();
    if let Some(tmpdir) = env.get("TMPDIR") {
        temps.push(normalize(Path::new(tmpdir)));
    }
    if forms.iter().any(|p| {
        temps
            .iter()
            .any(|t| under(p, t) && p.trim_end_matches('/') != t.trim_end_matches('/'))
    }) {
        return None;
    }
    Some(format!("is outside the project ({})", project))
}

struct Target {
    cmd: String,
    raw: String,
    resolved: Option<String>,
}

fn targets(command: &str, cwd: &str, env: &HashMap<String, String>) -> Vec<Target> {
    let mut found = Vec::new();
    let mut d = cwd.to_string();
    let mut local: HashSet<String> = HashSet::new();

    for tokens in segments_with_dollar_mark(command) {
        let mut tokens = tokens;
        // track variable assignments
        while !tokens.is_empty()
            && Regex::new(r"^[A-Za-z_][A-Za-z0-9_]*=")
                .unwrap()
                .is_match(&tokens[0])
        {
            let name = tokens[0].split('=').next().unwrap().to_string();
            local.insert(name);
            tokens.remove(0);
        }
        // skip wrappers
        while !tokens.is_empty()
            && ["sudo", "command", "nice", "time", "xargs"].contains(&tokens[0].as_str())
        {
            tokens.remove(0);
        }
        // track local/export/etc variable declarations
        if !tokens.is_empty()
            && ["export", "local", "read", "for"].contains(&tokens[0].as_str())
        {
            for t in &tokens[1..] {
                if Regex::new(r"^[A-Za-z_]").unwrap().is_match(t) {
                    let name = t.split('=').next().unwrap().to_string();
                    local.insert(name);
                }
            }
            continue;
        }
        if tokens.is_empty() {
            continue;
        }
        let cmd_base = Path::new(&tokens[0])
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let args: Vec<String> = tokens[1..].to_vec();

        if cmd_base == "cd" {
            if let Some(target) = args.first() {
                if let Some(expanded) = expand_with_locals(target, env, &local) {
                    let p = PathBuf::from(&d).join(&expanded);
                    d = normalize(&p);
                } else if let Some(home) = env.get("HOME") {
                    d = home.clone();
                }
            } else if let Some(home) = env.get("HOME") {
                d = home.clone();
            }
            continue;
        }

        let resolve = |word: &str, base: Option<&str>| -> Option<String> {
            let ex = expand_with_locals(word, env, &local)?;
            if ex.is_empty() {
                return None;
            }
            Some(normalize(&PathBuf::from(base.unwrap_or(&d)).join(&ex)))
        };

        if RM_CMDS.contains(&cmd_base.as_str()) {
            let mut words = Vec::new();
            let mut end = false;
            for a in &args {
                if !end && a == "--" {
                    end = true;
                } else if end || !a.starts_with('-') || a == "-" {
                    words.push(a.clone());
                }
            }
            for w in &words {
                found.push(Target {
                    cmd: cmd_base.clone(),
                    raw: w.clone(),
                    resolved: resolve(w, None),
                });
            }
        } else if cmd_base == "find" {
            let has_delete = args.iter().any(|a| a == "-delete")
                || args.iter().enumerate().any(|(i, a)| {
                    a == "-exec"
                        && args.get(i + 1).map_or(false, |next| {
                            let n = Path::new(next)
                                .file_name()
                                .map(|f| f.to_string_lossy().to_string())
                                .unwrap_or_default();
                            RM_CMDS.contains(&n.as_str())
                        })
                });
            if has_delete {
                for w in &args {
                    if w.starts_with('-') || w == "!" || w == "(" || w == ")" {
                        break;
                    }
                    found.push(Target {
                        cmd: "find".to_string(),
                        raw: w.clone(),
                        resolved: resolve(w, None),
                    });
                }
            }
        } else if cmd_base == "git" {
            let mut git_dir = d.clone();
            let mut i = 0;
            while i < args.len() && args[i].starts_with('-') {
                if args[i] == "-C" && i + 1 < args.len() {
                    git_dir = resolve(&args[i + 1], Some(&git_dir)).unwrap_or(git_dir.clone());
                    i += 2;
                } else if ["-c", "--git-dir", "--work-tree"].contains(&args[i].as_str()) {
                    i += 2;
                } else {
                    i += 1;
                }
            }
            if i < args.len() && args[i] == "clean" {
                found.push(Target {
                    cmd: "git clean".to_string(),
                    raw: git_dir.clone(),
                    resolved: Some(git_dir),
                });
            }
        }
    }
    found
}

fn check(command: &str, cwd: &str, project: &str, env: &HashMap<String, String>) -> Option<String> {
    if !Regex::new(r"\b(rm|rmdir|unlink|trash|find|clean)\b")
        .unwrap()
        .is_match(command)
    {
        return None;
    }
    for t in targets(command, cwd, env) {
        let resolved = match &t.resolved {
            Some(r) => r,
            None => continue,
        };
        if let Some(why) = verdict(resolved, project, env) {
            return Some(format!(
                "Blocked: {} target \"{}\" resolves to {}, which {}.\n\
                 Deleting outside the project is never part of a task here. Delete inside the repo \
                 (or a temp dir under /tmp or $TMPDIR), or ask the user to run it themselves.",
                t.cmd, t.raw, resolved, why
            ));
        }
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
        let project = normalize(Path::new(
            &std::env::var("CLAUDE_PROJECT_DIR").unwrap_or_else(|_| payload.cwd.clone()),
        ));
        let env: HashMap<String, String> = std::env::vars().collect();
        if let Some(reason) = check(&command, &payload.cwd, &project, &env) {
            deny(&reason);
        }
        Ok(())
    })();
    let _ = result;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env() -> HashMap<String, String> {
        let mut m = HashMap::new();
        m.insert("HOME".to_string(), "/Users/someone".to_string());
        m
    }

    fn proj() -> &'static str {
        "/work/sb-guard-proj"
    }

    #[test]
    fn test_rm_root_denied() {
        assert!(check("rm -rf /", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_home_denied() {
        assert!(check("rm -rf ~", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_home_var_denied() {
        assert!(check(r#"rm -rf "$HOME/""#, proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_sibling_denied() {
        assert!(check("rm -rf ../other-project", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_absolute_outside_denied() {
        assert!(check("rm -rf /Users/someone/Documents/x", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_cd_out_then_delete_denied() {
        assert!(check("cd .. && rm -rf sub-of-parent", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rmdir_outside_denied() {
        assert!(check("rmdir /opt/x", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_find_delete_outside_denied() {
        assert!(check(r#"find ~/Downloads -name "*.zip" -delete"#, proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_find_exec_rm_outside_denied() {
        assert!(check(r"find /var/log -exec rm {} \;", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_git_clean_outside_denied() {
        assert!(check("git -C /usr/local/src/x clean -fdx", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_unset_var_denied() {
        assert!(check(r#"rm -rf "$UNSET_VAR_XYZ/""#, proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_sudo_rm_outside_denied() {
        assert!(check("sudo rm -rf /etc/hosts", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_tmp_root_denied() {
        assert!(check("rm -rf /tmp", proj(), proj(), &env()).is_some());
    }

    #[test]
    fn test_rm_inside_project_allowed() {
        assert!(check("rm -rf sub build/ ./dist", proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_rm_absolute_inside_allowed() {
        let cmd = format!("rm -rf {}/sub", proj());
        assert!(check(&cmd, proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_cd_inside_then_delete_allowed() {
        assert!(check("cd sub && rm -f a.txt", proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_find_delete_inside_allowed() {
        assert!(check(r#"find . -name "*.pyc" -delete"#, proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_git_clean_inside_allowed() {
        assert!(check("git clean -fdx", proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_rm_inside_tmp_allowed() {
        assert!(check("rm -rf /tmp/sb-test-123", proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_unknowable_value_allowed() {
        assert!(check(r#"T=$(mktemp -d); rm -rf "$T/x""#, proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_quoted_text_allowed() {
        assert!(check(r#"echo "rm -rf /""#, proj(), proj(), &env()).is_none());
    }

    #[test]
    fn test_no_deletion_allowed() {
        assert!(check("ls -la ~ && git status", proj(), proj(), &env()).is_none());
    }
}
