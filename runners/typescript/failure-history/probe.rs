//! Read one current reply per line. No expected values enter this worker.
use footprint_rs::{Error, FailureKind, FailurePolicy, Flow, Mapping, Options, Outcome, Scope, Stage};
use serde_json::{Value, json};
use std::io::{self, Write};
use std::sync::{Arc, Mutex, atomic::{AtomicUsize, Ordering::SeqCst}, mpsc::channel};
use std::time::Duration;

static SEED: AtomicUsize = AtomicUsize::new(0);
static SIBLING: AtomicUsize = AtomicUsize::new(0);
static ANSWERED: AtomicUsize = AtomicUsize::new(0);
static REFUSED: AtomicUsize = AtomicUsize::new(0);
static FAILED: AtomicUsize = AtomicUsize::new(0);
static FOLLOWUP: AtomicUsize = AtomicUsize::new(0);
static JOIN: AtomicUsize = AtomicUsize::new(0);

fn calls() -> Value {
    json!({"seed":SEED.load(SeqCst), "sibling":SIBLING.load(SeqCst),
           "answered":ANSWERED.load(SeqCst),"failed":FAILED.load(SeqCst),
           "refused":REFUSED.load(SeqCst),"followup":FOLLOWUP.load(SeqCst),"join":JOIN.load(SeqCst)})
}

fn ask(s: &mut Scope<'_>, key: &str) -> footprint_rs::Result<()> {
    let answer = s.interrupt("review")?;
    if answer == "invalid" {
        s.set("discard", true)?;
        REFUSED.fetch_add(1,SeqCst);
        return Err(s.refuse_answer("invalid"));
    }
    ANSWERED.fetch_add(1,SeqCst);
    s.set(key,answer)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut lines = io::stdin().lines();
    let input: Value = serde_json::from_str(&lines.next().ok_or("input")??)?;
    let policy = match input["policy"].as_str() {
        Some("fail-fast") => FailurePolicy::FailFast,
        Some("best-effort") => FailurePolicy::BestEffort,
        _ => return Err("unknown policy".into()),
    };
    let late = input["kind"] == "late";
    let chain = input["kind"] == "chain";
    let stopping = chain && policy == FailurePolicy::FailFast;
    let resumed = input["kind"] == "resumed";
    let (ready, start) = channel();
    let (release, held) = channel();
    let (tell, done) = channel();
    let (start, held) = (Mutex::new(start), Arc::new(Mutex::new(held)));
    let watchdog = Duration::from_secs(5);
    let seed = Flow::new().stage("seed", |s| {
        SEED.fetch_add(1,SeqCst);
        s.set("n",1)
    });
    let flow = if input["kind"] == "questions" {
        seed.stage("first",|s| ask(s,"first")).stage("second",|s| ask(s,"second"))
    } else {
        seed.fork_with(vec![
            Stage::new("a",move |s| {
                if late || chain { start.lock().unwrap().recv_timeout(watchdog).unwrap(); }
                if resumed { ask(s,"answer")?; }
                s.set("partial",1)?;
                FAILED.fetch_add(1,SeqCst);
                Err(Error("deliberate failure".into()))
            }),
            Stage::new("b",move |s| {
                if chain {
                    let (ready, held) = (ready.clone(), Arc::clone(&held));
                    let child = Flow::new().stage("hold", move |_| {
                        SIBLING.fetch_add(1,SeqCst);
                        ready.send(()).unwrap();
                        if stopping { held.lock().unwrap().recv_timeout(watchdog).unwrap(); }
                        Ok(())
                    }).stage("followup", |_| {
                        FOLLOWUP.fetch_add(1,SeqCst);
                        Ok(())
                    });
                    let result = s.mount("child", &child, &Mapping::default());
                    if stopping {
                        // Observe the mount returning before sampling follow-up calls.
                        tell.send(result.as_ref().err().map(|e| e.kind()) == Some(FailureKind::BranchStopped)).unwrap();
                    }
                    return result;
                }
                SIBLING.fetch_add(1,SeqCst);
                if !late {return s.set("ok",true);}
                ready.send(()).unwrap();
                held.lock().unwrap().recv_timeout(watchdog).unwrap();
                let result = s.set("late",true);
                tell.send(result.is_err()).unwrap();
                result
            })
        ],policy)
    };
    let chart = flow.stage("join",|s| {
        JOIN.fetch_add(1,SeqCst);
        s.set("joined",true)
    });
    let mut executor = chart.executor(Options {max_concurrency:2,..Options::default()});
    let mut outcome = if let Some(save) = input.get("save") {
        executor.resume(serde_json::from_value(save.clone())?,input["answer"].clone())
    } else { executor.run() };
    loop {
        let mut row = match outcome {
            Ok(Outcome::Complete(_)) => json!({"terminal":"complete"}),
            Ok(Outcome::Paused(ref save)) => json!({
                "terminal":"paused","prompt":save.pause_data,"save":save
            }),
            Err(ref e) if e.kind()==FailureKind::AnswerRefused && e.0=="invalid" => {
                let wait = executor.snapshot().ok_or("missing prior wait")?;
                println!("{}", json!({
                    "terminal":"refused", "save":executor.checkpoint(), "calls":calls(),
                    "state":wait.state, "record":wait.record, "children":wait.children, "coverage":"full"
                }));
                return Ok(());
            }
            Err(ref e) if e.0=="deliberate failure" => json!({"terminal":"failed"}),
            Err(e) => return Err(e.into()),
        };
        let run = executor.snapshot().ok_or("missing snapshot")?;
        row["state"]=json!(run.state);
        row["record"]=json!(run.record);
        row["coverage"]=json!("full");
        if chain {
            row["held"]=json!(SIBLING.load(SeqCst)==1);
        }
        row["children"]=json!(run.children);
        if late || stopping {
            release.send(())?;
            let rejected=done.recv_timeout(watchdog)?;
            if late { row["attempted"]=json!(true); }
            let after = executor.snapshot().ok_or("missing closed snapshot")?;
            row["closed"]=json!(rejected && row["record"]==json!(after.record)
                && row["state"]==json!(after.state) && row["children"]==json!(after.children));
        }
        row["calls"]=calls();
        println!("{row}");
        io::stdout().flush()?;
        if row["terminal"]!="paused" {break;}
        let Some(request) = lines.next() else {break;};
        let reply:Value=serde_json::from_str(&request?)?;
        outcome=executor.resume(serde_json::from_value(row["save"].take())?,
            reply.get("answer").ok_or("missing answer")?.clone());
    }
    Ok(())
}
