use clap::{Parser, Subcommand};

mod hook;
mod cmd;

#[derive(Parser)]
#[command(name = "factory", version, about = "Werk030 factory CLI")]
struct Cli {
    #[command(subcommand)]
    command: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    Hook {
        #[command(subcommand)]
        hook: HookCmd,
    },
    // Board/GitHub core commands (box 0.4)
    #[command(name = "github-read", trailing_var_arg = true)]
    GithubRead { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "gh-guard")]
    GhGuard {
        verb: String,
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
    #[command(name = "card", trailing_var_arg = true)]
    Card { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "wave-plan", trailing_var_arg = true)]
    WavePlan { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "merge-gate", trailing_var_arg = true)]
    MergeGate { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "merge-policy")]
    MergePolicy {
        #[arg(long)]
        config: String,
        #[arg(long)]
        meta: String,
        #[arg(long)]
        diff: String,
    },
    // Lane scripts (box 0.5)
    #[command(name = "env-check", trailing_var_arg = true)]
    EnvCheck { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "throttle", trailing_var_arg = true)]
    Throttle { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "settings", trailing_var_arg = true)]
    Settings { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "pr-body", trailing_var_arg = true)]
    PrBody { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "preflight", trailing_var_arg = true)]
    Preflight { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "deps", trailing_var_arg = true)]
    Deps { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "agents-md", trailing_var_arg = true)]
    AgentsMd { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "host", trailing_var_arg = true)]
    Host { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Delegated scripts (box 0.5, embed original logic)
    #[command(name = "lane", trailing_var_arg = true)]
    Lane { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "stop", trailing_var_arg = true)]
    Stop { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "usage", trailing_var_arg = true)]
    Usage { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "skills-ready", trailing_var_arg = true)]
    SkillsReady { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "approval", trailing_var_arg = true)]
    Approval { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "status", trailing_var_arg = true)]
    Status { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "calibration", trailing_var_arg = true)]
    Calibration { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "collect-state", trailing_var_arg = true)]
    CollectState { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "project-verifier", trailing_var_arg = true)]
    ProjectVerifier { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "verification-ready", trailing_var_arg = true)]
    VerificationReady { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Box 0.6: onboard / install / get (delegate to originals)
    #[command(name = "onboard", trailing_var_arg = true)]
    Onboard { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "install", trailing_var_arg = true)]
    Install { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    #[command(name = "get", trailing_var_arg = true)]
    Get { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Phase 4.0b: adopt a product repo into the factory pipeline
    #[command(name = "factory-adopt", trailing_var_arg = true)]
    FactoryAdopt { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Update an installed repo to the current factory (runs install.sh); `factory update` for short
    #[command(name = "factory-update", alias = "update", trailing_var_arg = true)]
    FactoryUpdate { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Phase 4.0b: headless approval workflow
    #[command(name = "factory-approval", trailing_var_arg = true)]
    FactoryApproval { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // Post a lane status line to the team's Slack channel, threaded per issue
    #[command(name = "notify", trailing_var_arg = true)]
    Notify { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    // FBR-64 spike 003: store an agent token, pull unread agent messages
    #[command(name = "login", trailing_var_arg = true)]
    Login { #[arg(allow_hyphen_values = true)] args: Vec<String> },
    /// Send and pull agent messages (`factory messages --help`)
    #[command(name = "messages", trailing_var_arg = true, disable_help_flag = true)]
    Messages { #[arg(allow_hyphen_values = true)] args: Vec<String> },
}

#[derive(Subcommand)]
enum HookCmd {
    #[command(name = "guard-secrets")]
    GuardSecrets,
    #[command(name = "guard-key-literals")]
    GuardKeyLiterals,
    #[command(name = "guard-worktree-path")]
    GuardWorktreePath,
    #[command(name = "guard-protected-push")]
    GuardProtectedPush,
    #[command(name = "guard-delete-outside")]
    GuardDeleteOutside,
    #[command(name = "guard-outward")]
    GuardOutward,
    #[command(name = "cleanup-wt")]
    CleanupWt {
        #[arg(long)]
        apply: bool,
        #[arg(long)]
        force: bool,
        #[arg(long, name = "auto")]
        auto_mode: bool,
        #[arg(long, name = "post-merge")]
        post_merge: bool,
        #[arg(long)]
        fetch: Option<bool>,
        #[arg(long, name = "no-fetch")]
        no_fetch: bool,
        #[arg(long, name = "local-only")]
        local_only: bool,
        #[arg(long, name = "remote-only")]
        remote_only: bool,
        #[arg(long)]
        tsv: Option<String>,
        #[arg(long, action = clap::ArgAction::Append)]
        base: Vec<String>,
    },
}

fn main() {
    let cli = Cli::parse();
    let code = match cli.command {
        Cmd::Hook { hook } => {
            match hook {
                HookCmd::GuardSecrets => { hook::guard_secrets::run(); 0 }
                HookCmd::GuardKeyLiterals => { hook::guard_key_literals::run(); 0 }
                HookCmd::GuardWorktreePath => { hook::guard_worktree_path::run(); 0 }
                HookCmd::GuardProtectedPush => { hook::guard_protected_push::run(); 0 }
                HookCmd::GuardDeleteOutside => { hook::guard_delete_outside::run(); 0 }
                HookCmd::GuardOutward => { hook::guard_outward::run(); 0 }
                HookCmd::CleanupWt { apply, force, auto_mode, post_merge, fetch, no_fetch, local_only, remote_only, tsv, base } => {
                    let args = hook::cleanup_wt::Args {
                        apply, force, auto_mode, post_merge,
                        fetch: if no_fetch { Some(false) } else { fetch },
                        local: !remote_only, remote: !local_only, tsv, bases: base,
                    };
                    hook::cleanup_wt::run(args); 0
                }
            }
        }
        Cmd::GithubRead { args } => cmd::github_read::run(args),
        Cmd::GhGuard { verb, args } => cmd::gh_guard::run(&verb, &args),
        Cmd::Card { args } => cmd::card::run(args),
        Cmd::WavePlan { args } => cmd::wave_plan::run(args),
        Cmd::MergeGate { args } => cmd::merge_gate::run(args),
        Cmd::MergePolicy { config, meta, diff } => cmd::merge_policy::run(&config, &meta, &diff),
        Cmd::EnvCheck { args } => cmd::env_check::run(args),
        Cmd::Throttle { args } => cmd::throttle::run(args),
        Cmd::Settings { args } => cmd::settings::run(args),
        Cmd::PrBody { args } => cmd::pr_body::run(args),
        Cmd::Preflight { args } => cmd::preflight::run(args),
        Cmd::Deps { args } => cmd::deps::run(args),
        Cmd::AgentsMd { args } => cmd::agents_md::run(args),
        Cmd::Host { args } => cmd::host::run(args),
        Cmd::Lane { args } => cmd::delegate::lane(args),
        Cmd::Stop { args } => cmd::delegate::stop(args),
        Cmd::Usage { args } => cmd::delegate::usage(args),
        Cmd::SkillsReady { args } => cmd::delegate::skills_ready(args),
        Cmd::Approval { args } => cmd::delegate::approval(args),
        Cmd::Status { args } => cmd::delegate::status(args),
        Cmd::Calibration { args } => cmd::delegate::calibration(args),
        Cmd::CollectState { args } => cmd::delegate::collect_state(args),
        Cmd::ProjectVerifier { args } => cmd::delegate::project_verifier(args),
        Cmd::VerificationReady { args } => cmd::delegate::verification_ready(args),
        Cmd::Onboard { args } => cmd::delegate::onboard(args),
        Cmd::Install { args } => cmd::delegate::install(args),
        Cmd::Get { args } => cmd::delegate::get(args),
        Cmd::FactoryAdopt { args } => cmd::factory_adopt::run(args),
        Cmd::FactoryUpdate { args } => cmd::factory_update::run(args),
        Cmd::FactoryApproval { args } => cmd::factory_approval::run(args),
        Cmd::Notify { args } => cmd::notify::run(args),
        Cmd::Login { args } => cmd::login::run(args),
        Cmd::Messages { args } => cmd::messages::run(args),
    };
    if code != 0 { std::process::exit(code); }
}
