// `factory update <repo>`: bring an installed repo up to the factory's current version.
// The refresh itself is install.sh, so updating and installing can never drift apart
// (rejected: a second copy of the install logic here, which linked absolute paths and
// never refreshed files that already existed).
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::legacy;

const USAGE: &str = "usage: factory update <target-repo-path> [--factory-dir <path>] [--dry-run] [--no-pull]";

pub fn run(args: Vec<String>) -> i32 {
    let dry = args.iter().any(|a| a == "--dry-run");
    let no_pull = args.iter().any(|a| a == "--no-pull");
    let dir_flag = args.iter().position(|a| a == "--factory-dir").and_then(|i| args.get(i + 1));
    let target_str = match args.iter().find(|a| !a.starts_with("--") && Some(*a) != dir_flag) {
        Some(t) => t.as_str(),
        None => { eprintln!("{}", USAGE); return 64; }
    };
    let target = Path::new(target_str);
    if !target.is_dir() {
        eprintln!("error: target '{}' is not a directory", target_str);
        return 64;
    }
    let root = match resolve_factory_root(dir_flag.map(String::as_str)) {
        Some(p) => p,
        None => {
            eprintln!("error: cannot find the factory repo. Set FACTORY_DIR or pass --factory-dir <path>");
            return 64;
        }
    };
    if !target.join(".agents").is_dir() {
        eprintln!("error: {} has no factory install yet. Run: bash {}/install.sh {}",
            target_str, root.display(), target_str);
        return 64;
    }

    println!("⏺ Factory update for {}{}", target_str, if dry { " (dry run)" } else { "" });
    if !dry && !no_pull { pull(&root); }
    if !dry && !build(&root) { return 1; }
    migrate(target, dry);
    let code = install(&root, target, dry);
    warn_missing_rule17(target, &root);
    code
}

/// Step 0: move pre-Werk030 names (state folders, dead links, hook commands) first.
fn migrate(target: &Path, dry: bool) {
    let migrated = legacy::migrate(target, dry);
    if migrated.is_empty() { return; }
    println!("Migrating old names:");
    for line in &migrated { println!("  {}", line); }
    println!("  Delete {} once the repo works as before.", legacy::ARCHIVE);
}

/// Fast-forward the factory checkout; a failed pull continues with what is on disk.
fn pull(root: &Path) {
    match Command::new("git").arg("-C").arg(root).args(["pull", "--ff-only", "-q"]).status() {
        Ok(s) if s.success() => println!("✓ factory checkout is current"),
        _ => eprintln!("⚠ could not pull the factory repo; updating from the checkout on disk"),
    }
}

/// install.sh copies the last build, so build first: new scripts with an old binary break the repo.
/// A failed build stops the update before the repo is touched.
fn build(root: &Path) -> bool {
    let manifest = root.join("factory-cli/Cargo.toml");
    if !manifest.is_file() { return true; }
    println!("⏺ building the factory binary");
    // output(), not status(): compiler warnings would bury the update's own lines.
    let built = Command::new("cargo")
        .args(["build", "--release", "--locked", "--manifest-path"]).arg(&manifest)
        .arg("--target-dir").arg(root.join("factory-cli/target"))
        .output();
    match built {
        Ok(o) if o.status.success() => true,
        Ok(o) => {
            eprintln!("{}error: could not build factory; the repo was not changed", String::from_utf8_lossy(&o.stderr));
            false
        }
        Err(_) => { eprintln!("⚠ cargo not found; installing the factory binary as last built"); true }
    }
}

/// A factory install (`.agents/bin`, which install.sh always writes) without `.agents/hooks` was
/// installed with --no-hooks. A `.agents` that only holds skills (`npx skills add`) is a first install.
fn declined_hooks(target: &Path) -> bool {
    let agents = target.join(".agents");
    agents.join("bin").is_dir() && !agents.join("hooks").is_dir()
}

/// Run install.sh against the target. A repo installed without guard hooks stays without them.
fn install(root: &Path, target: &Path, dry: bool) -> i32 {
    let mut cmd = Command::new("bash");
    cmd.arg(root.join("install.sh")).env("FACTORY_QUIET_NEXT", "1");
    if dry { cmd.arg("--dry-run"); }
    if declined_hooks(target) { cmd.arg("--no-hooks"); }
    cmd.arg(target);
    match cmd.status() {
        Ok(s) => s.code().unwrap_or(1),
        Err(e) => { eprintln!("error: cannot run install.sh: {}", e); 1 }
    }
}

fn warn_missing_rule17(target: &Path, root: &Path) {
    let missing = fs::read_to_string(target.join("AGENTS.md"))
        .map(|c| !c.contains("### 17 · AI-first artifacts"))
        .unwrap_or(false);
    if missing {
        println!("⚠ AGENTS.md has no rule 17 (AI-first artifacts); see {}/AGENTS.md § 17", root.display());
    }
}

fn resolve_factory_root(override_dir: Option<&str>) -> Option<PathBuf> {
    let is_root = |p: &Path| p.join("install.sh").is_file() && p.join("skills").is_dir();
    if let Some(d) = override_dir {
        let p = PathBuf::from(d);
        return if is_root(&p) { Some(p) } else { None };
    }
    if let Ok(d) = std::env::var("FACTORY_DIR") {
        let p = PathBuf::from(d);
        if is_root(&p) { return Some(p); }
    }
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().skip(1).find(|a| is_root(a) && a.join("factory-cli").is_dir()).map(Path::to_path_buf)
}
