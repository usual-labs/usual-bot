import Testing

/// Checks `done` on the main actor between short sleeps until it holds, running `step` (a
/// layout, say) before each check. It has no count and no deadline of its own: a number of
/// tries around a sleep is a deadline in disguise, and a busy runner's main thread can take
/// minutes. A hang ends at the suite's `.timeLimit`, which cancels the sleep; the issue then
/// says what was awaited.
@MainActor func poll(
    _ what: String, every interval: Duration = .milliseconds(5), sourceLocation: SourceLocation = #_sourceLocation,
    step: () -> Void = {}, until done: () -> Bool
) async throws {
    while true {
        step()
        if done() { return }
        do {
            // sleep-ok: the poll; what's awaited runs on the main queue between checks.
            try await Task.sleep(for: interval)
        } catch {
            Issue.record("Stopped waiting for \(what)", sourceLocation: sourceLocation)
            throw error
        }
    }
}
