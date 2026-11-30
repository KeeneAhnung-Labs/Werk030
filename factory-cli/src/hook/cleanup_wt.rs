use super::cleanup_wt_git::*;
use serde_json::json;
use std::collections::HashSet;
use std::io::{IsTerminal, Read as _};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const ALLOWED_DIR: &str = ".claude/worktrees";
const FRESH_SECS: u64 = 24 * 3600;
const ALWAYS_PROTECTED: &[&str] = &["main", "master", "HEAD"];

pub struct Args {
    pub apply: bool,
    pub force: bool,
    pub auto_mode: bool,
    pub post_merge: bool,
    pub fetch: Option<bool>,
    pub local: bool,
    pub remote: bool,
    pub tsv: Option<String>,
    pub bases: Vec<String>,
}

struct WtFacts {
    current: bool,
    locked: bool,
    dirty: bool,
    fresh: bool,
    stray: bool,
}

fn worktree_facts(root: &str, top: &str, cwd: &str, wt: &Worktree) -> WtFacts {
    let path = real(&wt.path);
    let status = git_out(&wt.path, &["status", "--porcelain"]);
    let mut fresh = false;
    if let Some(gd) = git_out(&wt.path, &["rev-parse", "--path-format=absolute", "--git-dir"]) {
        let stamps: Vec<u64> = ["commondir", "gitdir"].iter()
            .filter_map(|f| {
                let p = Path::new(&gd).join(f);
                std::fs::metadata(&p).ok().and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs())
            }).collect();
        let head_ts: u64 = git_out(cwd, &["log", "-1", "--format=%ct", &wt.head])
            .and_then(|s| s.parse().ok()).unwrap_or(0);
        if let Some(&created) = stamps.iter().max() {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
            fresh = now - created < FRESH_SECS && head_ts <= created;
        }
    }
    let allowed_prefix = format!("{}/{}/", root, ALLOWED_DIR);
    WtFacts {
        current: path == real(top),
        locked: wt.locked,
        dirty: status.as_ref().map_or(true, |s| !s.is_empty()),
        fresh,
        stray: !path.starts_with(&allowed_prefix),
    }
}

#[derive(Clone)]
#[allow(dead_code)]
struct Row {
    bucket: &'static str,
    reason: String,
    remove_worktree: bool,
    wip: bool,
    delete_branch: bool,
    kind: String,
    name: String,
    sha: String,
    path: String,
    quiet: bool,
    branch: Option<String>,
    has_wt: bool,
    wt_locked: bool,
    open_pr: Option<u64>,
    today: bool,
    merged: Option<String>,
    dirty: bool,
    stray: bool,
}

fn classify_local(
    branch: &Option<String>, _sha: &str, wt: Option<&WtFacts>, open_pr: Option<u64>,
    merged: &Option<String>, today: bool, protected: &HashSet<String>, force: bool, auto: bool,
) -> (&'static str, String, bool, bool, bool) {
    if let Some(b) = branch {
        if protected.contains(b.as_str()) {
            return ("KEEP", format!("protected branch {b}"), false, false, false);
        }
    }
    if let Some(w) = wt {
        if w.current { return ("KEEP", "the worktree this command runs in".into(), false, false, false); }
        if w.locked && !force { return ("KEEP", "locked worktree (a live agent)".into(), false, false, false); }
    }
    if open_pr.is_some() && !force {
        return ("KEEP", format!("open PR #{}", open_pr.unwrap()), false, false, false);
    }
    if let Some(w) = wt {
        if w.fresh && !force { return ("KEEP", "worktree added <24h ago, no commits yet".into(), false, false, false); }
    }
    let dirty = wt.map_or(false, |w| w.dirty);
    if dirty && auto {
        return ("KEEP", "uncommitted changes (hook mode never wip-commits)".into(), false, false, false);
    }
    if let Some(m) = merged {
        if dirty {
            return ("REMOVE", format!("merged: {m}; dirty -> wip-commit, keep branch"), wt.is_some(), true, false);
        }
        return ("REMOVE", format!("merged: {m}"), wt.is_some(), false, branch.is_some());
    }
    if let Some(w) = wt {
        if w.stray || force {
            let why = if w.stray { "outside .claude/worktrees/" } else { "unmerged, --force" };
            let save = dirty || branch.is_none();
            return ("REMOVE", format!("{why} -- remove folder, keep branch{}", if dirty { " (wip-commit first)" } else { "" }),
                    true, save, false);
        }
    }
    if today { return ("KEEP", "unmerged, committed today".into(), false, false, false); }
    ("REVIEW", "unmerged -- review it".into(), false, false, false)
}

