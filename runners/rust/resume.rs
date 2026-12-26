//! Run real native flows. Only the harness can see future answers and expected states.
use footprint_rs::{Error, FailurePolicy, Flow, Options, Outcome, Scope, Stage};
use serde_json::{Value, json};
use std::io::{self, Write};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};

// A process owns exactly one executor. The harness adds counts across restarts.
static SEED: AtomicUsize = AtomicUsize::new(0);
static ANSWERED: AtomicUsize = AtomicUsize::new(0);
static SIBLING: AtomicUsize = AtomicUsize::new(0);
static FAILED: AtomicUsize = AtomicUsize::new(0);
static JOIN: AtomicUsize = AtomicUsize::new(0);

fn calls() -> Value {
    json!({
        "seed": SEED.load(SeqCst),
        "answered": ANSWERED.load(SeqCst),
        "sibling": SIBLING.load(SeqCst),
        "failed": FAILED.load(SeqCst),
        "join": JOIN.load(SeqCst),
    })
}

fn ask(scope: &mut Scope<'_>, prompt: Value) -> footprint_rs::Result<()> {
    let value = scope.interrupt(prompt)?;
    ANSWERED.fetch_add(1, SeqCst);
    scope.set("answer", value)
}

fn chart(input: &Value) -> footprint_rs::Result<Flow> {
    let items = input.get("items").cloned();
    let seed = Flow::new().stage("seed", move |s| {
        SEED.fetch_add(1, SeqCst);
        match &items {
            Some(values) => s.set("items", values.clone()),
            None => s.set("answer", "parent"),
        }
    });
    let body = match input["kind"].as_str() {
        Some("lazy-child") => seed.lazy_subflow(
            "sub",
            || Ok(Flow::new().stage("ask", |s| ask(s, json!("child")))),
            &[],
            &[("answer", "answer")],
        ),
        Some("parallel-items") => seed.parallel_for_each(
            "each",
            "items",
            "out",
            2,
            FailurePolicy::BestEffort,
            |item, _| {
                let prompt = item.clone();
                Ok(Flow::new().stage("ask", move |s| ask(s, prompt.clone())))
            },
        ),
        Some("branch-write" | "branch-failure") => {
            let fail = input["kind"] == "branch-failure";
            let policy = if input["policy"] == "best" {
                FailurePolicy::BestEffort
            } else {
                FailurePolicy::FailFast
            };
            seed.fork_with(
                vec![
                    Stage::new("a", move |s| {
                        s.set("before", 1)?;
                        ask(s, json!("review"))?;
                        if fail {
                            FAILED.fetch_add(1, SeqCst);
                            return Err(Error("deliberate branch error".into()));
                        }
                        Ok(())
                    }),
                    Stage::new("b", |s| {
                        SIBLING.fetch_add(1, SeqCst);
                        s.set("done", true)
                    }),
                ],
                policy,
            )
        }
        _ => return Err(Error("unknown resume flow".into())),
    };
    Ok(body.stage("join", |s| {
        JOIN.fetch_add(1, SeqCst);
        s.set("joined", true)
    }))
}

pub fn run(
    input: Value,
    mut lines: impl Iterator<Item = io::Result<String>>,
) -> Result<(), Box<dyn std::error::Error>> {
    let chart = chart(&input)?;
    let mut executor = chart.executor(Options::default());
    let mut result = match input.get("save") {
        Some(save) => executor.resume(
            serde_json::from_value(save.clone())?,
            input.get("answer").ok_or("missing answer")?.clone(),
        )?,
        None => executor.run()?,
    };
    loop {
        match result {
            Outcome::Complete(run) => {
                println!(
                    "{}",
                    json!({
                        "terminal":"complete", "state":run.state, "calls":calls(), "record":run.record
                    })
                );
                return Ok(());
            }
            Outcome::Paused(save) => {
                println!(
                    "{}",
                    json!({
                        "terminal":"paused", "prompt":save.pause_data, "save":save, "calls":calls()
                    })
                );
                io::stdout().flush()?;
                let Some(line) = lines.next() else {
                    return Ok(());
                };
                let action: Value = serde_json::from_str(&line?)?;
                result =
                    executor.resume(save, action.get("answer").ok_or("missing answer")?.clone())?;
            }
        }
    }
}
