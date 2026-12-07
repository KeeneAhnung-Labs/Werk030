use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::Write as IoWrite;
use std::path::PathBuf;
use std::process::Command;

use super::{github_read, helpers};

fn cache_dir(repo_path: Option<&str>) -> PathBuf {
    if let Ok(d) = env::var("FACTORY_CARD_CACHE_DIR") { return PathBuf::from(d); }
    let cwd = repo_path.map(PathBuf::from).unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let common = Command::new("git")
        .args(["rev-parse", "--path-format=absolute", "--git-common-dir"])
        .current_dir(&cwd).output().ok()
        .filter(|o| o.status.success())
        .map(|o| PathBuf::from(String::from_utf8_lossy(&o.stdout).trim().to_owned()));
    match common {
        Some(ref c) if c.file_name().map(|n| n == ".git").unwrap_or(false) => c.parent().unwrap().join(".claude/factory-board/cache"),
        Some(c) => c.join("factory-board/cache"),
        None => cwd.join(".claude/factory-board/cache"),
    }
}

struct Cache { path: PathBuf }

impl Cache {
    fn new(owner: &str, number: &str, repo_path: Option<&str>) -> Self {
        let dir = cache_dir(repo_path);
        Self { path: dir.join(format!("board-{}-{}.json", owner, number)) }
    }
    fn read(&self) -> Value {
        fs::read_to_string(&self.path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}))
    }
    fn write(&self, v: &Value) {
        if let Some(d) = self.path.parent() {
            let _ = fs::create_dir_all(d);
            let gi = d.join(".gitignore");
            if !gi.exists() { let _ = fs::write(&gi, "*"); }
        }
        let tmp = self.path.with_extension("tmp");
        if let Ok(mut f) = fs::File::create(&tmp) {
            let _ = f.write_all(v.to_string().as_bytes());
            let _ = fs::rename(&tmp, &self.path);
        }
    }
    fn get_str(&self, key: &str) -> Option<String> {
        self.read().get(key).and_then(Value::as_str).map(String::from)
    }
    fn get_nested_str(&self, keys: &[&str]) -> Option<String> {
        let mut v = self.read();
        for k in keys { v = v.get(k)?.clone(); }
        v.as_str().map(String::from)
    }
    fn drop_cache(&self) { let _ = fs::remove_file(&self.path); }
    fn set(&self, key: &str, val: &Value) {
        let mut data = self.read();
        data[key] = val.clone();
        self.write(&data);
    }
    fn set_item(&self, issue: &str, item_id: &str) {
        let mut data = self.read();
        if data.get("items").is_none() { data["items"] = json!({}); }
        data["items"][issue] = json!(item_id);
        self.write(&data);
    }
}

fn gh_read(args: &[&str]) -> Result<Value, i32> {
    let str_args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let (txt, v) = github_read::read(&str_args, "json", None, false)?;
    let _ = txt;
    Ok(v)
}

fn no_errors(v: &Value) -> bool {
    let pages = if v.is_array() { v.as_array().unwrap().as_slice() } else { std::slice::from_ref(v) };
    pages.iter().all(|p| p.get("errors").map(|e| e.is_null()).unwrap_or(true))
}

struct Context {
    owner: String,
    number: String,
    repo: String,
    cache: Cache,
    repo_path: Option<String>,
}

