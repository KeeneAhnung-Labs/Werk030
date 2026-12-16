//! The merge gate's proof: the PR merged into the base as it is right now, every verify command green.
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use super::github_read;
use super::merge_gate::{say, LockGuard};

/// Why there is no proof.
pub enum Stop {
    /// Return this gate exit code.
    Exit(i32),
    /// This command also fails on the base alone, so the PR is not to blame.
    BaseBroken(String),
}

pub struct Scratch { repo: String, pub path: PathBuf }

impl Scratch {
    pub fn create(repo: &str, sha: &str, name: &str) -> Option<Self> {
        let path = env::temp_dir().join(format!("factory-merge-{}-{}", name, std::process::id()));
        let _ = fs::create_dir_all(&path);
        let scratch = Scratch { repo: repo.to_string(), path };
        git(repo, &["worktree", "add", "--detach", &scratch.path.to_string_lossy(), sha, "--quiet"]).then_some(scratch)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        git(&self.repo, &["worktree", "remove", "--force", &self.path.to_string_lossy()]);
        let _ = fs::remove_dir_all(&self.path);
    }
}

pub(super) struct Proof<'a> {
    pub pr: &'a str, pub repo_path: &'a str, pub head_sha: &'a str,
    pub base: &'a str, pub verify: &'a [String], pub lock: &'a LockGuard,
}

impl Proof<'_> {
    /// The base commit on GitHub now. An old local copy would prove the wrong thing, so a failed fetch halts.
    pub fn fetch_base(&self) -> Result<String, i32> {
        let refspec = format!("+refs/heads/{0}:refs/remotes/origin/{0}", self.base);
        let delay: f64 = env::var("FACTORY_GITHUB_RETRY_DELAY").ok().and_then(|s| s.parse().ok()).unwrap_or(1.0);
        for attempt in 1..=3 {
            if git(self.repo_path, &["fetch", "origin", &refspec, "--quiet"]) {
                let sha = git_out(self.repo_path, &["rev-parse", &format!("refs/remotes/origin/{}", self.base)]);
                if !sha.is_empty() { return Ok(sha); }
            }
            if attempt < 3 { std::thread::sleep(Duration::from_secs_f64(delay.max(0.0) * f64::from(attempt))); }
        }
        // `--resume` replays this read, so a restart first proves that GitHub answers again.
        let operation = serde_json::json!({"args": ["api", "rate_limit"], "kind": "quota", "meta": null});
        Err(github_read::halt(&format!("Could not fetch {}; nothing was merged on an old copy", self.base), 3, Some(&operation)))
    }

    /// Merges `base_sha` into the reviewed head inside `scratch` and runs every verify command there.
    pub fn prove(&self, scratch: &Path, base_sha: &str) -> Result<(), Stop> {
        let dir = scratch.to_string_lossy();
        // Second round: drop the earlier merge. Ignored files (installed packages) stay.
        if !git(&dir, &["reset", "--hard", self.head_sha, "--quiet"]) || !git(&dir, &["clean", "-fdq"]) {
            say(self.pr, "could not reset the scratch worktree"); return Err(Stop::Exit(5));
        }
        if !git(&dir, &["merge", base_sha, "--no-edit", "--quiet"]) {
            let conflicts = git_out(&dir, &["diff", "--name-only", "--diff-filter=U"]).replace('\n', " ");
            say(self.pr, &format!("the base does not merge in cleanly — conflicts: {}", conflicts));
            say(self.pr, "this is a rebase pass for the Builder lane, not a Blocked card");
            return Err(Stop::Exit(5));
        }
        let Some(failed) = self.first_failure(self.verify, scratch) else {
            say(self.pr, &format!("verified green against {}@{} ({} command(s))", self.base, base_sha, self.verify.len()));
            return Ok(());
        };
        say(self.pr, &format!("checking {} without this PR", self.base));
        if let Some(alone) = Scratch::create(self.repo_path, base_sha, "base") {
            if let Some(i) = self.first_failure(&self.verify[..=failed], &alone.path) {
                return Err(Stop::BaseBroken(self.verify[i].clone()));
            }
        }
        say(self.pr, &format!("the branch is stale against {} — send it back to Build for a rebase pass", self.base));
        Err(Stop::Exit(2))
    }

    /// Index of the first command that fails twice in a row. One failure alone is flaky, not proof.
    fn first_failure(&self, commands: &[String], dir: &Path) -> Option<usize> {
        let log = dir.join(".verify.log");
        for (i, cmd) in commands.iter().enumerate() {
            say(self.pr, &format!("verify: {}", cmd));
            self.lock.touch();
            if run_verify(cmd, dir, &log) { continue; }
            let first = tail(&log);
            say(self.pr, "failed once; running it again");
            self.lock.touch();
            if run_verify(cmd, dir, &log) {
                say(self.pr, &format!("FLAKY, passed the second time: {}\n{}", cmd, first));
                continue;
            }
            say(self.pr, &format!("FAILED twice: {}\n{}", cmd, tail(&log)));
            return Some(i);
        }
        None
    }
}

fn git(dir: &str, args: &[&str]) -> bool {
    Command::new("git").args(["-C", dir]).args(args).status().map(|s| s.success()).unwrap_or(false)
}

fn git_out(dir: &str, args: &[&str]) -> String {
    Command::new("git").args(["-C", dir]).args(args).output().ok().filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
}

// Output goes straight to the file: an unread pipe fills up, and the command never finishes.
fn run_verify(cmd: &str, dir: &Path, log: &Path) -> bool {
    let log = fs::File::create(log).ok().and_then(|f| Some((f.try_clone().ok()?, f)));
    let (out, err) = match log {
        Some((out, err)) => (Stdio::from(out), Stdio::from(err)),
        None => (Stdio::null(), Stdio::null()),
    };
    Command::new("sh").args(["-c", cmd]).current_dir(dir).stdout(out).stderr(err)
        .status().map(|s| s.success()).unwrap_or(false)
}

fn tail(log: &Path) -> String {
    let text = fs::read(log).unwrap_or_default();
    let text = String::from_utf8_lossy(&text);
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(30)..].join("\n")
}
