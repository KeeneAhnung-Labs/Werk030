use regex::Regex;
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const POINTER: &str = "@AGENTS.md";
const INSTRUCTION_FILES: &[&str] = &[
    "AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md",
    "GEMINI.md", ".cursorrules", ".github/copilot-instructions.md",
];

fn begin_re() -> Regex { Regex::new(r"(?m)^<!-- factory-board:begin\b.*-->$").unwrap() }
fn end_re() -> Regex { Regex::new(r"(?m)^<!-- factory-board:end -->$").unwrap() }

fn die(msg: &str) -> ! { eprintln!("agents-md: {}", msg); std::process::exit(2); }

fn atomic_write(path: &Path, text: &str) {
    if let Some(parent) = path.parent() { let _ = fs::create_dir_all(parent); }
    let tmp = path.with_extension(format!("{}tmp", path.extension().map(|e| format!("{}.",&e.to_string_lossy()).to_string()).unwrap_or_default()));
    let mut f = fs::File::create(&tmp).unwrap_or_else(|e| die(&e.to_string()));
    f.write_all(text.as_bytes()).unwrap_or_else(|e| die(&e.to_string()));
    f.flush().unwrap_or_else(|e| die(&e.to_string()));
    fs::rename(&tmp, path).unwrap_or_else(|e| die(&e.to_string()));
}

fn markers_in(lines: &[&str]) -> Vec<(usize, usize)> {
    let br = begin_re(); let er = end_re();
    let mut pairs = Vec::new(); let mut start: Option<usize> = None;
    for (i, l) in lines.iter().enumerate() {
        if br.is_match(l) { start = Some(i); }
        else if er.is_match(l) { if let Some(s) = start { pairs.push((s, i)); start = None; } }
    }
    pairs
}

fn is_pointer(text: &str) -> bool {
    text.lines().find(|l| !l.trim().is_empty()).map(|l| l.trim() == POINTER).unwrap_or(false)
}

fn default_template() -> Option<PathBuf> {
    let rel = "skills/factory-board/references/agents-md-block.md";
    if let Ok(exe) = env::current_exe() {
        for anc in exe.ancestors().skip(1).take(6) {
            let p = anc.join(rel);
            if p.exists() { return Some(p); }
        }
    }
    let p = PathBuf::from(rel);
    if p.exists() { return Some(p); }
    None
}

fn default_version() -> String {
    let rel = "skills/factory-board/VERSION";
    if let Ok(exe) = env::current_exe() {
        for anc in exe.ancestors().skip(1).take(6) {
            let p = anc.join(rel);
            if let Ok(s) = fs::read_to_string(&p) { return s.trim().to_string(); }
        }
    }
    if let Ok(s) = fs::read_to_string(rel) { return s.trim().to_string(); }
    "0.0.0".to_string()
}

fn render_block(template: &Path, version: &str) -> Vec<String> {
    let body = fs::read_to_string(template).unwrap_or_else(|_| die(&format!("block template not found: {}", template.display())));
    let body_lines: Vec<String> = body.trim_matches('\n').lines().map(String::from).collect();
    let mut block = vec![format!("<!-- factory-board:begin v{} (managed; edits inside are overwritten on upgrade) -->", version)];
    block.extend(body_lines);
    block.push("<!-- factory-board:end -->".to_string());
    block
}

const USAGE: &[(&str, &str)] = &[
    ("detect", "[--root DIR]"),
    ("backup", "[--root DIR]  (copies every instruction file to .claude/factory-board/backup/<ts>/)"),
    ("block", "[--root DIR] [--file AGENTS.md] [--create] [--template F] [--version V]"),
    ("pointer", "[--root DIR] [--tail FILE] [--force]"),
    ("write", "--src STAGED --dest FILE"),
    ("units", "--file F [--file F …]"),
    ("coverage", "--units mapped.json --target F [--target F …]  (maps_to: a line or a list of lines)"),
    ("check", "--file F [--max-lines 200]"),
];

fn usage(verb: Option<&str>) -> i32 {
    for (v, a) in USAGE.iter().filter(|(v, _)| verb.map_or(true, |x| x == *v)) {
        println!("factory agents-md {} {}", v, a);
    }
    0
}

pub fn run(args: Vec<String>) -> i32 {
    if args.is_empty() { eprintln!("agents-md: verb required"); return 64; }
    // --help must never fall through to a verb: `backup --help` used to write a real backup.
    if args.iter().any(|a| a == "--help" || a == "-h") || args[0] == "help" {
        return usage(USAGE.iter().map(|(v, _)| *v).find(|v| *v == args[0]));
    }
    match args[0].as_str() {
        "detect" => cmd_detect(&args[1..]),
        "backup" => cmd_backup(&args[1..]),
        "block" => cmd_block(&args[1..]),
        "pointer" => cmd_pointer(&args[1..]),
        "write" => cmd_write(&args[1..]),
        "units" => cmd_units(&args[1..]),
        "coverage" => cmd_coverage(&args[1..]),
        "check" => cmd_check(&args[1..]),
        v => { eprintln!("agents-md: unknown verb: {}", v); 64 }
    }
}

