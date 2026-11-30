use regex::Regex;
use std::collections::HashMap;

/// Expand leading ~ to $HOME when followed by / or at end of string.
fn expand_tilde(word: &str, env: &HashMap<String, String>) -> String {
    if word == "~" {
        return env.get("HOME").cloned().unwrap_or_else(|| "~".to_string());
    }
    if let Some(rest) = word.strip_prefix("~/") {
        let home = env.get("HOME").map(|s| s.as_str()).unwrap_or("~");
        return format!("{}/{}", home, rest);
    }
    word.to_string()
}

/// Split a shell command into simple-command token lists.
/// Quotes are honoured; nothing runs. Shared by 3 guards.
pub fn segments(command: &str) -> Vec<Vec<String>> {
    let mut out: Vec<Vec<String>> = Vec::new();
    let mut tokens: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut has = false;
    let mut quote: Option<char> = None;
    let chars: Vec<char> = command.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        if let Some(q) = quote {
            if c == q {
                quote = None;
            } else if c == '\\' && q == '"' && i + 1 < chars.len() {
                i += 1;
                cur.push(chars[i]);
            } else {
                cur.push(c);
            }
        } else if c == '\'' || c == '"' {
            quote = Some(c);
            has = true;
        } else if c == '\\' && i + 1 < chars.len() {
            i += 1;
            cur.push(chars[i]);
            has = true;
        } else if c == ' ' || c == '\t' {
            if has {
                tokens.push(std::mem::take(&mut cur));
                has = false;
            }
        } else if ";|&()\n".contains(c) {
            if has {
                tokens.push(std::mem::take(&mut cur));
                has = false;
            }
            if !tokens.is_empty() {
                out.push(std::mem::take(&mut tokens));
            }
        } else {
            cur.push(c);
            has = true;
        }
        i += 1;
    }
    if has {
        tokens.push(cur);
    }
    if !tokens.is_empty() {
        out.push(tokens);
    }
    out
}

/// Like guard-delete-outside's segments: single-quoted $ → \0 marker.
pub fn segments_with_dollar_mark(command: &str) -> Vec<Vec<String>> {
    let mut out: Vec<Vec<String>> = Vec::new();
    let mut tokens: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut has = false;
    let mut quote: Option<char> = None;
    let chars: Vec<char> = command.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        if let Some(q) = quote {
            if c == q {
                quote = None;
            } else if c == '\\' && q == '"' && i + 1 < chars.len() {
                i += 1;
                cur.push(chars[i]);
            } else {
                if c == '$' && q == '\'' {
                    cur.push('\0');
                } else {
                    cur.push(c);
                }
            }
        } else if c == '\'' || c == '"' {
            quote = Some(c);
            has = true;
        } else if c == '\\' && i + 1 < chars.len() {
            i += 1;
            cur.push(chars[i]);
            has = true;
        } else if c == ' ' || c == '\t' {
            if has {
                tokens.push(std::mem::take(&mut cur));
                has = false;
            }
        } else if ";|&()\n".contains(c) {
            if has {
                tokens.push(std::mem::take(&mut cur));
                has = false;
            }
            if !tokens.is_empty() {
                out.push(std::mem::take(&mut tokens));
            }
        } else {
            cur.push(c);
            has = true;
        }
        i += 1;
    }
    if has {
        tokens.push(cur);
    }
    if !tokens.is_empty() {
        out.push(tokens);
    }
    out
}

/// Expand ~, $VAR, ${VAR}. None when a variable is unknown or a substitution is present.
pub fn expand(word: &str, env: &HashMap<String, String>) -> Option<String> {
    let s = expand_tilde(word, env);

    let re_var = Regex::new(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)").unwrap();
    let mut unknown = false;
    let result = re_var.replace_all(&s, |caps: &regex::Captures| {
        let name = caps.get(1).or_else(|| caps.get(2)).unwrap().as_str();
        match env.get(name) {
            Some(v) => v.clone(),
            None => {
                unknown = true;
                String::new()
            }
        }
    });

    if unknown || result.contains("$(") || result.contains('`') {
        return None;
    }
    Some(result.to_string())
}

/// Like expand but also treats variables in `local` set as unknowable,
/// and restores \0 → $ (from single-quoted dollar marks).
pub fn expand_with_locals(
    word: &str,
    env: &HashMap<String, String>,
    local: &std::collections::HashSet<String>,
) -> Option<String> {
    if word.contains("$(") || word.contains('`') {
        return None;
    }
    let s = expand_tilde(word, env);

    let re_var = Regex::new(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)").unwrap();
    let mut unknowable = false;
    let result = re_var.replace_all(&s, |caps: &regex::Captures| {
        let name = caps.get(1).or_else(|| caps.get(2)).unwrap().as_str();
        if local.contains(name) {
            unknowable = true;
            return String::new();
        }
        env.get(name).cloned().unwrap_or_default()
    });

    if unknowable {
        return None;
    }
    Some(result.replace('\0', "$"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_segments_basic() {
        let segs = segments("ls -la && echo hello");
        assert_eq!(segs, vec![vec!["ls", "-la"], vec!["echo", "hello"]]);
    }

    #[test]
    fn test_segments_quotes() {
        let segs = segments(r#"echo "hello world" && ls"#);
        assert_eq!(segs, vec![vec!["echo", "hello world"], vec!["ls"]]);
    }

    #[test]
    fn test_segments_semicolon() {
        let segs = segments("a; b; c");
        assert_eq!(
            segs,
            vec![vec!["a"], vec!["b"], vec!["c"]]
        );
    }

    #[test]
    fn test_segments_pipe() {
        let segs = segments("cat file | grep x");
        assert_eq!(segs, vec![vec!["cat", "file"], vec!["grep", "x"]]);
    }

    #[test]
    fn test_segments_newline() {
        let segs = segments("echo a\necho b");
        assert_eq!(segs, vec![vec!["echo", "a"], vec!["echo", "b"]]);
    }

    #[test]
    fn test_segments_quoted_text_not_command() {
        let segs = segments(r#"echo "rm -rf /""#);
        assert_eq!(segs, vec![vec!["echo", "rm -rf /"]]);
    }

    #[test]
    fn test_expand_basic() {
        let mut env = HashMap::new();
        env.insert("HOME".to_string(), "/Users/test".to_string());
        env.insert("FOO".to_string(), "bar".to_string());
        assert_eq!(expand("~/dir", &env), Some("/Users/test/dir".to_string()));
        assert_eq!(expand("$FOO/x", &env), Some("bar/x".to_string()));
        assert_eq!(expand("${FOO}", &env), Some("bar".to_string()));
    }

    #[test]
    fn test_expand_unknown() {
        let env = HashMap::new();
        assert!(expand("$UNKNOWN", &env).is_none());
    }

    #[test]
    fn test_expand_subst() {
        let env = HashMap::new();
        assert!(expand("$(cmd)", &env).is_none());
        assert!(expand("`cmd`", &env).is_none());
    }
}
