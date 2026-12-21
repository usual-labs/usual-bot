import Foundation
import Synchronization
import Testing

@testable import HermesKit

struct JSONRPCChannelTests {
    private func makeChannel() async -> (JSONRPCChannel, FakeSocket) {
        let socket = FakeSocket()
        let channel = JSONRPCChannel(socket: socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return (channel, socket)
    }

    @Test func readyReportsTheDialect() async throws {
        let (channel, socket) = await makeChannel()
        socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"replay_epoch":"e1","session_authority":true}}}"#
        )
        let ready = try await channel.waitUntilReady()
        #expect(ready == GatewayReady(dialect: .canonical, replayEpoch: "e1"))
    }

    @Test func readyWithoutAuthorityIsLegacy() async throws {
        let (channel, socket) = await makeChannel()
        socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"replay_epoch":3}}}"#)
        #expect(try await channel.waitUntilReady().dialect == .legacy)
    }

    @Test func callMatchesReplyByID() async throws {
        let (channel, socket) = await makeChannel()
        async let result = channel.call("profiles.list", params: ["include_sessions": true])
        try await waitUntil { socket.sent.count == 1 }

        let request = socket.sent[0]
        #expect(request["method"] == "profiles.list")
        #expect(request["params"] == ["include_sessions": true])
        #expect(request["jsonrpc"] == "2.0")
        let id = try #require(request["id"]?.intValue)
        socket.deliver(#"{"jsonrpc":"2.0","id":\#(id),"result":{"profiles":[]}}"#)

        #expect(try await result == ["profiles": .array([])])
    }

    @Test func anAnsweredCallStopsWaitingForItsTimeout() async throws {
        let (channel, socket) = await makeChannel()
        async let result = channel.call("profiles.list")
        try await waitUntil { socket.sent.count == 1 }
        #expect(await channel.timeouts.count == 1)
        let id = try #require(socket.sent[0]["id"]?.intValue)
        socket.deliver(#"{"jsonrpc":"2.0","id":\#(id),"result":{}}"#)
        _ = try await result
        #expect(await channel.timeouts.isEmpty)
    }

    @Test func rpcErrorThrows() async throws {
        let (channel, socket) = await makeChannel()
        async let result = channel.call("session.list")
        try await waitUntil { socket.sent.count == 1 }
        let id = try #require(socket.sent[0]["id"]?.intValue)
        socket.deliver(#"{"jsonrpc":"2.0","id":\#(id),"error":{"code":4001,"message":"invalid_params"}}"#)

        do {
            _ = try await result
            Issue.record("Expected an error")
        } catch {
            #expect(error as? GatewayError == .rpc(code: 4001, message: "invalid_params"))
        }
    }

    @Test func eventsAreStreamed() async throws {
        let (channel, socket) = await makeChannel()
        socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"message.delta","session_id":"s1","seq":7,"payload":{"text":"Hi"}}}"#
        )
        var iterator = channel.events.makeAsyncIterator()
        let event = await iterator.next()
        #expect(event == GatewayEvent(type: "message.delta", sessionID: "s1", seq: 7, payload: ["text": "Hi"]))
    }

    @Test func closedSocketFailsPendingCalls() async throws {
        let (channel, socket) = await makeChannel()
        async let result = channel.call("profiles.list")
        try await waitUntil { socket.sent.count == 1 }
        socket.close()
        do {
            _ = try await result
            Issue.record("Expected an error")
        } catch {
            #expect(error as? GatewayError == .disconnected)
        }
        await #expect(throws: GatewayError.disconnected) { try await channel.call("profiles.list") }
    }

    @Test func aQuietSocketIsPinged() async throws {
        let socket = FakeSocket()
        // A limit no test outlasts. With a short one, a busy machine that runs the first heartbeat
        // late closes the socket before it pings.
        let channel = JSONRPCChannel(socket: socket, heartbeatInterval: .milliseconds(20), silenceLimit: .seconds(3600))
        await channel.start()
        try await waitUntil { socket.sent.contains { $0["method"] == "gateway.ping" } }
        #expect(await channel.isOpen)
        await channel.close()
    }

    @Test func silentSocketIsClosedAfterTheLimit() async throws {
        let socket = FakeSocket()
        let channel = JSONRPCChannel(
            socket: socket, heartbeatInterval: .milliseconds(20), silenceLimit: .milliseconds(100))
        await channel.start()
        // Nothing answers, so the channel closes the socket once the silence limit passes.
        try await waitUntil { socket.isClosed }
        await #expect(throws: GatewayError.timedOut) { try await channel.call("profiles.list") }
    }

    /// A canonical channel that probes after `probeAfter` of silence, and never heartbeats in a test.
    private func canonicalChannel(
        probeAfter: Duration, busyPingLimit: Duration = .milliseconds(50)
    ) async throws -> (JSONRPCChannel, FakeSocket) {
        let socket = FakeSocket()
        let channel = JSONRPCChannel(
            socket: socket, silenceLimit: .seconds(3600), probeAfter: probeAfter, busyPingLimit: busyPingLimit)
        await channel.start()
        socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"session_authority":true}}}"#
        )
        _ = try await channel.waitUntilReady()
        return (channel, socket)
    }

    @Test func aCallThatHearsNothingClosesASocketThatDoesntAnswerAPing() async throws {
        let (channel, socket) = try await canonicalChannel(probeAfter: .milliseconds(50))
        async let reply = channel.call("profiles.list")
        try await waitUntil { socket.sent.contains { $0["method"] == "gateway.ping" } }
        try await waitUntil { socket.isClosed }
        do {
            _ = try await reply
            Issue.record("Expected an error")
        } catch {
            #expect(error as? GatewayError == .timedOut)
        }
    }

    @Test func aSlowCallOnASocketThatAnswersAPingStaysOpen() async throws {
        // The ping has as long as it needs: with 50 ms, an answer this test sent a moment late
        // timed out first, and the socket closed as it should have.
        let (channel, socket) = try await canonicalChannel(probeAfter: .milliseconds(50), busyPingLimit: .seconds(3600))
        async let reply = channel.call("profiles.list")
        try await waitUntil { socket.sent.contains { $0["method"] == "gateway.ping" } }
        let ping = try #require(socket.sent.first { $0["method"] == "gateway.ping" })
        try socket.deliver(["jsonrpc": "2.0", "id": ping["id"] ?? .null, "result": ["ok": true]])
        // A probe that wrongly closes the socket does so before it ends.
        for _ in 0..<1000 where await channel.isProbing {
            // sleep-ok: polls until the probe has read the answer, as `waitUntil` does
            try await Task.sleep(for: .milliseconds(5))
        }
        #expect(await !channel.isProbing)
        #expect(await channel.isOpen)
        let call = try #require(socket.sent.first { $0["method"] == "profiles.list" })
        try socket.deliver(["jsonrpc": "2.0", "id": call["id"] ?? .null, "result": ["profiles": []]])
        let profiles = try await reply
        #expect(profiles["profiles"] == [])
    }

    @Test func aPingBehindABusyCallGetsLongerThanAProbe() async throws {
        let (channel, socket) = try await canonicalChannel(probeAfter: .milliseconds(50), busyPingLimit: .seconds(3600))
        async let reply = channel.call("profiles.list")
        try await waitUntil { socket.sent.contains { $0["method"] == "gateway.ping" } }
        // sleep-ok: well past probeAfter, which used to be the ping's limit too
        try await Task.sleep(for: .milliseconds(200))
        #expect(await channel.isOpen)
        let call = try #require(socket.sent.first { $0["method"] == "profiles.list" })
        try socket.deliver(["jsonrpc": "2.0", "id": call["id"] ?? .null, "result": ["profiles": []]])
        let profiles = try await reply
        #expect(profiles["profiles"] == [])
    }

    @Test func aProbeAfterTheNetworkMovedClosesADeadSocket() async throws {
        // The long busy limit doesn't apply: a probe after a move uses `probeAfter`.
        let (channel, socket) = try await canonicalChannel(probeAfter: .milliseconds(50), busyPingLimit: .seconds(3600))
        await channel.probe()
        try await waitUntil { socket.isClosed }
        #expect(socket.sent.map(\.["method"]) == ["gateway.ping"])
    }

    @Test func backoffDoublesToACap() {
        #expect(Backoff.delay(attempt: 0, jitter: 1) == .milliseconds(300))
        #expect(Backoff.delay(attempt: 1, jitter: 1) == .milliseconds(600))
        #expect(Backoff.delay(attempt: 5, jitter: 1) == .milliseconds(9_600))
        #expect(Backoff.delay(attempt: 6, jitter: 1) == .milliseconds(15_000))
        #expect(Backoff.delay(attempt: 99, jitter: 1) == .milliseconds(15_000))
        // Cut to a random share, so lost phones don't all come back at once.
        #expect(Backoff.delay(attempt: 6, jitter: 0.5) == .milliseconds(7_500))
    }
}

