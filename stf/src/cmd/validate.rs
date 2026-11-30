use anyhow::{bail, Result};
use regex::Regex;
use serde_json::Value;

pub fn no_errors(value: &Value) -> Result<()> {
    let pages = if value.is_array() {
        value.as_array().unwrap().as_slice()
    } else {
        std::slice::from_ref(value)
    };
    for p in pages {
        if let Some(errs) = p.get("errors") {
            if !errs.is_null() && errs != &Value::Array(vec![]) {
                bail!("GraphQL returned errors with incomplete data");
            }
        }
    }
    Ok(())
}

fn require(condition: bool, why: &str) -> Result<()> {
    if condition { Ok(()) } else { bail!("{}", why) }
}

fn is_sha40(s: &str) -> bool {
    s.len() == 40 && s.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn validate(text: &str, kind: &str, meta: Option<&Value>) -> Result<Value> {
    if kind == "scalar" {
        require(!text.trim().is_empty(), "required value missing")?;
        return Ok(Value::String(text.to_string()));
    }
    if kind == "issue-number" {
        let t = text.trim();
        require(t.is_empty() || Regex::new(r"^[1-9][0-9]*$").unwrap().is_match(t), "invalid issue lookup result")?;
        return Ok(Value::String(text.to_string()));
    }
    if kind == "head" {
        require(Regex::new(r"^\S+ [0-9a-f]{40}\s*$").unwrap().is_match(text), "missing PR branch or full head")?;
        return Ok(Value::String(text.to_string()));
    }
    if kind == "state" {
        let t = text.trim();
        require(t == "OPEN" || t == "CLOSED", "missing issue state")?;
        return Ok(Value::String(text.to_string()));
    }
    if kind == "diff" {
        let meta = meta.ok_or_else(|| anyhow::anyhow!("diff metadata missing"))?;
        require(meta.is_object(), "diff metadata missing")?;
        let files = meta.get("files").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
        if files.is_empty() {
            let add = meta.get("additions").and_then(Value::as_i64).unwrap_or(0);
            let del = meta.get("deletions").and_then(Value::as_i64).unwrap_or(0);
            require(text.trim().is_empty() && add == 0 && del == 0, "diff and file list disagree")?;
            return Ok(Value::String(text.to_string()));
        }
        let lines: Vec<&str> = text.split('\n').collect();
        require(lines.iter().filter(|l| l.starts_with("diff --git ")).count() == files.len(), "diff file list incomplete")?;
        let (mut added, mut removed) = (0i64, 0i64);
        let (mut old_left, mut new_left) = (0i64, 0i64);
        let hunk_re = Regex::new(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@").unwrap();
        for line in &lines {
            if let Some(caps) = hunk_re.captures(line) {
                require(old_left == 0 && new_left == 0, "diff hunk truncated")?;
                old_left = caps.get(2).map_or(1, |m| m.as_str().parse().unwrap_or(1));
                new_left = caps.get(4).map_or(1, |m| m.as_str().parse().unwrap_or(1));
            } else if old_left > 0 || new_left > 0 {
                if line.starts_with("\\ No newline") { continue; }
                require(!line.is_empty() && matches!(line.chars().next(), Some(' ') | Some('+') | Some('-')), "diff hunk data missing")?;
                let c = line.chars().next().unwrap();
                if c != '+' { old_left -= 1; }
                if c != '-' { new_left -= 1; }
                if c == '+' { added += 1; }
                if c == '-' { removed += 1; }
                require(old_left >= 0 && new_left >= 0, "diff hunk length disagrees")?;
            } else if !line.is_empty() {
                let ok = ["diff --git ", "index ", "--- ", "+++ ", "new file mode ", "deleted file mode ",
                    "old mode ", "new mode ", "similarity index ", "dissimilarity index ", "rename from ",
                    "rename to ", "copy from ", "copy to ", "Binary files ", "\\ No newline"]
                    .iter().any(|pfx| line.starts_with(pfx));
                require(ok, "unexpected content outside diff hunks")?;
            }
        }
        require(old_left == 0 && new_left == 0, "diff hunk truncated")?;
        require(added == meta.get("additions").and_then(Value::as_i64).unwrap_or(0)
            && removed == meta.get("deletions").and_then(Value::as_i64).unwrap_or(0),
            "diff line counts incomplete")?;
        return Ok(Value::String(text.to_string()));
    }

    // JSON kinds
    let value: Value = serde_json::from_str(text).map_err(|e| anyhow::anyhow!("JSON parse error: {}", e))?;
    no_errors(&value)?;

    match kind {
        "metadata" => {
            require(value.is_object(), "PR metadata is not an object")?;
            require(value.get("files").map(Value::is_array).unwrap_or(false)
                && value.get("labels").map(Value::is_array).unwrap_or(false)
                && value.get("body").map(Value::is_string).unwrap_or(false), "PR policy fields missing")?;
            for k in &["additions", "deletions", "changedFiles"] {
                require(value.get(k).and_then(Value::as_i64).map(|n| n >= 0).unwrap_or(false), "PR counts missing")?;
            }
            let files = value["files"].as_array().unwrap();
            require(value["changedFiles"].as_i64().unwrap() == files.len() as i64, "PR file list truncated")?;
            for f in files {
                require(f.is_object() && f.get("path").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false), "PR paths missing")?;
            }
            for l in value["labels"].as_array().unwrap() {
                require(l.is_object() && l.get("name").map(Value::is_string).unwrap_or(false), "PR labels missing")?;
            }
        }
        "items" => {
            require(value.is_object() && value.get("items").map(Value::is_array).unwrap_or(false), "board items missing")?;
            let items = value["items"].as_array().unwrap();
            require(value.get("totalCount").and_then(Value::as_i64).map(|n| n == items.len() as i64).unwrap_or(false), "board item list incomplete")?;
            for item in items {
                require(item.is_object() && item.get("id").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false)
                    && item.get("content").map(Value::is_object).unwrap_or(false), "board item data missing")?;
                let ct = item["content"].get("type").and_then(Value::as_str).unwrap_or("");
                require(matches!(ct, "Issue" | "PullRequest" | "DraftIssue")
                    && item["content"].get("title").map(Value::is_string).unwrap_or(false), "board content identity missing")?;
                if ct != "DraftIssue" {
                    require(item["content"].get("number").and_then(Value::as_i64).map(|n| n > 0).unwrap_or(false), "board issue number missing")?;
                }
            }
        }
        "quota" => {
            let res = value.get("resources").ok_or_else(|| anyhow::anyhow!("quota data missing"))?;
            for bucket in &["graphql", "core"] {
                let b = res.get(bucket).ok_or_else(|| anyhow::anyhow!("quota data missing"))?;
                for k in &["remaining", "reset"] {
                    require(b.get(k).and_then(Value::as_i64).map(|n| n >= 0).unwrap_or(false), "quota data missing")?;
                }
            }
        }
        "merge-state" => {
            let state = value.get("state").and_then(Value::as_str).unwrap_or("");
            require(matches!(state, "OPEN" | "CLOSED" | "MERGED"), "merge outcome unreadable")?;
            require(is_sha40(value.get("headRefOid").and_then(Value::as_str).unwrap_or("")), "merge outcome unreadable")?;
            if state == "MERGED" {
                require(is_sha40(value.pointer("/mergeCommit/oid").and_then(Value::as_str).unwrap_or("")), "merged commit missing")?;
            }
        }
        "body" => {
            require(value.get("body").map(Value::is_string).unwrap_or(false)
                && is_sha40(value.get("headRefOid").and_then(Value::as_str).unwrap_or("")), "PR body/head missing")?;
        }
        "approval" => {
            require(value.is_array() && !value.as_array().unwrap().is_empty(), "approval pages missing")?;
            let pages = value.as_array().unwrap();
            let mut heads = std::collections::HashSet::new();
            for (i, page) in pages.iter().enumerate() {
                let pr = page.pointer("/data/repository/pullRequest").ok_or_else(|| anyhow::anyhow!("PR identity missing"))?;
                let oid = pr.get("headRefOid").and_then(Value::as_str).unwrap_or("");
                require(is_sha40(oid), "PR identity missing")?;
                require(matches!(pr.get("state").and_then(Value::as_str).unwrap_or(""), "OPEN" | "CLOSED" | "MERGED"), "PR identity missing")?;
                heads.insert(oid.to_string());
                let links = pr.get("closingIssuesReferences").ok_or_else(|| anyhow::anyhow!("linked issues missing"))?;
                require(links.pointer("/pageInfo/hasNextPage").and_then(Value::as_bool).map(|h| h == (i < pages.len() - 1)).unwrap_or(false), "approval pagination incomplete")?;
                require(links.get("nodes").map(Value::is_array).unwrap_or(false), "linked issues missing")?;
            }
            require(heads.len() == 1, "PR changed during approval read")?;
        }
        "comments" => {
            require(value.is_array() && !value.as_array().unwrap().is_empty(), "comment pages missing")?;
            require(value.as_array().unwrap().iter().all(Value::is_array), "comment pages missing")?;
            for page in value.as_array().unwrap() {
                for c in page.as_array().unwrap() {
                    require(c.is_object() && c.get("id").and_then(Value::as_i64).is_some()
                        && c.get("body").map(Value::is_string).unwrap_or(false)
                        && c.get("user").map(Value::is_object).unwrap_or(false)
                        && c.get("created_at").is_some() && c.get("updated_at").is_some(), "comment fields missing")?;
                }
            }
        }
        "prs-open" | "prs-merged" | "issues-closed" | "issue" => {
            let singleton = value.clone();
            let entries: Vec<&Value> = if kind == "issue" { vec![&singleton] }
                else { value.as_array().map(|a| a.iter().collect()).unwrap_or_default() };
            require(!entries.is_empty(), "required issue/PR list missing")?;
            for entry in &entries {
                require(entry.is_object()
                    && entry.get("number").and_then(Value::as_i64).map(|n| n > 0).unwrap_or(false)
                    && entry.get("title").map(Value::is_string).unwrap_or(false)
                    && entry.get("body").map(Value::is_string).unwrap_or(false), "issue/PR identity or body missing")?;
                if kind.starts_with("prs-") {
                    require(entry.get("url").map(Value::is_string).unwrap_or(false), "PR URL missing")?;
                }
                if kind == "prs-open" {
                    require(entry.get("headRefName").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false)
                        && entry.get("files").map(Value::is_array).unwrap_or(false), "open PR branch/files missing")?;
                }
                if kind == "issues-closed" {
                    let sr = entry.get("stateReason");
                    require(entry.as_object().map(|o| o.contains_key("stateReason")).unwrap_or(false)
                        && matches!(sr.and_then(Value::as_str), None | Some("COMPLETED") | Some("NOT_PLANNED") | Some("REOPENED")), "closed issue reason missing")?;
                }
            }
        }
        "dedupe" => {
            require(value.is_array() && value.as_array().unwrap().len() < 200, "dedupe list missing or capped; fetch complete issue history before creating")?;
            for i in value.as_array().unwrap() {
                require(i.is_object() && i.get("number").and_then(Value::as_i64).map(|n| n > 0).unwrap_or(false)
                    && i.get("body").map(Value::is_string).unwrap_or(false), "dedupe issue fields missing")?;
            }
        }
        "object" => require(value.is_object() && !value.as_object().unwrap().is_empty(), "required object missing")?,
        "array" => require(value.is_array(), "required list missing")?,
        "projects" => require(value.get("projects").map(Value::is_array).unwrap_or(false), "project list missing")?,
        "project" => require(value.is_object() && value.get("id").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false), "project ID missing")?,
        "fields" => {
            let fields = value.get("fields").and_then(Value::as_array).ok_or_else(|| anyhow::anyhow!("Status field missing"))?;
            let status = fields.iter().find(|f| f.get("name").and_then(Value::as_str) == Some("Status")).ok_or_else(|| anyhow::anyhow!("Status field missing"))?;
            require(status.get("id").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false)
                && status.get("options").map(Value::is_array).unwrap_or(false), "Status field missing")?;
        }
        "status-field" => {
            let owner = value.pointer("/data/user").or_else(|| value.pointer("/data/organization")).ok_or_else(|| anyhow::anyhow!("Status field missing"))?;
            let field = owner.pointer("/projectV2/field").ok_or_else(|| anyhow::anyhow!("Status field missing"))?;
            require(field.get("id").and_then(Value::as_str).map(|s| !s.is_empty()).unwrap_or(false)
                && field.get("options").map(Value::is_array).unwrap_or(false), "Status field missing")?;
        }
        "permission" => {
            require(matches!(value.get("permission").and_then(Value::as_str).unwrap_or(""),
                "none" | "read" | "triage" | "write" | "maintain" | "admin"), "collaborator permission missing")?;
        }
        _ => {} // "json" and unrecognised kinds: errors already checked above
    }
    Ok(value)
}
