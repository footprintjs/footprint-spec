import Footprint
import Foundation
import os

private enum ProbeError: Error { case failure, badInput }
private struct Counts: Encodable, Sendable {
  var seed = 0, answered = 0, refused = 0, sibling = 0, failed = 0, join = 0
  var attempted = false
  var followup = 0
  enum CodingKeys: String, CodingKey { case seed, answered, refused, sibling, failed, join, followup }
}
private typealias Counter = OSAllocatedUnfairLock<Counts>
private struct Response: Encodable {
  let terminal: String
  let calls: Counts
  var state: State?
  var record: Record?
  var children: [String: Run]?
  var coverage: String?
  var prompt: Value?
  var save: Data?
  var attempted: Bool?
  var closed: Bool?
  var held: Bool?
  var waitID: UUID?
  var previous: UUID?
  var runID: UUID?
  var segment: Bool?
}

private func chart(_ kind: String, _ policy: ForkPolicy, _ calls: Counter) -> Flow {
  let start = Flow().stage("seed") {
    calls.withLock { $0.seed += 1 }
    try $0.set("n", 1)
  }
  @Sendable func fail(_ scope: inout Scope) throws {
    try scope.set("partial", 1)
    calls.withLock { $0.failed += 1 }
    throw ProbeError.failure
  }
  @Sendable func review(_ flow: Flow, _ key: String) -> Flow {
    flow.question(key) { _ in
      "review"
    } receive: { scope, value in
      if value == "invalid" {
        try scope.set("discard", true)
        calls.withLock { $0.refused += 1 }
        return .refuse("invalid")
      }
      calls.withLock { $0.answered += 1 }
      try scope.set(key, value)
      if kind == "resumed" { try fail(&scope) }
      return .accept
    }
  }
  let (started, signal) = AsyncStream<Void>.makeStream()
  let other = Stage("b") { scope in
    calls.withLock { $0.sibling += 1 }
    if kind == "late" {
      signal.finish()
      while !Task.isCancelled { await Task.yield() }
      calls.withLock { $0.attempted = true }
      try scope.set("late", true)
    } else {
      try scope.set("ok", true)
    }
  }
  let body: Flow
  if kind == "questions" {
    body = review(review(start, "first"), "second")
  } else if kind == "chain" {
    let first = Flow().stage("a") { scope in
      for await _ in started {}
      try fail(&scope)
    }
    let sibling = Flow().stage("hold") { _ in
      calls.withLock { $0.sibling += 1 }
      signal.finish()
      if policy == .failFast {
        while !Task.isCancelled { await Task.yield() }
      }
    }.stage("followup") { _ in calls.withLock { $0.followup += 1 } }
    body = start.fork(flows: [("a", first), ("b", sibling)], policy: policy)
  } else if kind == "resumed" {
    body = start.fork(
      flows: [("a", review(Flow(), "answer")), ("b", Flow().then(other))],
      policy: policy)
  } else {
    let first = Stage("a") { scope in
      if kind == "late" { for await _ in started {} }
      try fail(&scope)
    }
    body = start.fork([first, other], policy: policy)
  }
  return body.stage("join") {
    calls.withLock { $0.join += 1 }
    try $0.set("joined", true)
  }
}

@main private enum Probe {
  static func read() throws -> State? {
    guard let line = readLine() else { return nil }
    return try JSONDecoder().decode(State.self, from: Data(line.utf8))
  }
  static func emit(_ response: Response) throws {
    var bytes = try JSONEncoder().encode(response)
    bytes.append(10)
    FileHandle.standardOutput.write(bytes)
  }
  static func main() async throws {
    guard let request = try read(), case .string(let kind)? = request["kind"] else {
      throw ProbeError.badInput
    }
    let calls = Counter(initialState: Counts())
    let flow = chart(kind, request["policy"] == "best-effort" ? .bestEffort : .failFast, calls)
    let session: FlowSession
    if case .string(let raw)? = request["save"], let data = Data(base64Encoded: raw) {
      session = try flow.restore(data, revision: "1")
    } else {
      session = flow.session(revision: "1")
    }
    let coverage = request["save"] == nil ? "full" : "since-restore"
    var answer = request["answer"]
    var outcome = try await session.start()
    while case .waiting(let wait) = outcome {
      if wait.refusal != nil {
        let history = wait.history
        try emit(
          Response(
            terminal: "refused", calls: calls.withLock { $0 }, state: history?.state,
            record: history?.record, children: history?.children,
            coverage: history == nil ? nil : coverage, save: wait.checkpoint))
        return
      }
      if answer == nil {
        guard let history = wait.history else { throw ProbeError.badInput }
        try emit(
          Response(
            terminal: "paused", calls: calls.withLock { $0 }, state: history.state,
            record: history.record, children: history.children, coverage: coverage,
            prompt: wait.prompt,
            save: wait.checkpoint, waitID: wait.id, previous: wait.previousWaitID,
            runID: wait.runID, segment: true))
        guard let reply = try read() else { return }
        answer = reply["answer"]
      }
      guard let value = answer else { throw ProbeError.badInput }
      answer = nil
      outcome = try await session.resume(waitID: wait.id, answer: value)
    }
    let run: Run
    let terminal: String
    switch outcome {
    case .completed(let result, _):
      run = result
      terminal = "complete"
    case .failed(let failure):
      guard case ProbeError.failure = failure.cause, failure.stageID == "a" else {
        throw failure.cause
      }
      run = failure.partialRun
      terminal = "failed"
    case .waiting: throw ProbeError.badInput
    }
    let counts = calls.withLock { $0 }
    let late = kind == "late"
    let stopping = kind == "chain" && request["policy"] == "fail-fast"
    try emit(
      Response(
        terminal: terminal, calls: counts, state: run.state, record: run.record,
        children: run.children, coverage: coverage, attempted: late ? counts.attempted : nil,
        closed: late
          ? counts.attempted && run.state["joined"] == nil
            && !run.record.commitLog.contains {
              $0.runtimeStageId.hasPrefix("b#")
            } : (stopping ? counts.followup == 0 : nil),
        held: kind == "chain" ? counts.sibling == 1 : nil))
  }
}
