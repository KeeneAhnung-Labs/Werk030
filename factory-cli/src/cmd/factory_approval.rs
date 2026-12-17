use std::process::Command;

pub fn run(args: Vec<String>) -> i32 {
    let argv: Vec<&str> = args.iter().map(String::as_str).collect();
    match argv.first().copied() {
        Some("list")   => list(&argv[1..]),
        Some("decide") => decide(&argv[1..]),
        _ => {
            eprintln!("usage: factory factory-approval list <org-slug>");
            eprintln!("       factory factory-approval decide <id> <decision> [--reason <text>]");
            eprintln!("decision: approved | rejected | accepted | sent-back");
            64
        }
    }
}

fn psql(sql: &str) -> Result<String, String> {
    let out = Command::new("docker")
        .args(["exec", "factory-postgres-1",
               "psql", "-U", "factory", "-d", "factory", "-t", "-A", "-c", sql])
        .output()
        .map_err(|e| format!("docker exec failed: {}", e))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn list(argv: &[&str]) -> i32 {
    let slug = match argv.first() {
        Some(s) => *s,
        None => { eprintln!("usage: factory factory-approval list <org-slug>"); return 64; }
    };
    let sql = format!(
        "SELECT ar.id, ar.kind, ar.status, ar.created_at::date, p.name \
         FROM approval_requests ar \
         JOIN orgs o ON o.id = ar.org_id \
         JOIN principals p ON p.id = ar.requested_by \
         WHERE o.slug = '{}' AND ar.status = 'pending' \
         ORDER BY ar.created_at;", slug
    );
    match psql(&sql) {
        Ok(out) if out.is_empty() => { println!("(no pending approvals for org '{}')", slug); 0 }
        Ok(out) => { println!("{}", out); 0 }
        Err(e) => { eprintln!("error: {}", e); 1 }
    }
}

fn decide(argv: &[&str]) -> i32 {
    // parse: <id> <decision> [--reason <text>]
    let mut id = None;
    let mut decision = None;
    let mut reason: Option<String> = None;
    let mut i = 0;
    while i < argv.len() {
        match argv[i] {
            "--reason" => { reason = argv.get(i + 1).map(|s| s.to_string()); i += 2; }
            s if id.is_none()       => { id = Some(s); i += 1; }
            s if decision.is_none() => { decision = Some(s); i += 1; }
            s => { eprintln!("unexpected argument: {}", s); return 64; }
        }
    }
    let (id, decision) = match (id, decision) {
        (Some(a), Some(b)) => (a, b),
        _ => {
            eprintln!("usage: factory factory-approval decide <id> <decision> [--reason <text>]");
            return 64;
        }
    };
    let valid = ["approved", "rejected", "accepted", "sent-back"];
    if !valid.contains(&decision) {
        eprintln!("error: decision must be one of: {}", valid.join(", "));
        return 64;
    }
    if matches!(decision, "rejected" | "sent-back") && reason.is_none() {
        eprintln!("error: --reason is required for '{}'", decision);
        return 64;
    }

    // 1. Verify pending
    let status_sql = format!("SELECT status FROM approval_requests WHERE id = '{}';", id);
    let status = match psql(&status_sql) {
        Ok(s) if s.is_empty() => { eprintln!("error: approval '{}' not found", id); return 1; }
        Ok(s) => s,
        Err(e) => { eprintln!("error: {}", e); return 1; }
    };
    if status != "pending" {
        eprintln!("error: approval is already '{}' — cannot decide again", status);
        return 1;
    }

    // 2. Fetch org_id, kind and whether it is a proposed card
    let meta_sql = format!(
        "SELECT org_id, kind, COALESCE(payload->'request'->>'number', '') FROM approval_requests WHERE id = '{}';", id
    );
    let meta = match psql(&meta_sql) {
        Ok(s) => s,
        Err(e) => { eprintln!("error: {}", e); return 1; }
    };
    let parts: Vec<&str> = meta.splitn(3, '|').collect();
    let (org_id, kind, request) = match parts.as_slice() {
        [o, k, r] => (*o, *k, *r),
        _ => { eprintln!("error: could not read approval metadata"); return 1; }
    };

    if kind == "agent-ask" {
        eprintln!("error: an agent's question needs an answer: write it in the console, which sends it to the agent");
        return 1;
    }
    if kind == "business-acceptance" {
        eprintln!("error: a delivery is accepted in the console, which shows the proof and tells the pull request");
        return 1;
    }
    // Deciding a proposed card also changes its GitHub issue, and only the console does both
    if kind == "spec-approval" && !request.is_empty() {
        eprintln!("error: this is a proposed card: decide it in the console, which also updates GitHub");
        return 1;
    }

    let reason_sql = match &reason {
        Some(r) => format!("'{}'", r.replace('\'', "''")),
        None => "NULL".to_string(),
    };
    let action = decision.replace('-', "_");

    let update_sql = format!(
        "UPDATE approval_requests \
         SET status = '{decision}', decision_reason = {reason_sql}, decided_at = now() \
         WHERE id = '{id}'; \
         INSERT INTO activity (id, org_id, actor_id, action, target_type, target_id, detail, created_at) \
         VALUES (gen_random_uuid(), '{org_id}', \
           (SELECT id FROM principals WHERE org_id = '{org_id}' AND kind = 'human' LIMIT 1), \
           'approval_{action}', 'approval_request', '{id}', \
           json_build_object('kind', '{kind}', 'reason', {reason_sql}, 'headless', true), now());"
    );

    match psql(&update_sql) {
        Ok(_) => {
            println!("✓ Approval {} → {}", id, decision);
            if let Some(r) = &reason { println!("  Reason: {}", r); }
            0
        }
        Err(e) => { eprintln!("error: {}", e); 1 }
    }
}