impl Context {
    fn load_ids(&self) -> Result<(String, String, Value), i32> {
        // Try cache first
        let data = self.cache.read();
        if let (Some(pid), Some(fid), Some(opts)) = (
            data.get("projectId").and_then(Value::as_str),
            data.get("fieldId").and_then(Value::as_str),
            data.get("options"),
        ) {
            return Ok((pid.to_string(), fid.to_string(), opts.clone()));
        }
        let number_int: i64 = self.number.parse().unwrap_or(0);
        let query = format!(
            "query($owner:String!,$number:Int!){{repositoryOwner(login:$owner){{... on ProjectV2Owner {{projectV2(number:$number){{id field(name:\"Status\"){{... on ProjectV2SingleSelectField {{id options {{id name}}}}}}}}}}}}}}",
        );
        let str_args: Vec<String> = ["api", "graphql",
            "-f", &format!("query={}", query),
            "-F", &format!("owner={}", self.owner),
            "-F", &format!("number={}", number_int)]
            .iter().map(|s| s.to_string()).collect();
        let (_, out) = github_read::read(&str_args, "json", None, false)?;
        if !no_errors(&out) { eprintln!("Status field read returned errors"); return Err(69); }
        let pid = out.pointer("/data/repositoryOwner/projectV2/id").and_then(Value::as_str).unwrap_or("").to_string();
        let fid = out.pointer("/data/repositoryOwner/projectV2/field/id").and_then(Value::as_str).unwrap_or("").to_string();
        if pid.is_empty() || fid.is_empty() { eprintln!("project {}/{} or its Status field not found", self.owner, self.number); return Err(69); }
        let options: Value = out.pointer("/data/repositoryOwner/projectV2/field/options")
            .and_then(Value::as_array)
            .map(|arr| {
                let mut m = serde_json::Map::new();
                for opt in arr {
                    if let (Some(n), Some(id)) = (opt.get("name").and_then(Value::as_str), opt.get("id").and_then(Value::as_str)) {
                        m.insert(n.to_string(), json!(id));
                    }
                }
                Value::Object(m)
            }).unwrap_or(json!({}));
        let mut data = self.cache.read();
        data["projectId"] = json!(pid);
        data["fieldId"] = json!(fid);
        data["options"] = options.clone();
        self.cache.write(&data);
        Ok((pid, fid, options))
    }

    fn read_card(&self, issue: &str) -> Result<(String, String), i32> {
        if self.repo.is_empty() { eprintln!("repo unknown: pass --repo or a config with repo.remote"); return Err(66); }
        let owner_part = self.repo.split('/').next().unwrap_or("");
        let name_part = self.repo.split('/').nth(1).unwrap_or("");
        let issue_int: i64 = issue.parse().unwrap_or(0);
        let query = "query($owner:String!,$name:String!,$issue:Int!){repository(owner:$owner,name:$name){issueOrPullRequest(number:$issue){... on Issue {projectItems(first:20){nodes{id project{number owner{... on User{login} ... on Organization{login}}} fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}} ... on PullRequest {projectItems(first:20){nodes{id project{number owner{... on User{login} ... on Organization{login}}} fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}}";
        let str_args: Vec<String> = ["api", "graphql",
            "-f", &format!("query={}", query),
            "-F", &format!("owner={}", owner_part),
            "-F", &format!("name={}", name_part),
            "-F", &format!("issue={}", issue_int)]
            .iter().map(|s| s.to_string()).collect();
        let (_, out) = github_read::read(&str_args, "json", None, false)?;
        if !no_errors(&out) { eprintln!("card read for #{} returned errors", issue); return Err(69); }
        let number_int: i64 = self.number.parse().unwrap_or(0);
        let owner_lc = self.owner.to_lowercase();
        let nodes = out.pointer("/data/repository/issueOrPullRequest/projectItems/nodes")
            .and_then(Value::as_array).map(Vec::clone).unwrap_or_default();
        let node = nodes.iter().find(|n| {
            let pnum = n.pointer("/project/number").and_then(Value::as_i64).unwrap_or(-1);
            let plogin = n.pointer("/project/owner/login").and_then(Value::as_str).unwrap_or("").to_lowercase();
            pnum == number_int && plogin == owner_lc
        });
        let node = match node { Some(n) => n, None => { eprintln!("#{} is not on project {}/{}", issue, self.owner, self.number); return Err(3); } };
        let item_id = node.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        let status = node.pointer("/fieldValueByName/name").and_then(Value::as_str).unwrap_or("").to_string();
        self.cache.set_item(issue, &item_id);
        Ok((item_id, status))
    }

    fn item_id(&self, issue: &str) -> Result<String, i32> {
        if let Some(id) = self.cache.get_nested_str(&["items", issue]) { return Ok(id); }
        let (item_id, _) = self.read_card(issue)?;
        Ok(item_id)
    }

    fn set_status(&self, project_id: &str, item_id: &str, field_id: &str, option_id: &str) -> Result<(), i32> {
        let query = "mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}";
        let out = Command::new("gh").args(["api", "graphql",
            "-f", &format!("query={}", query),
            "-f", &format!("p={}", project_id),
            "-f", &format!("i={}", item_id),
            "-f", &format!("f={}", field_id),
            "-f", &format!("o={}", option_id)])
            .output().map_err(|_| 69i32)?;
        if !out.status.success() { eprintln!("{}", String::from_utf8_lossy(&out.stderr)); return Err(69); }
        let v: Value = serde_json::from_slice(&out.stdout).unwrap_or(json!({}));
        if !no_errors(&v) { eprintln!("{}", String::from_utf8_lossy(&out.stdout)); return Err(69); }
        Ok(())
    }
}

