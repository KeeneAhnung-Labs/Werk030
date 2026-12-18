pub mod cleanup_wt;
pub mod cleanup_wt_git;
pub mod guard_delete_outside;
pub mod guard_key_literals;
pub mod guard_outward;
pub mod guard_protected_push;
pub mod guard_secrets;
pub mod guard_worktree_path;
pub mod shell;

use serde_json::{json, Value};
use std::io::Read;

pub struct HookInput {
    pub event: String,
    pub tool: String,
    pub tool_input: Value,
    pub cwd: String,
}

pub fn read_payload() -> Option<HookInput> {
    let mut buf = String::new();
    std::io::stdin().read_to_string(&mut buf).ok()?;
    let v: Value = serde_json::from_str(if buf.is_empty() { "{}" } else { &buf }).ok()?;
    Some(HookInput {
        event: v["hook_event_name"].as_str().unwrap_or("").to_string(),
        tool: v["tool_name"].as_str().unwrap_or("").to_string(),
        tool_input: v["tool_input"].clone(),
        cwd: v["cwd"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_default().to_string_lossy().to_string()),
    })
}

pub fn deny(reason: &str) {
    let out = json!({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    });
    println!("{}", out);
}

pub fn context_output(event: &str, msg: &str) {
    let out = json!({
        "hookSpecificOutput": {
            "hookEventName": event,
            "additionalContext": msg,
        }
    });
    println!("{}", out);
}
