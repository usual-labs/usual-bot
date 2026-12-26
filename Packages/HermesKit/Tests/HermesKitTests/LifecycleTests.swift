import Foundation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct LifecycleTests {
    /// A signed-in model whose sockets the test can count.
    private func makeModel() throws -> (AppModel, SocketLog) {
        let store = MemoryTokenStore()
        try store.save(
            TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let http = ScriptedHTTP { _ in (200, #"{"ticket":"t1"}"#) }
        let sockets = SocketLog()
        let model = AppModel(
            tokenStore: store, http: http, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in
                let socket = FakeSocket()
                sockets.dialled.withLock { $0 += 1 }
                return socket
            })
        return (model, sockets)
    }

    private func waitForSockets(_ count: Int, in sockets: SocketLog) async {
        for _ in 0..<200 where sockets.count < count {
            // sleep-ok: the poll behind waiting for a socket
            try? await Task.sleep(for: .milliseconds(10))
        }
    }

    @Test func aCheckInConnectsForAMomentThenLetsGo() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        // Ended once it has dialled, not by a time limit: a busy machine can pass a short limit
        // before it dials, and the check-in then cancels the link with no socket.
        let checkIn = Task { await model.checkIn(within: .seconds(60)) }
        await waitForSockets(1, in: sockets)
        checkIn.cancel()
        await checkIn.value
        #expect(sockets.count == 1)
        #expect(model.linkTask == nil)
        #expect(!model.isCheckingIn)
    }

    @Test func aCheckInLeavesTheLinkUpIfYouCameBack() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        let checkIn = Task { await model.checkIn(within: .milliseconds(100)) }
        await waitForSockets(1, in: sockets)
        model.setForeground(true)
        await checkIn.value
        #expect(model.linkTask != nil)
    }

    @Test func tappingANotificationThatWokeTheAppKeepsItsLink() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        await model.warmUp("ada", on: nil, within: .milliseconds(100))
        // The time limit can pass before a busy machine dials.
        await waitForSockets(1, in: sockets)
        #expect(sockets.count == 1)
        #expect(model.linkTask != nil)

        model.setForeground(true)
        #expect(model.linkTask != nil)
        #expect(!model.isCheckingIn)
        #expect(!model.endWarmUp())
        // sleep-ok: no second socket should come, so there is no event to wait for
        try await Task.sleep(for: .milliseconds(100))
        #expect(sockets.count == 1)
    }

    @Test func aWakeNobodyTappedLetsGo() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        await model.warmUp("ada", on: nil, within: .milliseconds(100))
        // Letting go before the link dials would cancel it, and no socket would come.
        await waitForSockets(1, in: sockets)
        #expect(model.endWarmUp())
        #expect(model.linkTask == nil)
        #expect(!model.isCheckingIn)
        #expect(sockets.count == 1)
    }

    @Test func anotherGatewaysNotificationWaitsForTheTap() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        await model.warmUp("ada", on: "elsewhere", within: .milliseconds(100))
        #expect(sockets.count == 0)
        #expect(!model.endWarmUp())
    }

    @Test func theChatOpenWhenYouLeftIsntReadWhileYoureAway() throws {
        let (model, _) = try makeModel()
        let ada = Contact(id: "ada", name: "Ada")
        model.visibleContactID = "ada"
        #expect(model.thread(for: ada).isVisible)

        model.setForeground(false)
        #expect(!model.thread(for: ada).isVisible)
        // Made while away, say as a notification loads it.
        #expect(!model.thread(for: Contact(id: "bo", name: "Bo")).isVisible)
        model.visibleContactID = "bo"
        #expect(!model.thread(for: Contact(id: "bo", name: "Bo")).isVisible)

        model.setForeground(true)
        #expect(model.thread(for: Contact(id: "bo", name: "Bo")).isVisible)
    }

    @Test func launchShowsTheSplashUntilTheSavedSignInIsRead() async throws {
        let (model, _) = try makeModel()
        #expect(model.isRestoring)
        model.setForeground(false)
        await model.restore()
        #expect(!model.isRestoring)
        #expect(model.session == .signedIn(testGateway))

        // A saved address without a sign-in ends on the connect screen.
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let empty = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (500, "") }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)))
        #expect(empty.isRestoring)
        await empty.restore()
        #expect(!empty.isRestoring)
        #expect(empty.session == .signedOut)
    }

    @Test func backgroundKeepsTheSocketClosedUntilTheAppReturns() async throws {
        let (model, sockets) = try makeModel()
        model.setForeground(false)
        await model.restore()
        // sleep-ok: nothing should happen, so there is no event to wait for
        try await Task.sleep(for: .milliseconds(200))
        #expect(sockets.count == 0)

        model.setForeground(true)
        await waitForSockets(1, in: sockets)
        #expect(sockets.count == 1)
    }

    @Test func aCallKeepsTheLinkInTheBackgroundUntilItEnds() async throws {
        let (model, sockets) = try makeModel()
        await model.restore()
        await waitForSockets(1, in: sockets)
        model.beginCall()
        #expect(model.callsRunning == 1)
        model.setForeground(false)
        #expect(model.linkTask != nil)
        #expect(!model.isForeground)
        model.beginCall()
        #expect(model.callsRunning == 2)
        #expect(!model.endCall())
        #expect(model.callsRunning == 1)
        #expect(model.linkTask != nil)
        var released = false
        model.callHoldEnded = { released = true }
        #expect(model.endCall())
        #expect(model.callsRunning == 0)
        #expect(released)
        // Once the call has ended, going to the background closes the link as before.
        model.setForeground(true)
        model.setForeground(false)
        #expect(model.linkTask == nil)
    }

    @Test func returningFromTheBackgroundDialsAgain() async throws {
        let (model, sockets) = try makeModel()
        await model.restore()
        await waitForSockets(1, in: sockets)

        model.setForeground(false)
        model.setForeground(true)
        await waitForSockets(2, in: sockets)
        #expect(sockets.count == 2)
        #expect(model.session == .signedIn(testGateway))
    }
}

/// How many sockets the model dialled.
private final class SocketLog: Sendable {
    let dialled = Mutex(0)
    var count: Int { dialled.withLock { $0 } }
}