/// Every card on the board, or an error: a partial read must never look like a short board.
pub fn board_items(owner: &str, number: &str) -> Result<Value, i32> {
    let query = "query($owner:String!,$number:Int!,$endCursor:String){repositoryOwner(login:$owner){... on ProjectV2Owner {projectV2(number:$number){items(first:100,after:$endCursor){totalCount pageInfo{hasNextPage endCursor} nodes{id fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}} content{__typename ... on Issue{number title url repository{nameWithOwner} assignees(first:1){nodes{login}} labels(first:30){nodes{name}}} ... on PullRequest{number title url repository{nameWithOwner} labels(first:30){nodes{name}}} ... on DraftIssue{title}}}}}}}}";
    let number_int: i64 = number.parse().unwrap_or(0);
    let str_args: Vec<String> = ["api", "graphql", "--paginate", "--slurp",
        "-f", &format!("query={}", query),
        "-F", &format!("owner={}", owner),
        "-F", &format!("number={}", number_int)]
        .iter().map(|s| s.to_string()).collect();
    let (_, pages) = match github_read::read(&str_args, "json", None, false) { Ok(r) => r, Err(e) => return Err(e) };
    if !no_errors(&pages) { eprintln!("board read returned errors"); return Err(69); }
    let pages = pages.as_array().unwrap();
    let all_nodes: Vec<Value> = pages.iter().flat_map(|p| {
        p.pointer("/data/repositoryOwner/projectV2/items/nodes").and_then(Value::as_array).into_iter().flatten().cloned()
    }).collect();
    let total = pages.first().and_then(|p| p.pointer("/data/repositoryOwner/projectV2/items/totalCount")).and_then(Value::as_i64).unwrap_or(-1);
    let items: Vec<Value> = all_nodes.iter().filter(|n| n.get("content").is_some()).map(|n| {
        let content = n.get("content").unwrap();
        let ctype = content.get("__typename").and_then(Value::as_str).unwrap_or("");
        let title = content.get("title").and_then(Value::as_str).unwrap_or("");
        let mut item = json!({"id": n.get("id"), "title": title,
            "content": json!({"type": ctype, "title": title})});
        if ctype != "DraftIssue" {
            item["content"]["number"] = content.get("number").cloned().unwrap_or(json!(null));
            item["content"]["url"] = content.get("url").cloned().unwrap_or(json!(null));
            item["content"]["repository"] = content.pointer("/repository/nameWithOwner").cloned().unwrap_or(json!(null));
        }
        if ctype == "Issue" {
            // A claimed card must not be planned again, so the planner needs the logins.
            let logins: Vec<&str> = content.pointer("/assignees/nodes").and_then(Value::as_array).into_iter().flatten()
                .filter_map(|a| a.get("login").and_then(Value::as_str)).collect();
            item["content"]["assignees"] = json!(logins);
        }
        if let Some(status) = n.pointer("/fieldValueByName/name").and_then(Value::as_str) {
            item["status"] = json!(status);
        }
        let labels: Vec<String> = content.pointer("/labels/nodes").and_then(Value::as_array).unwrap_or(&vec![])
            .iter().filter_map(|l| l.get("name").and_then(Value::as_str)).map(String::from).collect();
        if !labels.is_empty() { item["labels"] = json!(labels); }
        item
    }).collect();
    if items.len() as i64 != all_nodes.len() as i64 || all_nodes.len() as i64 != total {
        eprintln!("board read incomplete: {} of {} items", all_nodes.len(), total); return Err(69);
    }
    Ok(json!({"items": items, "totalCount": total}))
}

fn parse_flags(args: &[String]) -> (Option<String>, Option<String>, Option<String>, Option<String>, Vec<String>) {
    let mut config: Option<String> = None;
    let mut owner: Option<String> = None;
    let mut number: Option<String> = None;
    let mut repo: Option<String> = None;
    let mut rest: Vec<String> = Vec::new();
    let mut i = 0;
    let env_owner = env::var("BUILD_LOOP_OWNER").ok();
    let env_number = env::var("BUILD_LOOP_PROJECT").ok();
    while i < args.len() {
        match args[i].as_str() {
            "--config" => { config = args.get(i + 1).cloned(); i += 2; }
            "--owner" => { owner = args.get(i + 1).cloned(); i += 2; }
            "--number" => { number = args.get(i + 1).cloned(); i += 2; }
            "--repo" => { repo = args.get(i + 1).cloned(); i += 2; }
            "--" => { rest = args[i + 1..].to_vec(); break; }
            s if s.starts_with('-') => { eprintln!("unknown flag: {}", s); std::process::exit(64); }
            _ => { rest = args[i..].to_vec(); break; }
        }
    }
    let owner = owner.or(env_owner);
    let number = number.or(env_number);
    (config, owner, number, repo, rest)
}

