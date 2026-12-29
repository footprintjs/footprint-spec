//! Test-only bridge to the existing reader and pausable API.
//! Reads one JSON line at a time. No expected values enter this process.
mod resume;
use footprint_rs::{Flow, Options, Outcome, Record};
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};

static SEED: AtomicUsize = AtomicUsize::new(0);
static ASK: AtomicUsize = AtomicUsize::new(0);
static RESUME: AtomicUsize = AtomicUsize::new(0);

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut lines = io::stdin().lock().lines();
    let request: Value = serde_json::from_str(&lines.next().ok_or("no request")??)?;
    if let Some(raw) = request.get("record") {
        let record: Record = serde_json::from_value(raw.clone())?;
        let points = (0..=record.commit_log.len())
            .map(|i| record.after(i))
            .collect::<footprint_rs::Result<Vec<_>>>()?;
        println!("{}", json!(points));
        return Ok(());
    }

    if request.get("kind").is_some_and(|kind| kind != "approval") {
        return resume::run(request, lines);
    }

    let n = request["input"].as_i64().ok_or("missing input")?;
    let flow = Flow::new()
        .stage("seed", move |s| {
            SEED.fetch_add(1, SeqCst);
            s.set("n", n)
        })
        .pausable(
            "ask",
            |s| {
                ASK.fetch_add(1, SeqCst);
                Ok(Some(json!({"n":s.integer("n")?})))
            },
            |s, v| {
                RESUME.fetch_add(1, SeqCst);
                s.set("answer", v.clone())
            },
        );
    let mut executor = flow.executor(Options::default());
    let calls = || [SEED.load(SeqCst), ASK.load(SeqCst), RESUME.load(SeqCst)];
    let (save, action) = if let Some(raw) = request.get("save") {
        (serde_json::from_value(raw.clone())?, request)
    } else {
        let Outcome::Paused(checkpoint) = executor.run()? else {
            return Err("expected pause".into());
        };
        println!(
            "{}",
            json!({"prompt":checkpoint.pause_data,"calls":calls(),"save":checkpoint})
        );
        io::stdout().flush()?;
        let Some(line) = lines.next() else {
            return Ok(());
        };
        (checkpoint, serde_json::from_str(&line?)?)
    };
    let answer = action.get("answer").ok_or("missing answer")?.clone();
    let run = executor.resume(save, answer)?.complete()?;
    println!(
        "{}",
        json!({"state":run.state,"record":run.record,"terminal":"complete","calls":calls()})
    );
    Ok(())
}
