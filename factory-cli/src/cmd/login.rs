// Store the agent token for `factory messages pull` (FBR-64 spike 003; stand-in for device flow).
//
//   factory login --console <url> --org <slug>      (token pasted on stdin)
//
// Writes ${XDG_CONFIG_HOME:-~/.config}/factory/agent-token.json, mode 0600, fields url, org, token, exp.
// Never inside a repo. Token format (console/shared/token.ts): header.payload.signature, all base64url; exp is in the payload.
use serde_json::{json, Value};
use std::env;
use std::fs::{self, OpenOptions};
use std::io::{IsTerminal, Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const USAGE: &str = "usage: factory login --console <url> --org <slug>   (paste the token on stdin)";

pub fn token_path() -> Option<PathBuf> {
    let base = match env::var("XDG_CONFIG_HOME").ok().filter(|v| !v.is_empty()) {
        Some(x) => PathBuf::from(x),
        None => PathBuf::from(env::var("HOME").ok().filter(|v| !v.is_empty())?).join(".config"),
    };
    Some(base.join("factory/agent-token.json"))
}

pub fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

fn b64url(s: &str) -> Option<Vec<u8>> {
    let (mut out, mut acc, mut bits) = (Vec::new(), 0u32, 0u32);
    for c in s.trim_end_matches('=').bytes() {
        let v = match c { b'A'..=b'Z' => c - b'A', b'a'..=b'z' => c - b'a' + 26, b'0'..=b'9' => c - b'0' + 52,
            b'-' => 62, b'_' => 63, _ => return None } as u32;
        acc = acc << 6 | v; bits += 6;
        if bits >= 8 { bits -= 8; out.push((acc >> bits) as u8); acc &= (1 << bits) - 1; }
    }
    Some(out)
}

// `exp` (seconds since epoch) from the token's payload; None unless the token is well formed.
// The charset check also keeps a pasted newline out of the Authorization header.
pub fn token_exp(token: &str) -> Option<u64> {
    let mut parts = token.split('.');
    let (header, payload, sig) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() { return None; }
    let clean = |p: &str| !p.is_empty() && p.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_');
    if !(clean(header) && clean(sig)) { return None; }
    serde_json::from_slice::<Value>(&b64url(payload)?).ok()?["exp"].as_u64()
}

struct Args { console: String, org: String }

fn parse(args: &[String]) -> Result<Args, String> {
    let (mut console, mut org) = (None, None);
    let mut i = 0;
    while i < args.len() {
        let v = args.get(i + 1).cloned().ok_or_else(|| format!("{} needs a value", args[i]))?;
        match args[i].as_str() { "--console" => console = Some(v), "--org" => org = Some(v), o => return Err(format!("unknown argument {o}")) }
        i += 2;
    }
    let console = console.ok_or("--console is required")?.trim_end_matches('/').to_string();
    let org = org.ok_or("--org is required")?;
    if !(console.starts_with("http://") || console.starts_with("https://")) { return Err("--console must be an http(s) URL".into()); }
    if org.is_empty() || !org.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || c == b'.') {
        return Err("--org must be a slug (letters, digits, - _ .)".into());
    }
    Ok(Args { console, org })
}

pub fn run(args: Vec<String>) -> i32 {
    let a = match parse(&args) { Ok(a) => a, Err(e) => { eprintln!("factory login: {e}\n{USAGE}"); return 64; } };
    if std::io::stdin().is_terminal() { eprintln!("Paste the token, then press Ctrl-D:"); }
    let mut raw = String::new();
    if std::io::stdin().read_to_string(&mut raw).is_err() { eprintln!("factory login: could not read stdin"); return 1; }
    let token = raw.trim();
    let Some(exp) = token_exp(token) else { eprintln!("factory login: not a valid agent token (expected header.payload.signature with an exp)"); return 1 };
    if exp <= now() { eprintln!("factory login: this token has already expired; mint a new one in the console"); return 1; }
    let Some(path) = token_path() else { eprintln!("factory login: no HOME or XDG_CONFIG_HOME"); return 1 };
    let body = json!({ "url": a.console, "org": a.org, "token": token, "exp": exp }).to_string();
    let res = (|| -> std::io::Result<()> {
        fs::create_dir_all(path.parent().unwrap())?;
        let mut f = OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&path)?;
        f.set_permissions(fs::Permissions::from_mode(0o600))?; // an older, looser file keeps its mode otherwise
        f.write_all(body.as_bytes())
    })();
    match res { Ok(()) => { eprintln!("factory login: saved {} (expires in {} min)", path.display(), (exp - now()) / 60); 0 }
        Err(e) => { eprintln!("factory login: {e}"); 1 } }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(v: &[&str]) -> Vec<String> { v.iter().map(|x| x.to_string()).collect() }

    #[test]
    fn reads_exp_from_the_payload() {
        // {"exp":1900000000} and {"a":1}
        let h = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
        assert_eq!(token_exp(&format!("{h}.eyJleHAiOjE5MDAwMDAwMDB9.c2ln")), Some(1_900_000_000));
        assert_eq!(token_exp(&format!("{h}.eyJhIjoxfQ.c2ln")), None);
        assert_eq!(token_exp(&format!("{h}.eyJleHAiOjE5MDAwMDAwMDB9.")), None);
        assert_eq!(token_exp("eyJleHAiOjE5MDAwMDAwMDB9.c2ln"), None); // two parts: not what the console issues
        assert_eq!(token_exp(&format!("{h}.eyJleHAiOjE5MDAwMDAwMDB9.c2ln.extra")), None);
        assert_eq!(token_exp("nodot"), None);
        assert_eq!(token_exp(&format!("{h}.eyJleHAiOjE5MDAwMDAwMDB9.c2ln\nX-Evil: 1")), None);
    }

    #[test]
    fn parses_login_args() {
        let a = parse(&s(&["--console", "http://localhost:3000/", "--org", "acme"])).unwrap();
        assert_eq!((a.console.as_str(), a.org.as_str()), ("http://localhost:3000", "acme"));
        assert!(parse(&s(&["--console", "ftp://x", "--org", "a"])).is_err());
        assert!(parse(&s(&["--console", "http://x", "--org", "a/b"])).is_err());
        assert!(parse(&s(&["--console", "http://x"])).is_err());
    }
}
