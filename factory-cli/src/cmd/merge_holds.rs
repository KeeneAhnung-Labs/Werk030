//! Changes a person always merges, whatever `merge_policy` says: they decide what runs, what gets
//! installed, or how strict the checks are, so the checks themselves can't vouch for them.
use regex::Regex;
use serde_json::{json, Value};

use super::merge_policy::matches_globs;

pub const LOCKFILES: &[&str] = &[
    "**/package-lock.json", "**/yarn.lock", "**/pnpm-lock.yaml", "**/bun.lockb", "**/bun.lock",
    "**/npm-shrinkwrap.json", "**/Cargo.lock", "**/poetry.lock", "**/uv.lock", "**/Pipfile.lock",
    "**/Gemfile.lock", "**/composer.lock", "**/go.sum", "**/Podfile.lock", "**/pubspec.lock",
];

const INFRA: &[&str] = &[
    ".github/workflows/**", ".github/actions/**", ".gitlab-ci.yml", ".circleci/**",
    "**/Jenkinsfile", "azure-pipelines.yml", "bitbucket-pipelines.yml",
    "**/Dockerfile*", "**/docker-compose*.yml", "**/docker-compose*.yaml", "**/compose*.yml", "**/compose*.yaml",
    "**/*.tf", "**/k8s/**", "**/helm/**", "**/wrangler.toml", "**/wrangler.json*", "**/vercel.json",
    "**/netlify.toml", "**/fly.toml",
];

const GUARDS: &[&str] = &[
    "**/.claude/**", "**/.agents/**", "**/.codex/**", "**/.opencode/**", "**/CODEOWNERS",
];

const TESTS: &[&str] = &[
    "**/*.test.*", "**/*.spec.*", "**/test_*.py", "**/test-*.sh", "**/*_test.*",
    "**/tests/**", "**/test/**", "**/__tests__/**", "**/e2e/**",
];

