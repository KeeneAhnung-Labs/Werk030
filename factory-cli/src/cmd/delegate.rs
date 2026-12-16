// Delegation helpers for scripts not yet fully ported to Rust.
// Uses exec() to replace this process, preserving all fd inheritance (critical for lock fds).
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
#[cfg(unix)] use std::os::unix::process::CommandExt;

fn tmp_path(suffix: &str) -> PathBuf {
    env::temp_dir().join(format!("factory-delegate-{}-{}", std::process::id(), suffix))
}

fn exec_python_script(script: &str, args: &[String], extra: &[(&str, &str)]) -> i32 {
    let path = tmp_path("script.py");
    let _ = fs::write(&path, script);
    for (name, content) in extra {
        let p = path.parent().unwrap().join(name);
        let _ = fs::write(&p, content);
    }
    let mut cmd = Command::new("python3");
    cmd.arg(&path).args(args);
    #[cfg(unix)] {
        let err = cmd.exec(); // replaces this process, all fds inherited
        eprintln!("delegate: exec failed: {}", err); 1
    }
    #[cfg(not(unix))] {
        cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
    }
}

fn exec_bash_script(script: &str, args: &[String]) -> i32 {
    let path = tmp_path("script.sh");
    let _ = fs::write(&path, script);
    let mut cmd = Command::new("bash");
    cmd.arg(&path).args(args);
    #[cfg(unix)] {
        let err = cmd.exec();
        eprintln!("delegate: exec failed: {}", err); 1
    }
    #[cfg(not(unix))] {
        cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
    }
}

// Embedded original content for each untested script. Files under scripts/ are the one source; the ones under
// impl/ hold what their script shim hands over to (tests/test_lane_script_copies.py keeps the pairs equal).
static LANE: &str = include_str!("impl/lane.sh");
static STOP: &str = include_str!("impl/stop.sh");
static USAGE: &str = include_str!("impl/usage.sh");
static SKILLS_READY: &str = include_str!("../../../scripts/factory-skills-ready.py");
static SKILLS_READY_CODEX: &str = include_str!("../../../scripts/factory-skills-ready-codex.py");
static APPROVAL: &str = include_str!("impl/approval.py");
static STATUS: &str = include_str!("impl/status.py");
static STATUS_RENDER: &str = include_str!("../../../scripts/factory-status-render.py");
static CALIBRATION: &str = include_str!("impl/calibration.py");
static COLLECT_STATE: &str = include_str!("impl/collect_state.py");
static PROJECT_VERIFIER: &str = include_str!("impl/project_verifier.py");
static GITHUB_READ: &str = include_str!("../../../scripts/factory-github-read.py");
static VERIFICATION_READY: &str = include_str!("impl/verification_ready.py");

pub fn lane(args: Vec<String>) -> i32 { exec_bash_script(LANE, &args) }
pub fn stop(args: Vec<String>) -> i32 { exec_bash_script(STOP, &args) }
pub fn usage(args: Vec<String>) -> i32 { exec_bash_script(USAGE, &args) }
pub fn skills_ready(args: Vec<String>) -> i32 {
    exec_python_script(SKILLS_READY, &args, &[
        ("factory-skills-ready-codex.py", SKILLS_READY_CODEX), ("factory-github-read.py", GITHUB_READ),
    ])
}
pub fn approval(args: Vec<String>) -> i32 {
    exec_python_script(APPROVAL, &args, &[("factory-github-read.py", GITHUB_READ)])
}
pub fn status(args: Vec<String>) -> i32 {
    exec_python_script(STATUS, &args, &[("factory-status-render.py", STATUS_RENDER)])
}
pub fn calibration(args: Vec<String>) -> i32 { exec_python_script(CALIBRATION, &args, &[]) }
pub fn collect_state(args: Vec<String>) -> i32 {
    exec_python_script(COLLECT_STATE, &args, &[("factory-github-read.py", GITHUB_READ)])
}
pub fn project_verifier(args: Vec<String>) -> i32 { exec_python_script(PROJECT_VERIFIER, &args, &[]) }
pub fn verification_ready(args: Vec<String>) -> i32 { exec_python_script(VERIFICATION_READY, &args, &[]) }

// Find a file in the repo root (ancestors of the factory binary).
fn find_repo_file(rel: &str) -> Option<PathBuf> {
    let exe = env::current_exe().ok()?;
    for anc in exe.ancestors().skip(1).take(6) {
        let p = anc.join(rel);
        if p.exists() { return Some(p); }
    }
    // Fallback: relative to CWD
    let p = PathBuf::from(rel);
    if p.exists() { return Some(p); }
    None
}

// Box 0.6: factory onboard / factory install / factory get
// These delegate to the original Python/bash files in the repo.
// The originals are NOT shimmed (they're distributable and need to work without factory).
pub fn onboard(args: Vec<String>) -> i32 {
    if let Some(script) = find_repo_file("scripts/factory-setup.py") {
        let mut cmd = Command::new("python3");
        cmd.arg(&script).args(&args);
        #[cfg(unix)] { let err = cmd.exec(); eprintln!("onboard: exec failed: {}", err); }
        #[cfg(not(unix))] { return cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1); }
    }
    eprintln!("onboard: scripts/factory-setup.py not found"); 1
}

pub fn install(args: Vec<String>) -> i32 {
    if let Some(script) = find_repo_file("install.sh") {
        let mut cmd = Command::new("bash");
        cmd.arg(&script).args(&args);
        #[cfg(unix)] { let err = cmd.exec(); eprintln!("install: exec failed: {}", err); }
        #[cfg(not(unix))] { return cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1); }
    }
    eprintln!("install: install.sh not found"); 1
}

pub fn get(args: Vec<String>) -> i32 {
    if let Some(script) = find_repo_file("get.sh") {
        let mut cmd = Command::new("bash");
        cmd.arg(&script).args(&args);
        #[cfg(unix)] { let err = cmd.exec(); eprintln!("get: exec failed: {}", err); }
        #[cfg(not(unix))] { return cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1); }
    }
    eprintln!("get: get.sh not found"); 1
}