fn parse_root(args: &[String]) -> PathBuf {
    args.windows(2).find(|w| w[0] == "--root").map(|w| PathBuf::from(&w[1])).unwrap_or_else(|| PathBuf::from("."))
}

fn cmd_detect(args: &[String]) -> i32 {
    let root = parse_root(args);
    let mut files = serde_json::Map::new();
    for rel in INSTRUCTION_FILES {
        let p = root.join(rel);
        if p.is_file() {
            let text = fs::read_to_string(&p).unwrap_or_default();
            files.insert(rel.to_string(), json!({"lines": text.lines().count(), "bytes": text.len()}));
        }
    }
    let agents = if root.join("AGENTS.md").is_file() {
        let text = fs::read_to_string(root.join("AGENTS.md")).unwrap_or_default();
        let lines: Vec<&str> = text.lines().collect();
        let pairs = markers_in(&lines);
        Some(json!({"has_block": !pairs.is_empty(), "blocks": pairs.len(), "lines": lines.len()}))
    } else { None };
    let claude = if root.join("CLAUDE.md").is_file() {
        let text = fs::read_to_string(root.join("CLAUDE.md")).unwrap_or_default();
        let ptr = is_pointer(&text);
        let imports: Vec<String> = text.lines().filter(|l| l.starts_with('@')).map(|l| l[1..].split_whitespace().next().unwrap_or("").to_string()).collect();
        Some(json!({"is_pointer": ptr, "imports": imports, "tail_lines": null}))
    } else { None };
    let offer_merge = claude.as_ref().map(|c| !c.get("is_pointer").and_then(Value::as_bool).unwrap_or(true)).unwrap_or(false);
    println!("{}", json!({"files": files, "agents": agents, "claude": claude, "offer_merge": offer_merge}));
    0
}

fn cmd_backup(args: &[String]) -> i32 {
    let root = parse_root(args);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let ts = format!("{}", now); // just use unix ts for simplicity
    let dest = root.join(".claude").join("factory-board").join("backup").join(&ts);
    let mut n = 0;
    for rel in INSTRUCTION_FILES {
        let src = root.join(rel);
        if src.is_file() {
            let dst = dest.join(rel);
            if let Some(p) = dst.parent() { let _ = fs::create_dir_all(p); }
            if fs::copy(&src, &dst).is_ok() { n += 1; }
        }
    }
    if n == 0 { println!("nothing to back up"); } else { println!("{}", dest.display()); }
    0
}

