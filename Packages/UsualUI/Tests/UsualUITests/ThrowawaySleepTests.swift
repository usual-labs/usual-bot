import Testing

// Throwaway: proves the checks job fails a sleep without a reason. Removed in the next commit.
@Test func throwawaySleep() async throws {
    try await Task.sleep(for: .milliseconds(1))
}