const SKIP_MARKER: &str = r"(?x)
    \b(?:it|test|describe|context|suite)(?:\.\w+)*\.(?:skip|skipIf|only|todo|fixme|fails)\b
  | \b(?:xit|xtest|xdescribe|fit|fdescribe)\(
  | pytest\.(?:mark\.)?(?:skip|skipif|xfail)\b
  | @(?:unittest\.)?(?:skip|skipIf|skipUnless|expectedFailure|Disabled|Ignore)\b
  | \#\[ignore\b
  | \bt\.Skip(?:f|Now)?\(";
const ASSERTION: &str = r"\b(?:assert\w*|expect\w*|should)\b|\|\|\s*fail\b";

/// One changed file, as the diff shows it.
#[derive(Default)]
struct FileDiff<'a> { path: &'a str, old_path: &'a str, deleted: bool, added: Vec<&'a str>, removed: Vec<&'a str> }

fn parse(diff: &str) -> Vec<FileDiff<'_>> {
    let mut files: Vec<FileDiff> = Vec::new();
    let mut in_hunk = false;
    for line in diff.lines() {
        if line.starts_with("diff --git ") { files.push(FileDiff::default()); in_hunk = false; continue; }
        let Some(file) = files.last_mut() else { continue };
        if line.starts_with("@@") { in_hunk = true; }
        else if in_hunk {
            if let Some(text) = line.strip_prefix('+') { file.added.push(text); }
            else if let Some(text) = line.strip_prefix('-') { file.removed.push(text); }
        }
        else if line.starts_with("deleted file mode") { file.deleted = true; }
        else if let Some(p) = line.strip_prefix("rename from ").or_else(|| line.strip_prefix("--- a/")) { file.old_path = p; }
        else if let Some(p) = line.strip_prefix("rename to ").or_else(|| line.strip_prefix("+++ b/")) { file.path = p; }
    }
    files
}

/// Why this file's change makes the tests weaker, if it does.
/// shortcut: reads lines, not syntax, so a changed expected value passes; the Reviewer lane reads those.
fn weakened(file: &FileDiff, skip: &Regex, assertion: &Regex) -> Option<String> {
    let path = if file.path.is_empty() { file.old_path } else { file.path };
    let is_test = matches_globs(file.old_path, TESTS).is_some() || matches_globs(path, TESTS).is_some();
    // Rust keeps unit tests beside the code they test.
    if !is_test && !path.ends_with(".rs") { return None; }
    if is_test && file.deleted { return Some(format!("test file {} deleted", path)); }
    let count = |lines: &[&str], re: &Regex| lines.iter().filter(|l| re.is_match(l)).count();
    if count(&file.added, skip) > count(&file.removed, skip) { return Some(format!("test skipped or narrowed in {}", path)); }
    let (gone, new) = (count(&file.removed, assertion), count(&file.added, assertion));
    (gone > new).then(|| format!("{} fewer assertion line(s) in {}", gone - new, path))
}

pub fn holds(paths: &[String], diff: &str) -> Vec<Value> {
    let files = parse(diff);
    // A renamed file counts under its old name too: moving a workflow away switches it off.
    let all: Vec<&str> = paths.iter().map(String::as_str).chain(files.iter().map(|f| f.old_path)).collect();
    let mut found: Vec<Value> = [("infra", INFRA), ("dependencies", LOCKFILES), ("guards", GUARDS)].iter()
        .filter_map(|(category, globs)| all.iter()
            .find_map(|p| matches_globs(p, globs).map(|g| json!({"category": category, "why": format!("path {} (matches {})", p, g)}))))
        .collect();
    let (skip, assertion) = (Regex::new(SKIP_MARKER).unwrap(), Regex::new(ASSERTION).unwrap());
    if let Some(why) = files.iter().find_map(|f| weakened(f, &skip, &assertion)) {
        found.push(json!({"category": "tests", "why": why}));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn categories(paths: &[&str], diff: &str) -> Vec<String> {
        let paths: Vec<String> = paths.iter().map(|p| p.to_string()).collect();
        holds(&paths, diff).iter().map(|h| h["category"].as_str().unwrap().to_string()).collect()
    }

    fn change(path: &str, body: &str) -> String {
        format!("diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n@@ -1 +1 @@\n{body}\n")
    }

    #[test]
    fn risky_paths_are_held() {
        for (path, want) in [
            (".github/workflows/ci.yml", "infra"), ("deploy/Dockerfile", "infra"), ("docker-compose.prod.yml", "infra"),
            ("bun.lock", "dependencies"), ("console/bun.lock", "dependencies"),
            (".claude/factory-board/configs/app.json", "guards"), (".agents/bin/factory", "guards"),
        ] { assert_eq!(categories(&[path], ""), [want], "{path}"); }
        assert!(categories(&["src/workflows/run.ts", "docs/ci.md", "package.json"], "").is_empty());
    }

    #[test]
    fn a_workflow_renamed_away_is_held() {
        let diff = "diff --git a/.github/workflows/ci.yml b/old/ci.yml\nsimilarity index 100%\nrename from .github/workflows/ci.yml\nrename to old/ci.yml\n";
        assert_eq!(categories(&["old/ci.yml"], diff), ["infra"]);
    }

    #[test]
    fn weaker_tests_are_held() {
        for (path, body) in [
            ("src/a.test.ts", "-it('a', () => {\n+it.skip('a', () => {"),
            ("src/a.test.ts", "+test.describe.only('a', () => {"),
            ("src/a.test.ts", "-  expect(total).toBe(3)\n+  total()"),
            ("tests/test_a.py", "+@pytest.mark.skipif(True, reason='later')"),
            ("tests/test-gate.sh", "-[ \"$RC\" -eq 7 ] || fail \"must hold\""),
            ("src/lib.rs", "+    #[ignore]"),
        ] { assert_eq!(categories(&[path], &change(path, body)), ["tests"], "{path}: {body}"); }
        let deleted = "diff --git a/tests/a.py b/tests/a.py\ndeleted file mode 100644\n--- a/tests/a.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n";
        assert_eq!(categories(&["tests/a.py"], deleted), ["tests"]);
    }

    #[test]
    fn ordinary_test_work_is_not_held() {
        for (path, body) in [
            ("src/a.test.ts", "+it('b', () => {\n+  expect(b()).toBe(1)"),
            ("src/a.test.ts", "-  expect(a()).toBe(1)\n+  expect(a()).toBe(2)"),
            ("src/a.test.ts", "-it.skip('a', () => {\n+it('a', () => {"),
            ("src/expect.ts", "-expect(x)\n+it.skip"),
            ("docs/tests.md", "-assert this"),
        ] { assert!(categories(&[path], &change(path, body)).is_empty(), "{path}: {body}"); }
    }
}