fn cmd_block(args: &[String]) -> i32 {
    let root = parse_root(args);
    let file = args.windows(2).find(|w| w[0] == "--file").map(|w| w[1].clone()).unwrap_or_else(|| "AGENTS.md".to_string());
    let template_arg = args.windows(2).find(|w| w[0] == "--template").map(|w| PathBuf::from(&w[1]));
    let version = args.windows(2).find(|w| w[0] == "--version").map(|w| w[1].clone()).unwrap_or_else(default_version);
    let create = args.iter().any(|a| a == "--create");
    let path = root.join(&file);

    let template = template_arg.or_else(default_template);
    let template = match template { Some(t) => t, None => { eprintln!("agents-md: block template not found"); return 2; } };
    let block = render_block(&template, &version);

    if !path.exists() {
        if !create { eprintln!("agents-md: {} does not exist (pass --create to start one)", path.display()); return 2; }
        let text = "# AGENTS.md\n\n".to_string() + &block.join("\n") + "\n";
        atomic_write(&path, &text);
        println!("created"); return 0;
    }
    let text = fs::read_to_string(&path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    let pairs = markers_in(&lines);
    if pairs.len() > 1 { die(&format!("{} has {} factory-board blocks; leave exactly one and re-run", path.display(), pairs.len())); }
    // Check for dangling begin
    let has_begin = begin_re().is_match(&text);
    let has_end = end_re().is_match(&text);
    if has_begin && !has_end { die(&format!("{} has a factory-board:begin marker with no end marker; fix it by hand", path.display())); }

    let new_lines: Vec<String>;
    let verdict;
    if !pairs.is_empty() {
        let (b, e) = pairs[0];
        // Check if unchanged
        let current_block: Vec<&str> = lines[b..=e].to_vec();
        if current_block == block.iter().map(String::as_str).collect::<Vec<_>>() {
            println!("unchanged"); return 0;
        }
        new_lines = lines[..b].iter().map(|s| s.to_string()).chain(block.iter().cloned()).chain(lines[e+1..].iter().map(|s| s.to_string())).collect();
        verdict = "updated";
    } else {
        let sep = if !lines.is_empty() && lines.last().map(|l| !l.trim().is_empty()).unwrap_or(false) { vec!["".to_string()] } else { vec![] };
        new_lines = lines.iter().map(|s| s.to_string()).chain(sep).chain(block.iter().cloned()).collect();
        verdict = "inserted";
    }
    let new_text = new_lines.join("\n") + "\n";
    if new_text == text { println!("unchanged"); return 0; }
    atomic_write(&path, &new_text);
    println!("{}", verdict); 0
}

fn cmd_pointer(args: &[String]) -> i32 {
    let root = parse_root(args);
    let tail_path = args.windows(2).find(|w| w[0] == "--tail").map(|w| w[1].clone());
    let force = args.iter().any(|a| a == "--force");
    let path = root.join("CLAUDE.md");
    let tail = tail_path.and_then(|p| fs::read_to_string(&p).ok()).unwrap_or_default();
    let tail = tail.trim_matches('\n');
    if path.exists() {
        let current = fs::read_to_string(&path).unwrap_or_default();
        if !is_pointer(&current) && !force { die("CLAUDE.md holds its own rules; merge them into AGENTS.md, back up, then pass --force"); }
    }
    let text = if tail.is_empty() { format!("{}\n", POINTER) } else { format!("{}\n\n{}\n", POINTER, tail) };
    if path.exists() && fs::read_to_string(&path).unwrap_or_default() == text { println!("unchanged"); return 0; }
    atomic_write(&path, &text);
    println!("written"); 0
}

fn cmd_write(args: &[String]) -> i32 {
    let src = args.windows(2).find(|w| w[0] == "--src").map(|w| PathBuf::from(&w[1]));
    let dest = args.windows(2).find(|w| w[0] == "--dest").map(|w| PathBuf::from(&w[1]));
    let (src, dest) = match (src, dest) { (Some(s), Some(d)) => (s, d), _ => { die("--src and --dest required"); } };
    if !src.is_file() { die(&format!("source not found: {}", src.display())); }
    let text = fs::read_to_string(&src).unwrap_or_else(|e| die(&e.to_string()));
    atomic_write(&dest, &text);
    println!("wrote {}", dest.display()); 0
}

fn cmd_units(args: &[String]) -> i32 {
    let files: Vec<&str> = args.windows(2).filter(|w| w[0] == "--file").map(|w| w[1].as_str()).collect();
    if files.is_empty() { die("--file required"); }
    let br = begin_re(); let er = end_re();
    let mut out: Vec<Value> = Vec::new();
    for file in files {
        let path = Path::new(file);
        let text = fs::read_to_string(path).unwrap_or_default();
        let lines: Vec<&str> = text.lines().collect();
        let mut heads: Vec<(usize, String)> = Vec::new();
        let mut buf: Vec<&str> = Vec::new();
        let mut kind: Option<&str> = None;
        let mut in_block = false;
        let mut in_fence = false;
        let head_re = Regex::new(r"^(#{1,6})\s+(.*)$").unwrap();
        let table_re = Regex::new(r"^\s*\|").unwrap();
        let table_sep_re = Regex::new(r"^\s*\|[\s:|-]+\|\s*$").unwrap();
        let bullet_re = Regex::new(r"^\s*(?:[-*+]|\d+[.)]) ").unwrap();

        let heading_path = |heads: &[(usize, String)]| heads.iter().map(|(_, h)| h.as_str()).collect::<Vec<_>>().join(" > ");
        let flush_buf = |buf: &mut Vec<&str>, heads: &[(usize, String)], out: &mut Vec<Value>, file: &str| {
            let text = buf.join("\n").trim().to_string();
            if !text.is_empty() && text != POINTER {
                let hp = heads.iter().map(|(_, h)| h.as_str()).collect::<Vec<_>>().join(" > ");
                out.push(json!({"file": file, "heading": hp, "text": text}));
            }
            buf.clear();
        };

        for l in &lines {
            if br.is_match(l) { flush_buf(&mut buf, &heads, &mut out, file); in_block = true; kind = None; continue; }
            if er.is_match(l) { in_block = false; continue; }
            if in_block { continue; }
            if l.trim().starts_with("```") {
                if in_fence { buf.push(l); in_fence = false; flush_buf(&mut buf, &heads, &mut out, file); kind = None; continue; }
                flush_buf(&mut buf, &heads, &mut out, file); in_fence = true; kind = Some("fence"); buf.push(l); continue;
            }
            if in_fence { buf.push(l); continue; }
            if let Some(caps) = head_re.captures(l) {
                flush_buf(&mut buf, &heads, &mut out, file);
                let level = caps[1].len();
                heads.retain(|(lv, _)| *lv < level);
                heads.push((level, caps[2].trim().to_string()));
                kind = None; continue;
            }
            if l.trim().is_empty() { flush_buf(&mut buf, &heads, &mut out, file); kind = None; continue; }
            if table_re.is_match(l) {
                flush_buf(&mut buf, &heads, &mut out, file);
                if table_sep_re.is_match(l) { continue; }
                buf.push(l); flush_buf(&mut buf, &heads, &mut out, file); kind = None; continue;
            }
            if bullet_re.is_match(l) && !l.starts_with("    ") && !l.starts_with('\t') {
                flush_buf(&mut buf, &heads, &mut out, file); kind = Some("bullet"); buf.push(l); continue;
            }
            if kind == Some("bullet") && (l.starts_with(' ') || l.starts_with('\t')) {
                buf.push(l); continue;
            }
            if kind == Some("bullet") { flush_buf(&mut buf, &heads, &mut out, file); }
            if kind.is_none() { kind = Some("para"); }
            buf.push(l);
        }
        flush_buf(&mut buf, &heads, &mut out, file);
    }
    for (i, u) in out.iter_mut().enumerate() {
        u["id"] = json!(format!("U{}", i + 1));
    }
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default()); 0
}