fn write_tsv(path: &str, log: &[(String, String, String, String, String, String, String)]) {
    if let Some(dir) = Path::new(path).parent() { let _ = std::fs::create_dir_all(dir); }
    let mut content = "when\tkind\tname\tsha\tpath\taction\treason\n".to_string();
    for (when, kind, name, sha, path, action, reason) in log {
        content.push_str(&format!("{when}\t{kind}\t{name}\t{sha}\t{path}\t{action}\t{reason}\n"));
    }
    let _ = std::fs::write(path, content);
}

fn hook_event() -> Option<String> {
    if std::io::stdin().is_terminal() { return None; }
    let mut buf = String::new();
    std::io::stdin().read_to_string(&mut buf).ok()?;
    let v: serde_json::Value = serde_json::from_str(&buf).ok()?;
    let ev = v["hook_event_name"].as_str()?;
    if ev == "SessionStart" || ev == "PostToolUse" { Some(ev.to_string()) } else { None }
}

fn make_row(
    bucket: &'static str, reason: String, rm_wt: bool, wip: bool, del_br: bool,
    kind: &str, name: String, sha: String, path: String, branch: Option<String>,
    wf: Option<&WtFacts>, open_pr: Option<u64>, today: bool, merged: Option<String>,
) -> Row {
    Row {
        bucket, reason: reason.clone(), remove_worktree: rm_wt, wip, delete_branch: del_br,
        kind: kind.into(), name, sha, path, quiet: reason.starts_with("protected"),
        branch, has_wt: wf.is_some(), wt_locked: wf.map_or(false, |f| f.locked),
        open_pr, today, merged, dirty: wf.map_or(false, |f| f.dirty), stray: wf.map_or(false, |f| f.stray),
    }
}

