//! PreToolUse(Bash): an agent never merges, approves, releases or publishes, and never writes the `done` that
//! approves (FRN-02, FRN-08, FBR-31). The merge gate is unaffected: it calls `gh` itself, not through this tool.
//! It stops the plain command, not a script that hides one; branch rules on the host are the real boundary.
//! The same rules as `hooks/guard-outward.py`.

use super::{deny, read_payload, shell::segments};

const PREFIXES: [&str; 11] = ["sudo", "command", "env", "exec", "nohup", "time", "then", "do", "else", "!", "{"];

pub fn run() {
    if std::env::var("FACTORY_ALLOW_OUTWARD").as_deref() == Ok("1") {
        return;
    }
    let Some(payload) = read_payload() else { return };
    let Some(what) = payload.tool_input["command"].as_str().and_then(|c| refused(c, 0)) else { return };
    deny(&format!(
        "Blocked by guard-outward: an agent may not {what}. Merge only through factory-merge-gate.sh; \
         approving and publishing are a person's job. If the user really wants this, ask them to run it, \
         or start Claude Code with FACTORY_ALLOW_OUTWARD=1."
    ));
}

fn refused(command: &str, depth: u8) -> Option<&'static str> {
    segments(command).iter().find_map(|tokens| check(tokens, depth))
}

fn check(tokens: &[String], depth: u8) -> Option<&'static str> {
    let assignment = |t: &String| t.split_once('=').is_some_and(|(k, _)| {
        !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    });
    let start = tokens.iter().position(|t| !assignment(t) && !PREFIXES.contains(&t.as_str()))?;
    let (cmd, args) = tokens[start..].split_first()?;
    let words = words(args);
    let publishes = || words.iter().take(2).any(|w| *w == "publish") && !args.iter().any(|a| a == "--dry-run");
    match cmd.rsplit('/').next().unwrap_or(cmd) {
        "bash" | "sh" | "zsh" if depth < 2 => {
            let at = args.iter().position(|a| a.starts_with('-') && !a.starts_with("--") && a.contains('c'))?;
            refused(args.get(at + 1)?, depth + 1)
        }
        "gh" => gh(args, &words),
        "npm" | "pnpm" | "yarn" | "bun" | "cargo" | "uv" | "poetry" if publishes() => Some("publish a package"),
        "twine" if words.first() == Some(&"upload") => Some("publish a package"),
        "gem" if words.first() == Some(&"push") => Some("publish a package"),
        _ => None,
    }
}

/** The arguments that are not flags, nor the value of a flag that names the repository. */
fn words(args: &[String]) -> Vec<&str> {
    let mut out = Vec::new();
    let mut skip = false;
    for a in args {
        if skip {
            skip = false;
        } else if ["-R", "--repo", "--hostname"].contains(&a.as_str()) {
            skip = true;
        } else if !a.starts_with('-') {
            out.push(a.as_str());
        }
    }
    out
}

/** The values a flag was given: `-b x`, `--body x`, `--body=x`, `-bx`. */
fn values<'a>(args: &'a [String], short: &str, long: &str) -> Vec<&'a str> {
    let mut out = Vec::new();
    for (i, a) in args.iter().enumerate() {
        if a == short || a == long {
            out.extend(args.get(i + 1).map(String::as_str));
        } else if let Some(v) = a.strip_prefix(long).and_then(|rest| rest.strip_prefix('=')) {
            out.push(v);
        } else if !a.starts_with("--") {
            out.extend(a.strip_prefix(short).filter(|v| !v.is_empty()));
        }
    }
    out
}

/** What the merge gate reads as a person's approval (impl/approval.py, DONE). */
fn is_done(body: &str) -> bool {
    let text = body.trim();
    text.strip_suffix(['.', '!']).unwrap_or(text).eq_ignore_ascii_case("done")
}

fn gh(args: &[String], words: &[&str]) -> Option<&'static str> {
    match (words.first().copied()?, words.get(1).copied().unwrap_or("")) {
        ("pr", "merge") => Some("merge a pull request"),
        ("pr", "review") if args.iter().any(|a| a == "--approve" || a == "-a") => Some("approve a pull request"),
        ("release", "create" | "upload" | "edit") => Some("publish a release"),
        ("pr" | "issue", "comment") if values(args, "-b", "--body").iter().any(|b| is_done(b)) => {
            Some("write the `done` that approves")
        }
        ("api", _) => api(args),
        _ => None,
    }
}

fn api(args: &[String]) -> Option<&'static str> {
    let mut fields = values(args, "-f", "--raw-field");
    fields.extend(values(args, "-F", "--field"));
    let writes = match values(args, "-X", "--method").first() {
        Some(method) => !method.eq_ignore_ascii_case("GET"),
        None => !fields.is_empty() || args.iter().any(|a| a.starts_with("--input")),
    };
    let has = |needle: &str| args.iter().any(|a| a.contains(needle));
    if has("mergePullRequest") || has("enablePullRequestAutoMerge") {
        return Some("merge a pull request");
    }
    if has("APPROVE") {
        return Some("approve a pull request");
    }
    if !writes {
        return None;
    }
    let ends = |tail: &str| args.iter().any(|a| a.trim_end_matches('/').ends_with(tail));
    if (has("/pulls/") && ends("/merge")) || ends("/merges") {
        Some("merge a pull request")
    } else if has("/releases") {
        Some("publish a release")
    } else if fields.iter().any(|f| f.strip_prefix("body=").is_some_and(is_done)) {
        Some("write the `done` that approves")
    } else {
        None
    }
}
