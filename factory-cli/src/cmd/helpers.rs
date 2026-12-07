use std::env;
use std::path::PathBuf;

/// Finds a helper script. An installed repo keeps the helpers beside the binary (`.agents/bin/`);
/// the factory repo keeps them in `scripts/` above the build. Beside comes first, because an adopted
/// repo has a `scripts/` folder of its own.
pub fn find(name: &str) -> Option<PathBuf> {
    let exe = env::current_exe().ok();
    let beside = exe.as_deref().and_then(|e| e.parent()).map(|d| d.join(name));
    let above = exe.iter().flat_map(|e| e.ancestors().skip(1).take(5)).map(|a| a.join("scripts").join(name));
    beside.into_iter().chain(above).chain([PathBuf::from("scripts").join(name)]).find(|p| p.exists())
}

/// `owner/name` from a config's `repo.remote`.
pub fn repo_slug(remote: &str) -> String {
    let slug = remote.trim_end_matches(".git");
    ["https://github.com/", "http://github.com/", "git@github.com:"]
        .iter().find_map(|prefix| slug.strip_prefix(prefix)).unwrap_or(slug).to_string()
}