pub fn run(mut args: Args) {
    let is_hook = args.auto_mode || args.post_merge;
    let result: Result<(), Box<dyn std::error::Error>> = (|| {
        let quiet;
        let auto_gate;
        if args.auto_mode || args.post_merge {
            args.apply = true;
            args.force = false;
            args.remote = false;
            if args.fetch.is_none() { args.fetch = Some(false); }
            quiet = true;
            auto_gate = args.auto_mode;
        } else {
            if args.fetch.is_none() { args.fetch = Some(true); }
            quiet = false;
            auto_gate = false;
        }

        let top = git_out(".", &["rev-parse", "--show-toplevel"]).ok_or("not inside a git repository")?;
        let common = git_out(".", &["rev-parse", "--path-format=absolute", "--git-common-dir"])
            .unwrap_or_else(|| format!("{}/.git", top));
        let wts = list_worktrees(&top);
        let root = real(wts.first().map(|w| w.path.as_str()).unwrap_or(&top));

        if args.fetch == Some(true) {
            let (code, _, err) = super::cleanup_wt_git::git(&top, &["fetch", "--prune", "--quiet", "origin"]);
            if code != 0 && !quiet {
                eprintln!("note: fetch failed ({}) -- using refs as of the last fetch", err.lines().next().unwrap_or("?"));
            }
        }

        let names = base_names(&top, &args.bases);
        if auto_gate {
            let gate_path = format!("{common}/cleanup-wt/last-bases");
            let tips: String = base_refs(&top, &names).iter().map(|b| b.sha.as_str()).collect::<Vec<_>>().join(" ");
            if !Path::new(&gate_path).exists() {
                if let Some(dir) = Path::new(&gate_path).parent() { let _ = std::fs::create_dir_all(dir); }
                let _ = std::fs::write(&gate_path, format!("{tips}\n"));
                return Ok(());
            }
            let old = std::fs::read_to_string(&gate_path).unwrap_or_default().trim().to_string();
            if old == tips { return Ok(()); }
        }

        let bases = base_refs(&top, &names);
        if bases.is_empty() { return Err("no base branch found -- pass --base <name> or fetch origin first".into()); }
        let prs = pull_requests(&top);
        let mut protected: HashSet<String> = ALWAYS_PROTECTED.iter().map(|s| s.to_string()).collect();
        protected.extend(names.iter().cloned());
        if let Some(main) = wts.first().and_then(|w| w.branch.as_ref()) { protected.insert(main.clone()); }

        let mut rows: Vec<Row> = Vec::new();
        let when = now_iso();
        let auto_classify = args.auto_mode || args.post_merge;

        if args.local {
            let linked: Vec<&Worktree> = wts.iter().skip(1).filter(|w| !w.bare).collect();
            let prunable: Vec<&Worktree> = linked.iter().filter(|w| w.prunable || !Path::new(&w.path).exists()).copied().collect();
            let live: Vec<&Worktree> = linked.iter().filter(|w| !prunable.contains(w)).copied().collect();
            let by_branch: std::collections::HashMap<String, &Worktree> = live.iter()
                .filter_map(|w| w.branch.as_ref().map(|b| (b.clone(), *w))).collect();

            for (name, sha, ts) in refs_list(&top, "refs/heads") {
                let wt_ref = by_branch.get(&name).copied();
                let open_pr = prs.as_ref().and_then(|(o, _)| o.get(&name).copied());
                let skip = protected.contains(&name) || (open_pr.is_some() && !args.force);
                let merged = if skip { None } else {
                    let pr_oids = prs.as_ref().and_then(|(_, m)| m.get(&name).cloned()).unwrap_or_default();
                    merged_state(&top, &sha, &bases, &pr_oids)
                };
                let wf = wt_ref.map(|w| worktree_facts(&root, &top, &top, w));
                let (bucket, reason, rm_wt, wip, del_br) = classify_local(
                    &Some(name.clone()), &sha, wf.as_ref(), open_pr, &merged, is_today(ts), &protected, args.force, auto_classify,
                );
                let kind = if wt_ref.is_some() { "worktree+branch" } else { "branch" };
                rows.push(make_row(bucket, reason, rm_wt, wip, del_br, kind, name.clone(), sha,
                    wt_ref.map(|w| w.path.clone()).unwrap_or_default(), Some(name), wf.as_ref(), open_pr, is_today(ts), merged));
            }
            for w in &live {
                if w.branch.is_none() {
                    let ts: u64 = git_out(&top, &["log", "-1", "--format=%ct", &w.head]).and_then(|s| s.parse().ok()).unwrap_or(0);
                    let wf = worktree_facts(&root, &top, &top, w);
                    let (bucket, reason, rm_wt, wip, del_br) = classify_local(
                        &None, &w.head, Some(&wf), None, &None, is_today(ts), &protected, args.force, auto_classify,
                    );
                    rows.push(make_row(bucket, reason, rm_wt, wip, del_br, "worktree",
                        format!("(detached {})", &w.head[..8.min(w.head.len())]), w.head.clone(), w.path.clone(),
                        None, Some(&wf), None, is_today(ts), None));
                }
            }
            if args.apply && !prunable.is_empty() { super::cleanup_wt_git::git(&top, &["worktree", "prune"]); }
        }

        if args.remote {
            for (name, sha, ts) in refs_list(&top, "refs/remotes/origin") {
                if name == "origin" || name == "origin/HEAD" { continue; }
                let branch = name.strip_prefix("origin/").unwrap_or(&name).to_string();
                let open_pr = prs.as_ref().and_then(|(o, _)| o.get(&branch).copied());
                let skip = protected.contains(&branch) || open_pr.is_some() || prs.is_none();
                let merged = if skip { None } else {
                    let pr_oids = prs.as_ref().and_then(|(_, m)| m.get(&branch).cloned()).unwrap_or_default();
                    merged_state(&top, &sha, &bases, &pr_oids)
                };
                let (bucket, reason) = if protected.contains(&branch) {
                    ("KEEP", format!("protected branch {branch}"))
                } else if open_pr.is_some() {
                    ("KEEP", format!("open PR #{}", open_pr.unwrap()))
                } else if prs.is_none() {
                    ("KEEP", "gh unavailable -- cannot rule out an open PR".into())
                } else if let Some(m) = &merged {
                    ("REMOVE", format!("merged: {m}"))
                } else if is_today(ts) {
                    ("KEEP", "unmerged, committed today".into())
                } else {
                    ("REVIEW", "unmerged -- review it".into())
                };
                let del = bucket == "REMOVE";
                rows.push(make_row(bucket, reason, false, false, del, "remote", name, sha, String::new(),
                    Some(branch), None, open_pr, is_today(ts), merged));
            }
        }

        let stamp = stamp_str();
        let tsv_path = args.tsv.clone().unwrap_or_else(|| format!("{common}/cleanup-wt/{stamp}.tsv"));
        let log: Vec<_> = rows.iter().filter(|r| !r.quiet).map(|r| {
            let action = if r.bucket == "REMOVE" { if args.apply { "remove" } else { "would-remove" } } else { &r.bucket.to_lowercase() };
            (when.clone(), r.kind.clone(), r.name.clone(), r.sha.clone(), r.path.clone(), action.to_string(), r.reason.clone())
        }).collect();
        write_tsv(&tsv_path, &log);

        let mut done: Vec<String> = Vec::new();
        if args.apply {
            for row in rows.iter().filter(|r| r.bucket == "REMOVE" && r.kind != "remote") {
                if row.wip {
                    let wt_path = &row.path;
                    if row.branch.is_none() {
                        let bname = format!("cleanup-wt/wip-{}", Path::new(wt_path).file_name().unwrap_or_default().to_string_lossy());
                        if super::cleanup_wt_git::git(wt_path, &["switch", "-c", &bname]).0 != 0 { continue; }
                    }
                    if let Some(status) = git_out(wt_path, &["status", "--porcelain"]) {
                        if !status.is_empty() {
                            super::cleanup_wt_git::git(wt_path, &["add", "-A"]);
                            let msg = format!("🚧 [wip] cleanup-wt: snapshot {}", now_iso());
                            if super::cleanup_wt_git::git(wt_path, &["commit", "--no-verify", "-m", &msg]).0 != 0 {
                                done.push(format!("skipped {}: wip commit failed", wt_path));
                                continue;
                            }
                        }
                    }
                }
                if row.remove_worktree {
                    if row.wt_locked { super::cleanup_wt_git::git(&top, &["worktree", "unlock", &row.path]); }
                    let mut rm_args = vec!["worktree", "remove"];
                    if args.force { rm_args.push("--force"); }
                    rm_args.push(&row.path);
                    let (code, _, err) = super::cleanup_wt_git::git(&top, &rm_args);
                    if code != 0 {
                        done.push(format!("skipped {}: {}", row.path, err.lines().next().unwrap_or("remove failed")));
                        continue;
                    }
                    done.push(format!("removed worktree {}", row.path));
                    if let Some(parent) = Path::new(&row.path).parent() {
                        if !real(&parent.to_string_lossy()).starts_with(&root) { let _ = std::fs::remove_dir(parent); }
                    }
                }
                if row.delete_branch {
                    if let Some(b) = &row.branch {
                        let (code, _, err) = super::cleanup_wt_git::git(&top, &["branch", "-D", b]);
                        done.push(if code == 0 { format!("deleted branch {b}") } else { format!("kept branch {b}: {}", err.lines().next().unwrap_or("")) });
                    }
                }
            }
            let remote_branches: Vec<String> = rows.iter()
                .filter(|r| r.bucket == "REMOVE" && r.kind == "remote")
                .filter_map(|r| r.branch.clone()).collect();
            for chunk in remote_branches.chunks(20) {
                let mut cmd_args: Vec<&str> = vec!["push", "origin", "--delete"];
                cmd_args.extend(chunk.iter().map(|s| s.as_str()));
                let (code, _, err) = super::cleanup_wt_git::git(&top, &cmd_args);
                if code == 0 { done.push(format!("deleted remote {}", chunk.join(", "))); }
                else { done.push(format!("remote delete failed: {}", err.lines().last().unwrap_or(""))); }
            }
        }

        if quiet {
            if auto_gate {
                let gate_path = format!("{common}/cleanup-wt/last-bases");
                let tips: String = bases.iter().map(|b| b.sha.as_str()).collect::<Vec<_>>().join(" ");
                let _ = std::fs::write(&gate_path, format!("{tips}\n"));
            }
            let acted: Vec<&String> = done.iter().filter(|d| d.starts_with("removed") || d.starts_with("deleted") || d.starts_with("pruned")).collect();
            if !acted.is_empty() {
                let msg = format!("cleanup-wt: {} cleanup action(s): {}. Recovery TSV: {}",
                    acted.len(), acted.iter().map(|s| s.as_str()).collect::<Vec<_>>().join("; "), tsv_path);
                if let Some(ev) = hook_event() {
                    println!("{}", json!({"hookSpecificOutput": {"hookEventName": ev, "additionalContext": msg}}));
                } else { println!("{msg}"); }
            }
        } else {
            println!("bases: {}", names.join(", "));
            let shown: Vec<&Row> = rows.iter().filter(|r| !r.quiet).collect();
            if shown.is_empty() { println!("cleanup-wt: nothing besides the protected branches."); }
            else {
                for r in &shown {
                    let label = if r.bucket == "REMOVE" && !args.apply { "WOULD" } else { r.bucket };
                    let path_str = if r.path.is_empty() { String::new() } else { format!("  [{}]", r.path) };
                    println!("{:<8} {:<16} {:<30} {}{}", label, r.kind, r.name, r.reason, path_str);
                }
            }
            if prs.is_none() && args.remote { println!("note: gh unavailable -- open PRs unknown; remote branches are kept"); }
            if !done.is_empty() {
                println!("\napplied:");
                for d in &done { println!("  {d}"); }
            } else if !args.apply && rows.iter().any(|r| r.bucket == "REMOVE") {
                println!("\n(dry run -- re-run with --apply to act)");
            }
            println!("recovery TSV: {}  (restore: git branch <name> <sha>; git push origin <sha>:refs/heads/<name>)", tsv_path);
        }
        Ok(())
    })();
    match result {
        Ok(()) => {}
        Err(e) => { if !is_hook { eprintln!("cleanup-wt: {e}"); std::process::exit(1); } }
    }
}