fn cmd_coverage(args: &[String]) -> i32 {
    let units_path = args.windows(2).find(|w| w[0] == "--units").map(|w| w[1].clone());
    let targets: Vec<&str> = args.windows(2).filter(|w| w[0] == "--target").map(|w| w[1].as_str()).collect();
    let units_path = match units_path { Some(p) => p, None => { die("--units required"); } };
    let units: Vec<Value> = serde_json::from_str(&fs::read_to_string(&units_path).unwrap_or_default()).unwrap_or_default();
    let norm = |s: &str| Regex::new(r"\s+").unwrap().replace_all(s.trim(), " ").to_string();
    let mut target_lines = std::collections::HashSet::new();
    for t in &targets {
        if Path::new(t).is_file() {
            for l in fs::read_to_string(t).unwrap_or_default().lines() {
                if !l.trim().is_empty() { target_lines.insert(norm(l)); }
            }
        }
    }
    let mut gaps = Vec::new();
    for u in &units {
        if u.get("dropped").is_some() { continue; }
        // A unit split across lines (one rule → two table rows) maps to a list; every line must exist.
        let maps: Vec<&str> = match u.get("maps_to") {
            Some(Value::String(s)) => vec![s.as_str()],
            Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).collect(),
            _ => Vec::new(),
        };
        let id = u.get("id").and_then(Value::as_str).unwrap_or("?");
        let short = |s: &str| norm(s).chars().take(80).collect::<String>();
        if maps.is_empty() {
            let text = u.get("text").and_then(Value::as_str).unwrap_or("");
            gaps.push(format!("{}: no maps_to and not dropped — {}", id, short(text)));
        } else if let Some(m) = maps.iter().find(|m| !target_lines.contains(&norm(m))) {
            gaps.push(format!("{}: maps_to line not found in targets — {}", id, short(m)));
        }
    }
    if !gaps.is_empty() { for g in &gaps { println!("{}", g); } eprintln!("coverage: {} of {} rule unit(s) unmapped", gaps.len(), units.len()); return 1; }
    let dropped = units.iter().filter(|u| u.get("dropped").is_some()).count();
    println!("coverage: {} rule unit(s) mapped ({} dropped on purpose)", units.len(), dropped); 0
}

fn cmd_check(args: &[String]) -> i32 {
    let file = args.windows(2).find(|w| w[0] == "--file").map(|w| w[1].clone());
    let max_lines = args.windows(2).find(|w| w[0] == "--max-lines").and_then(|w| w[1].parse().ok()).unwrap_or(200usize);
    let file = match file { Some(f) => f, None => { die("--file required"); } };
    let path = Path::new(&file);
    if !path.is_file() { die(&format!("{} not found", path.display())); }
    let text = fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    let begins = lines.iter().filter(|l| begin_re().is_match(l)).count();
    let ends = lines.iter().filter(|l| end_re().is_match(l)).count();
    let mut problems = Vec::new();
    if begins > 1 || ends > 1 || begins != ends { problems.push(format!("marker pairs: {} begin / {} end (want at most one pair)", begins, ends)); }
    if lines.len() > max_lines { problems.push(format!("{} lines > {}: move detail to docs/agents/*.md and leave a pointer", lines.len(), max_lines)); }
    if !problems.is_empty() { for p in &problems { println!("{}", p); } return 1; }
    println!("ok: {} lines", lines.len()); 0
}
