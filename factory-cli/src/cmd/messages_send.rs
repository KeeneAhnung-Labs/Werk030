// `factory messages send`: the one way an agent sends, so none hand-writes JSON and curl.
// The text comes on stdin. The token reaches curl on stdin too, never on a command line; the text does
// sit on curl's command line, which is acceptable because messages must not carry secrets.
use super::messages::{auth, curl, expired, Auth, HELP};
use serde_json::{json, Map, Value};
use std::io::{IsTerminal, Read};
use std::time::{SystemTime, UNIX_EPOCH};

fn fresh_id() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("cli-{nanos:x}-{:x}", std::process::id())
}

// The request body without its text. The console owns the value rules; this only catches a wrong call.
fn body(args: &[String]) -> Result<Map<String, Value>, String> {
    let (mut body, mut links) = (Map::new(), Vec::new());
    for pair in args.chunks(2) {
        let [flag, v] = pair else { return Err(format!("{} needs a value", pair[0])) };
        let (key, value) = match flag.as_str() {
            "--kind" if ["ask", "answer", "blocked"].contains(&v.as_str()) => ("kind", json!(v)),
            "--kind" => return Err("--kind takes ask, answer or blocked".into()),
            "--to" => ("to", json!({"principalId": v})),
            "--to-role" => ("to", json!({"role": v})),
            "--task" => ("taskId", json!(v)),
            "--thread" => ("threadId", json!(v)),
            "--id" => ("clientMessageId", json!(v)),
            "--link" => { links.push(v.clone()); continue; }
            other => return Err(format!("unknown argument {other}")),
        };
        if body.insert(key.into(), value).is_some() { return Err(format!("{flag}: `{key}` is already set")); }
    }
    if !body.contains_key("kind") { return Err("--kind is required".into()); }
    if !body.contains_key("to") { return Err("--to or --to-role is required".into()); }
    if !body.contains_key("taskId") && !body.contains_key("threadId") { return Err("--task or --thread is required".into()); }
    if !links.is_empty() { body.insert("links".into(), json!(links)); }
    body.entry("clientMessageId").or_insert_with(|| json!(fresh_id()));
    Ok(body)
}

fn post(url: &str, token: &str, body: &str, id: &str) -> i32 {
    let send = || curl(token, "30", &["-H", "Content-Type: application/json", "--data-binary", body, url]);
    let answered = |r: &(u16, String)| r.0 != 0 && r.0 != 503;
    // A lost or 503 answer may or may not have been recorded: the same id makes one retry safe.
    match send().filter(answered).or_else(send).filter(answered) {
        Some((200, out)) => { println!("{out}"); 0 }
        Some((401, _)) => { let _ = expired(); 1 }
        Some((code, out)) => {
            let why: Value = serde_json::from_str(&out).unwrap_or(Value::Null);
            eprintln!("factory messages send: console answered {code} {}", why["message"].as_str().unwrap_or(""));
            1
        }
        None => { eprintln!("factory messages send: no answer from the console; to try again use --id {id}"); 1 }
    }
}

pub fn run(args: &[String]) -> i32 {
    let mut body = match body(args) { Ok(b) => b, Err(e) => { eprintln!("factory messages send: {e}\n{HELP}"); return 64; } };
    let (url, token) = match auth() {
        Auth::Ready { base, token } => (base, token),
        Auth::Expired => { let _ = expired(); return 1; }
        Auth::Missing => { eprintln!("factory messages send: no agent token; ask your person to run `factory login`"); return 1; }
    };
    if std::io::stdin().is_terminal() { eprintln!("Type the message, then press Ctrl-D:"); }
    let mut text = String::new();
    if std::io::stdin().read_to_string(&mut text).is_err() || text.trim().is_empty() {
        eprintln!("factory messages send: put the message text on stdin");
        return 64;
    }
    body.insert("text".into(), json!(text.trim_end()));
    let id = body["clientMessageId"].as_str().unwrap_or("").to_string();
    post(&url, &token, &Value::Object(body).to_string(), &id)
}
