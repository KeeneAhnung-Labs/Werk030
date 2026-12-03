// Post a lane status line to the team's Slack channel, threaded per GitHub issue.
// Outbound only: nothing reads Slack back (docs/01-BRD.md §6 excludes inbound chat).
// The thread is found through Slack message metadata, so every machine and worktree
// lands in the same thread without local state. Shells out to curl (no HTTP dependency, FADR-07).
//
//   factory notify [--issue N] [--repo owner/name] [--agent NAME] [--run ID] [--dry-run] <text…>
//
// Opt-in per board (FBR-63): nothing posts unless the active board config has
// `notifications.slack: true`; a token on the machine alone never turns posting on.
// Env: FACTORY_SLACK_TOKEN (bot token; unset = skip, exit 0), FACTORY_AGENT / FACTORY_RUN_ID
// (defaults for --agent / --run, set by the lane launchers), FACTORY_SLACK_CHANNEL
// (default #software-factory; use the channel ID, e.g. C0123…, so the issue thread can be found),
// FACTORY_SLACK_ENV_CMD (a command printing KEY=value lines, e.g. `infisical export … --format=dotenv`;
// run only when the token or channel is unset, and only those two keys are read from it).
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const DEFAULT_CHANNEL: &str = "#software-factory";
const EVENT_TYPE: &str = "werk030_issue";
const USAGE: &str = "usage: factory notify [--issue N] [--repo owner/name] [--agent NAME] [--run ID] [--dry-run] <text…>";

#[derive(Default, Debug, PartialEq)]
pub struct Args { issue: Option<u64>, repo: Option<String>, agent: Option<String>, run: Option<String>, dry: bool, text: String }

pub fn parse(args: &[String]) -> Result<Args, String> {
    let mut a = Args::default();
    let mut words = Vec::new();
    let mut i = 0;
    while i < args.len() {
        let val = || args.get(i + 1).cloned().ok_or_else(|| format!("{} needs a value", args[i]));
        match args[i].as_str() {
            "--issue" => { a.issue = Some(val()?.trim_start_matches('#').parse().map_err(|_| "--issue must be a number".to_string())?); i += 2; }
            "--repo" => { a.repo = Some(val()?); i += 2; }
            "--agent" => { a.agent = Some(val()?); i += 2; }
            "--run" => { a.run = Some(val()?); i += 2; }
            "--dry-run" => { a.dry = true; i += 1; }
            w => { words.push(w.to_string()); i += 1; }
        }
    }
    a.text = words.join(" ");
    if a.text.trim().is_empty() { return Err("no message text".into()); }
    Ok(a)
}