pub fn run(args: Vec<String>) -> i32 {
    std::env::set_var("FACTORY_GITHUB_READ_STRICT", "1");
    let (config, mut owner, mut number, mut repo, rest) = parse_flags(&args);
    let mut repo_path: Option<String> = None;

    if let Some(ref cfg_path) = config {
        match fs::read_to_string(cfg_path).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
            Some(cj) => {
                if owner.is_none() { owner = cj.pointer("/project/owner").and_then(Value::as_str).map(String::from); }
                if number.is_none() { number = cj.pointer("/project/number").and_then(|v| { v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)) }); }
                if repo.is_none() { repo = cj.pointer("/repo/remote").and_then(Value::as_str).map(String::from); }
                repo_path = cj.pointer("/repo/path").and_then(Value::as_str).map(String::from);
            }
            None => { eprintln!("config not found: {}", cfg_path); return 66; }
        }
    }

    // Derive repo from git remote if still unset
    if repo.is_none() {
        repo = Command::new("git").args(["remote", "get-url", "origin"]).output().ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned());
    }
    let repo = repo.unwrap_or_default();
    let repo = helpers::repo_slug(&repo);

    let owner = match owner { Some(o) => o, None => { eprintln!("project owner/number unknown: pass --config or --owner/--number"); return 66; } };
    let number = match number { Some(n) => n, None => { eprintln!("project owner/number unknown: pass --config or --owner/--number"); return 66; } };

    let cache = Cache::new(&owner, &number, repo_path.as_deref());
    let ctx = Context { owner, number, repo, cache, repo_path };

    let verb = rest.first().map(String::as_str).unwrap_or("");
    let vargs: Vec<&str> = rest.iter().skip(1).map(String::as_str).collect();

    match verb {
        "move" => {
            if vargs.len() != 2 { eprintln!("usage: move <issue> <Status>"); return 64; }
            let (issue, status_name) = (vargs[0], vargs[1]);
            for attempt in 1..=2usize {
                let ids = match ctx.load_ids() { Ok(ids) => ids, Err(e) => return e };
                let (project_id, field_id, options) = ids;
                let opt = options.get(status_name).and_then(Value::as_str).map(String::from);
                let opt = match opt {
                    Some(o) => o,
                    None => {
                        if attempt == 1 { ctx.cache.drop_cache(); continue; }
                        eprintln!("Status option '{}' is not on project {}/{}", status_name, ctx.owner, ctx.number);
                        return 3;
                    }
                };
                let item_id = match ctx.item_id(issue) { Ok(id) => id, Err(e) => return e };
                match ctx.set_status(&project_id, &item_id, &field_id, &opt) {
                    Ok(()) => {
                        println!("moved #{} → {}", issue, status_name);
                        super::notify::card_moved(config.as_deref(), &ctx.repo, issue, status_name);
                        return 0;
                    }
                    Err(_) if attempt == 1 => { eprintln!("move failed; re-reading board ids once"); ctx.cache.drop_cache(); }
                    Err(e) => return e,
                }
            }
            69
        }
        "status" => {
            if vargs.len() != 1 { eprintln!("usage: status <issue>"); return 64; }
            match ctx.read_card(vargs[0]) { Ok((_, status)) => { println!("{}", status); 0 } Err(e) => e }
        }
        "item-id" => {
            if vargs.len() != 1 { eprintln!("usage: item-id <issue>"); return 64; }
            match ctx.item_id(vargs[0]) { Ok(id) => { println!("{}", id); 0 } Err(e) => e }
        }
        "ids" => {
            match ctx.load_ids() {
                Ok((pid, fid, opts)) => { println!("{}", json!({"projectId": pid, "fieldId": fid, "options": opts})); 0 }
                Err(e) => e,
            }
        }
        "items" => match board_items(&ctx.owner, &ctx.number) {
            Ok(board) => { println!("{}", board); 0 }
            Err(code) => code,
        },
        _ => { eprintln!("unknown verb: {}", verb); 64 }
    }
}