/// Polls a main-actor `condition` until it holds, failing after five seconds. A wait that gives up
/// names its line and what `seen` says then, so a CI log says which wait it was.
@MainActor
func waitUntilOnMain(
    seen: @MainActor () -> String = { "" }, sourceLocation: SourceLocation = #_sourceLocation,
    _ condition: @escaping @MainActor () -> Bool
) async throws {
    for _ in 0..<waitPolls {
        if condition() { return }
        // sleep-ok: the poll behind every wait in these tests
        try await Task.sleep(for: .milliseconds(5))
    }
    throw WaitTimedOut(at: sourceLocation, seen: seen())
}

/// Polls `condition` until it holds, failing after five seconds of the main actor's turns.
///
/// What a test waits for here is mostly started on the main actor (a chat sending its request, a
/// read's task), and a full run queues seconds of other tests' work there: more than 25 s at once
/// on a busy Mac. So the limit counts turns the main actor gave, as `waitUntilOnMain` does, while
/// the condition is still checked off it, every 5 ms, for tests that must answer quickly.
func waitUntil(
    seen: @Sendable () -> String = { "" }, sourceLocation: SourceLocation = #_sourceLocation,
    _ condition: @escaping @Sendable () -> Bool
) async throws {
    let turns = MainTurns()
    let counting = Task { @MainActor in
        while !Task.isCancelled {
            turns.count.withLock { $0 += 1 }
            // sleep-ok: a turn of the main actor every poll, which is what the limit counts
            try? await Task.sleep(for: .milliseconds(5))
        }
    }
    defer { counting.cancel() }
    while turns.count.withLock({ $0 }) < waitPolls {
        if condition() { return }
        // sleep-ok: the poll behind every wait in these tests
        try await Task.sleep(for: .milliseconds(5))
    }
    if condition() { return }
    throw WaitTimedOut(at: sourceLocation, seen: seen())
}

private final class MainTurns: Sendable {
    let count = Mutex(0)
}

/// Five seconds of polls. A second wasn't enough with every suite running at once on a busy Mac.
private let waitPolls = 1000

/// Thrown, not just recorded: a test that went on past a wait indexed requests that never came
/// (`ScriptedGateway.answer`) and crashed the whole run.
struct WaitTimedOut: Error, CustomStringConvertible {
    var at: SourceLocation
    var seen = ""
    var description: String {
        "Condition never became true at \(at.fileName):\(at.line)" + (seen.isEmpty ? "" : ". Then: \(seen)")
    }
}