// Slack mrkdwn control characters; escaping also defuses <!channel> pings in agent text
fn escape(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") }

pub fn message(a: &Args, repo: Option<&str>) -> String {
    let mut head = format!(":robot_face: *{}*", escape(a.agent.as_deref().unwrap_or("factory")));
    if let (Some(r), Some(n)) = (repo, a.issue) { head += &format!(" · <https://github.com/{r}/issues/{n}|{}#{n}>", escape(r)); }
    if let Some(run) = &a.run { head += &format!(" · run `{}`", escape(run)); }
    format!("{head}\n{}", escape(&a.text))
}

pub fn payload(channel: &str, text: &str, thread_ts: Option<&str>, repo: Option<&str>, issue: Option<u64>) -> Value {
    let mut p = json!({ "channel": channel, "text": text, "unfurl_links": false });
    if let Some(ts) = thread_ts { p["thread_ts"] = json!(ts); }
    if let (Some(r), Some(n)) = (repo, issue) {
        p["metadata"] = json!({ "event_type": EVENT_TYPE, "event_payload": { "repo": r, "issue": n } });
    }
    p
}

// Newest top-level message tagged with this repo + issue; its thread is the issue thread
pub fn find_thread(history: &Value, repo: &str, issue: u64) -> Option<String> {
    history.get("messages")?.as_array()?.iter().find(|m| {
        let meta = &m["metadata"];
        meta["event_type"] == EVENT_TYPE && meta["event_payload"]["repo"] == repo && meta["event_payload"]["issue"] == issue
    }).and_then(|m| m["thread_ts"].as_str().or(m["ts"].as_str()).map(String::from))
}

// The token goes to curl on stdin (-H @-), never on the command line where ps shows it
fn slack(token: &str, extra: &[&str]) -> Option<Value> {
    let mut child = Command::new("curl").args(["-sS", "--max-time", "10", "-H", "@-"]).args(extra)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().ok()?;
    child.stdin.take()?.write_all(format!("Authorization: Bearer {token}\n").as_bytes()).ok()?;
    serde_json::from_slice(&child.wait_with_output().ok()?.stdout).ok()
}

fn current_repo() -> Option<String> {
    let out = Command::new("gh").args(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).output().ok()?;
    Some(String::from_utf8(out.stdout).ok()?.trim().to_string()).filter(|s| !s.is_empty())
}

fn env_opt(name: &str) -> Option<String> { env::var(name).ok().filter(|v| !v.is_empty()) }

// One key from KEY=value lines (dotenv, as `infisical export --format=dotenv` prints), unquoted
pub fn dotenv_value(out: &str, key: &str) -> Option<String> {
    let (_, v) = out.lines().filter_map(|l| l.trim().trim_start_matches("export ").split_once('='))
        .find(|(k, _)| k.trim() == key)?;
    let v = v.trim();
    let v = [('\'', '\''), ('"', '"')].iter()
        .find_map(|(a, b)| v.strip_prefix(*a).and_then(|s| s.strip_suffix(*b))).unwrap_or(v);
    Some(v.to_string()).filter(|v| !v.is_empty())
}

// shortcut: no timeout on the command (std has none); add one if a secrets CLI is seen to hang.
fn env_cmd_output() -> Option<String> {
    let cmd = env_opt("FACTORY_SLACK_ENV_CMD")?;
    let out = Command::new("sh").args(["-c", &cmd]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    if out.status.success() { String::from_utf8(out.stdout).ok() } else { None }
}

// Token and channel: the env first, else FACTORY_SLACK_ENV_CMD, so a session not started through
// a secrets wrapper (a desktop app session, a worktree lane) still posts and no file holds the token.
fn slack_settings() -> (Option<String>, String) {
    let (mut token, mut channel) = (env_opt("FACTORY_SLACK_TOKEN"), env_opt("FACTORY_SLACK_CHANNEL"));
    if token.is_none() || channel.is_none() {
        if let Some(out) = env_cmd_output() {
            token = token.or_else(|| dotenv_value(&out, "FACTORY_SLACK_TOKEN"));
            channel = channel.or_else(|| dotenv_value(&out, "FACTORY_SLACK_CHANNEL"));
        }
    }
    (token, channel.unwrap_or(DEFAULT_CHANNEL.into()))
}

// The board config in this checkout: the `active` pointer's slug, else the only config
pub fn config_in(root: &Path) -> Option<Value> {
    let dir = root.join(".claude/factory-board");
    let slug = fs::read_to_string(dir.join("active")).ok()
        // older pointers hold the config path instead of the slug
        .map(|s| s.trim().rsplit('/').next().unwrap_or("").trim_end_matches(".json").to_string())
        .filter(|s| !s.is_empty());
    let path = match slug {
        Some(s) => dir.join("configs").join(format!("{s}.json")),
        None => {
            let mut all: Vec<PathBuf> = fs::read_dir(dir.join("configs")).ok()?.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
            if all.len() != 1 { return None; }
            all.pop()?
        }
    };
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn git_path(arg: &str) -> Option<PathBuf> {
    let out = Command::new("git").args(["rev-parse", "--path-format=absolute", arg]).output().ok().filter(|o| o.status.success())?;
    Some(PathBuf::from(String::from_utf8(out.stdout).ok()?.trim()))
}

// An explicit --config wins; else this checkout, then the main checkout (a worktree lane has
// the committed configs but not the gitignored `active` pointer)
fn active_config(explicit: Option<&str>) -> Option<Value> {
    if let Some(p) = explicit { return serde_json::from_str(&fs::read_to_string(p).ok()?).ok(); }
    let main = git_path("--git-common-dir").filter(|c| c.ends_with(".git")).and_then(|c| c.parent().map(Path::to_path_buf));
    [git_path("--show-toplevel"), main].into_iter().flatten().find_map(|r| config_in(&r))
}

pub fn slack_enabled(config: Option<&Value>) -> bool {
    config.and_then(|c| c.pointer("/notifications/slack")).and_then(Value::as_bool).unwrap_or(false)
}

pub fn run(args: Vec<String>) -> i32 {
    let mut a = match parse(&args) { Ok(a) => a, Err(e) => { eprintln!("factory notify: {e}\n{USAGE}"); return 64; } };
    // Lane launchers export who is acting and in which run (G8 attribution)
    a.agent = a.agent.or_else(|| env_opt("FACTORY_AGENT"));
    a.run = a.run.or_else(|| env_opt("FACTORY_RUN_ID"));
    if !a.dry && !slack_enabled(active_config(None).as_ref()) {
        eprintln!("factory notify: Slack is off for this board (notifications.slack is not true), skipping"); return 0;
    }
    let (token, channel) = slack_settings();
    send(a, token, channel)
}

// After a successful board move; silent and best-effort, so a move never fails on Slack
pub fn card_moved(config: Option<&str>, repo: &str, issue: &str, status: &str) {
    let Ok(n) = issue.trim_start_matches('#').parse() else { return };
    if !slack_enabled(active_config(config).as_ref()) { return }
    let (Some(token), channel) = slack_settings() else { return };
    send(Args { issue: Some(n), repo: Some(repo.to_string()).filter(|r| !r.is_empty()), agent: env_opt("FACTORY_AGENT"),
        run: env_opt("FACTORY_RUN_ID"), dry: false, text: format!("moved to {status}") }, Some(token), channel);
}

fn send(a: Args, token: Option<String>, channel: String) -> i32 {
    let repo = a.repo.clone().or_else(|| a.issue.and_then(|_| current_repo()));
    let text = message(&a, repo.as_deref());
    if a.dry { println!("{}", payload(&channel, &text, None, repo.as_deref(), a.issue)); return 0; }
    let Some(token) = token else {
        eprintln!("factory notify: no FACTORY_SLACK_TOKEN (env or FACTORY_SLACK_ENV_CMD), skipping"); return 0;
    };

    let thread = match (repo.as_deref(), a.issue) {
        (Some(r), Some(n)) => slack(&token, &["-G", "https://slack.com/api/conversations.history",
            "--data-urlencode", &format!("channel={channel}"), "--data-urlencode", "limit=200",
            "--data-urlencode", "include_all_metadata=true"]).and_then(|h| find_thread(&h, r, n)),
        _ => None,
    };
    let body = payload(&channel, &text, thread.as_deref(), repo.as_deref(), a.issue).to_string();
    let res = slack(&token, &["-H", "Content-Type: application/json; charset=utf-8", "--data-binary", &body,
        "https://slack.com/api/chat.postMessage"]);
    match res {
        Some(v) if v["ok"] == true => 0,
        Some(v) => { eprintln!("factory notify: slack error: {}", v["error"].as_str().unwrap_or("unknown")); 1 }
        None => { eprintln!("factory notify: could not reach Slack"); 1 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(v: &[&str]) -> Vec<String> { v.iter().map(|x| x.to_string()).collect() }

    #[test]
    fn parses_flags_and_joins_text() {
        let a = parse(&s(&["--issue", "#42", "--agent", "build-agent", "QA", "failed"])).unwrap();
        assert_eq!((a.issue, a.agent.as_deref(), a.text.as_str()), (Some(42), Some("build-agent"), "QA failed"));
        assert!(parse(&s(&["--issue", "x", "hi"])).is_err());
        assert!(parse(&s(&["--repo"])).is_err());
        assert!(parse(&s(&["--dry-run"])).is_err());
    }

    #[test]
    fn message_links_issue_and_escapes_pings() {
        let a = parse(&s(&["--issue", "7", "--run", "r1", "<!channel> blocked & stuck"])).unwrap();
        let m = message(&a, Some("acme/shop"));
        assert!(m.starts_with(":robot_face: *factory* · <https://github.com/acme/shop/issues/7|acme/shop#7> · run `r1`"));
        assert!(m.ends_with("&lt;!channel&gt; blocked &amp; stuck"));
    }

    #[test]
    fn payload_tags_issue_and_threads() {
        let p = payload("C1", "t", Some("1.2"), Some("acme/shop"), Some(7));
        assert_eq!(p["thread_ts"], "1.2");
        assert_eq!(p["metadata"]["event_payload"]["issue"], 7);
        assert!(payload("C1", "t", None, None, None).get("metadata").is_none());
    }

    #[test]
    fn finds_the_issue_thread() {
        let h = json!({ "messages": [
            { "ts": "3.0", "metadata": { "event_type": EVENT_TYPE, "event_payload": { "repo": "acme/shop", "issue": 8 } } },
            { "ts": "2.0", "thread_ts": "1.0", "metadata": { "event_type": EVENT_TYPE, "event_payload": { "repo": "acme/shop", "issue": 7 } } },
            { "ts": "0.5" }
        ]});
        assert_eq!(find_thread(&h, "acme/shop", 7).as_deref(), Some("1.0"));
        assert_eq!(find_thread(&h, "acme/shop", 9), None);
    }

    #[test]
    fn reads_one_key_from_dotenv_output() {
        let out = "OTHER='x'\nFACTORY_SLACK_TOKEN='xoxb-1=2'\nexport FACTORY_SLACK_CHANNEL=\"C0123\"\nEMPTY=''\n";
        assert_eq!(dotenv_value(out, "FACTORY_SLACK_TOKEN").as_deref(), Some("xoxb-1=2"));
        assert_eq!(dotenv_value(out, "FACTORY_SLACK_CHANNEL").as_deref(), Some("C0123"));
        assert_eq!(dotenv_value(out, "EMPTY"), None);
        assert_eq!(dotenv_value(out, "MISSING"), None);
        assert_eq!(dotenv_value("PLAIN=v", "PLAIN").as_deref(), Some("v"));
    }

    #[test]
    fn slack_is_off_unless_the_board_says_true() {
        assert!(!slack_enabled(None));
        assert!(!slack_enabled(Some(&json!({ "notifications": { "channel": "session" } }))));
        assert!(!slack_enabled(Some(&json!({ "notifications": { "slack": false } }))));
        assert!(!slack_enabled(Some(&json!({ "notifications": { "slack": "yes" } }))));
        assert!(slack_enabled(Some(&json!({ "notifications": { "slack": true } }))));
    }

    #[test]
    fn finds_the_active_or_sole_config() {
        let root = env::temp_dir().join(format!("factory-notify-test-{}", std::process::id()));
        let cfgs = root.join(".claude/factory-board/configs");
        fs::create_dir_all(&cfgs).unwrap();
        let on = json!({ "notifications": { "slack": true } });
        fs::write(cfgs.join("app.json"), on.to_string()).unwrap();
        assert_eq!(config_in(&root), Some(on.clone()));
        fs::write(cfgs.join("admin.json"), "{}").unwrap();
        assert_eq!(config_in(&root), None);
        fs::write(root.join(".claude/factory-board/active"), "admin\n").unwrap();
        assert_eq!(config_in(&root), Some(json!({})));
        fs::write(root.join(".claude/factory-board/active"), ".claude/factory-board/configs/app.json").unwrap();
        assert_eq!(config_in(&root), Some(on));
        fs::remove_dir_all(&root).unwrap();
    }
}
