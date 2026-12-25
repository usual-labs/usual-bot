import Testing

/// Files a wait has run into its test's time limit in.
@MainActor private var hungIn: Set<String> = []

/// Checks `done` on the main actor between short sleeps until it holds, running `step` (a
/// layout, say) before each check. It has no count and no deadline of its own: a number of
/// tries around a sleep is a deadline in disguise, and a busy runner's main thread can take
/// minutes. A hang ends at the test's `.timeLimit`, which cancels the sleep; the issue says
/// what was awaited.
///
/// A suite's time limit is each test's, so a regression that stalls every wait would cost it a
/// limit per test, past the CI job's 45 minutes. Once a wait in a file has hung, the file's
/// later waits check once and fail, each a named failure: a hang costs a suite one limit.
///
/// The suites that poll use 6 minutes: a test's time counts from when its suite started, behind
/// every other test on the main thread, and the slowest has taken about 4 minutes on a starved
/// runner. A hang then ends UsualUI's run in about 6 minutes more than usual (12 for
/// `WidgetGestureTests`' two serialized waits, which don't poll), well inside the job's 45.
@MainActor func poll(
    _ what: String, every interval: Duration = .milliseconds(5), sourceLocation: SourceLocation = #_sourceLocation,
    step: () -> Void = {}, seen: () -> String = { "" }, until done: () -> Bool
) async throws {
    let file = sourceLocation.fileID
    while true {
        step()
        if done() { return }
        if hungIn.contains(file) {
            Issue.record("Not waiting for \(what): an earlier wait in this file hung", sourceLocation: sourceLocation)
            throw CancellationError()
        }
        do {
            // sleep-ok: the poll; what's awaited runs on the main queue between checks.
            try await Task.sleep(for: interval)
        } catch {
            hungIn.insert(file)
            Issue.record("Stopped waiting for \(what)\(said(seen()))", sourceLocation: sourceLocation)
            throw error
        }
    }
}

/// `poll` for a wait whose steps are themselves waits (a scroll, then frames): takes `step` until
/// `done`, with no count of its own. A step must sleep, so the main queue runs, and let the sleep
/// throw: then the test's time limit ends the walk, and the issue says what it saw then.
@MainActor func walk(
    _ what: String, sourceLocation: SourceLocation = #_sourceLocation, seen: () -> String = { "" },
    until done: () -> Bool, step: () async throws -> Void
) async throws {
    let file = sourceLocation.fileID
    while !done() {
        if hungIn.contains(file) {
            Issue.record("Not walking to \(what): an earlier wait in this file hung", sourceLocation: sourceLocation)
            throw CancellationError()
        }
        do {
            try await step()
        } catch {
            hungIn.insert(file)
            Issue.record("Stopped walking to \(what)\(said(seen()))", sourceLocation: sourceLocation)
            throw error
        }
    }
}

private func said(_ seen: String) -> String { seen.isEmpty ? "" : "; saw \(seen)" }
