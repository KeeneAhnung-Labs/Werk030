use regex::Regex;
use std::fs;

use super::{context_output, deny, read_payload};

fn key_re() -> Regex {
    let q = r#"["']"#;
    Regex::new(
        &[
            r"sk-ant-[A-Za-z0-9_-]{20,}",
            r"sk-proj-[A-Za-z0-9_-]{20,}",
            r"sk-[A-Za-z0-9]{24,}",
            r"AKIA[0-9A-Z]{16}",
            r"ASIA[0-9A-Z]{16}",
            r"gh[pousr]_[A-Za-z0-9]{30,}",
            r"github_pat_[A-Za-z0-9_]{30,}",
            r"xox[baprs]-[A-Za-z0-9-]{12,}",
            r"AIza[A-Za-z0-9_-]{35}",
            r"sbp_[a-f0-9]{40}",
            r"r8_[A-Za-z0-9]{35,}",
            r"hf_[A-Za-z0-9]{30,}",
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
            &format!(
                r"(?i)(?:api[_-]?key|secret|token|password|passwd|bearer)[A-Za-z_]*{q}?\s*[:=]\s*{q}[A-Za-z0-9_/+=.-]{{24,}}{q}"
            ),
        ]
        .join("|"),
    )
    .unwrap()
}

fn safe_re() -> Regex {
    Regex::new(
        r"process\.env|import\.meta\.env|Deno\.env|os\.environ|getenv|ENV\[|System\.getenv|secrets\.|vars\.|\$\{?[A-Z][A-Z0-9_]*\}?|%[A-Z][A-Z0-9_]*%"
    ).unwrap()
}

fn fake_re() -> Regex {
    Regex::new(
        r"(?i)your[-_]|my[-_]key|xxxx|<[A-Za-z_]|\.\.\.|placeholder|example|sample|template|changeme|change[-_]me|dummy|fake|redacted|REPLACE|TODO|\*\*\*\*"
    ).unwrap()
}

const TEMPLATE_FILES: &[&str] = &[".env.example", ".env.sample", ".env.template"];

fn visible_text(payload: &super::HookInput) -> String {
    let ti = &payload.tool_input;
    if payload.event == "PreToolUse" {
        match payload.tool.as_str() {
            "Write" => ti["content"].as_str().unwrap_or("").to_string(),
            "Edit" | "MultiEdit" => {
                let mut parts = vec![ti["new_string"].as_str().unwrap_or("").to_string()];
                if let Some(edits) = ti["edits"].as_array() {
                    for e in edits {
                        parts.push(e["new_string"].as_str().unwrap_or("").to_string());
                    }
                }
                parts.join("\n")
            }
            "NotebookEdit" => ti["new_source"].as_str().unwrap_or("").to_string(),
            "Bash" => ti["command"].as_str().unwrap_or("").to_string(),
            _ => String::new(),
        }
    } else if payload.event == "PostToolUse" {
        let path = ti["file_path"].as_str().unwrap_or("");
        if path.is_empty() || TEMPLATE_FILES.iter().any(|t| path.ends_with(t)) {
            return String::new();
        }
        fs::read_to_string(path).unwrap_or_default()
    } else {
        String::new()
    }
}

fn hit_lines(text: &str) -> Vec<usize> {
    let key = key_re();
    let safe = safe_re();
    let fake = fake_re();
    let mut hits = Vec::new();
    for (n, line) in text.lines().enumerate() {
        if key.is_match(line) && !safe.is_match(line) && !fake.is_match(line) {
            hits.push(n + 1);
            if hits.len() == 5 {
                break;
            }
        }
    }
    hits
}

pub fn run() {
    let result: Result<(), Box<dyn std::error::Error>> = (|| {
        let payload = match read_payload() {
            Some(p) => p,
            None => return Ok(()),
        };
        let hits = hit_lines(&visible_text(&payload));
        if hits.is_empty() {
            return Ok(());
        }
        let lines_str = hits
            .iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",");
        let reason = format!(
            "Possible live credential in this change, at line(s) {}. Do not print or repeat the value. \
             Move it to the local dotenv file, read it from the environment at the call site, and add only \
             the key NAME to the checked-in example env file. If this is a placeholder or test fixture, make \
             it obviously fake (prefix it with YOUR_ or example_) and retry. Checked by guard-key-literals.",
            lines_str
        );
        if payload.event == "PreToolUse" {
            deny(&reason);
        } else {
            context_output(&payload.event, &reason);
        }
        Ok(())
    })();
    let _ = result;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_key_patterns() {
        let re = key_re();
        // Anthropic key (assembled to avoid tripping the guard itself)
        let ant = format!("sk-ant-{}", "a".repeat(30));
        assert!(re.is_match(&ant));
        // AWS key
        let aws = format!("AKIA{}", "A".repeat(16));
        assert!(re.is_match(&aws));
        // GitHub token
        let gh = format!("ghp_{}", "a".repeat(30));
        assert!(re.is_match(&gh));
    }

    #[test]
    fn test_safe_patterns() {
        let re = safe_re();
        assert!(re.is_match("process.env.API_KEY"));
        assert!(re.is_match("os.environ['KEY']"));
        assert!(re.is_match("$ANTHROPIC_API_KEY"));
    }

    #[test]
    fn test_fake_patterns() {
        let re = fake_re();
        assert!(re.is_match("YOUR_KEY_placeholder_value_1234567"));
        assert!(re.is_match("changeme"));
        assert!(re.is_match("example_key"));
    }

    #[test]
    fn test_hit_lines_env_read_allowed() {
        assert!(hit_lines("const k = process.env.ANTHROPIC_API_KEY;").is_empty());
    }

    #[test]
    fn test_hit_lines_placeholder_allowed() {
        assert!(hit_lines("api_key = \"YOUR_KEY_placeholder_value_1234567\"").is_empty());
    }

    #[test]
    fn test_hit_lines_real_key_denied() {
        let ant = format!("const k = \"sk-ant-{}\";", "a".repeat(30));
        let hits = hit_lines(&ant);
        assert_eq!(hits, vec![1]);
    }

    #[test]
    fn test_max_5_hits() {
        let ant = format!("sk-ant-{}", "a".repeat(30));
        let text = (0..10)
            .map(|_| ant.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(hit_lines(&text).len(), 5);
    }
}
