import Foundation
import Observation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct DraftsTests {
    private func directory() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "usualbot-drafts-\(UUID().uuidString)")
    }

    private func model(drafts directory: URL? = nil) -> AppModel {
        AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            draftsDirectory: directory, makeSocket: { _ in FakeSocket() })
    }

    /// A chat opening at its NEW line asks whether you typed since: typing and deleting counts.
    @Test func editsAreCountedEvenBackToTheSameWords() {
        let drafts = Drafts()
        #expect(drafts.edits(of: "scribe") == 0)
        drafts["scribe"] = "h"
        drafts["scribe"] = ""
        #expect(drafts["scribe"] == "")
        #expect(drafts.edits(of: "scribe") == 2)
        // The same words again aren't an edit, and another chat's are its own.
        drafts["scribe"] = ""
        #expect(drafts.edits(of: "scribe") == 2)
        #expect(drafts.edits(of: "atlas") == 0)
    }

    @Test func eachChatKeepsItsOwnDraftAcrossLaunches() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        drafts["forge"] = "Ship it on"
        drafts["room:team"] = "@atlas what do you"
        #expect(drafts["forge"] == "Ship it on")
        #expect(drafts["scribe"].isEmpty)
        drafts.save()

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched["forge"] == "Ship it on")
        #expect(relaunched["room:team"] == "@atlas what do you")

        // Another gateway's chats have their own, in a file that doesn't spell the address out.
        let elsewhere = Drafts(directory: directory)
        elsewhere.load(for: try GatewayAddress(parsing: "10.0.0.1:9119"))
        #expect(elsewhere["forge"].isEmpty)
        let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
        #expect(files.count == 1 && !files[0].contains("100.101"))
    }

    @Test func repliesWaitingAboveTheBoxAreKeptWithTheDraft() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        let quote = DraftQuote(
            author: "Forge", excerpt: "X ads setup", mention: nil, lines: ["X ads setup"], note: "hello")
        // A reply with nothing typed in the box is a draft on its own.
        drafts[quotes: "forge"] = [quote]
        #expect(drafts["forge"].isEmpty)
        drafts.save()

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched[quotes: "forge"] == [quote])
        #expect(relaunched[quotes: "scribe"].isEmpty)

        relaunched[quotes: "forge"] = []
        relaunched.save()
        #expect((try? FileManager.default.contentsOfDirectory(atPath: directory.path))?.isEmpty != false)
    }

    @Test func draftsWrittenBeforeRepliesWereKeptStillLoad() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(["forge": "Ship it"]).write(to: directory.appending(path: testGateway.fileName))

        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        #expect(drafts["forge"] == "Ship it")
    }

    @Test func sendingOrClearingTheBoxRemovesTheDraft() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        drafts["forge"] = "Ship it"
        drafts["atlas"] = " \n"
        drafts.save()
        drafts["forge"] = ""
        drafts.save()

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched["forge"].isEmpty)
        // Spaces alone aren't kept, and with nothing to keep there is no file.
        #expect(relaunched["atlas"].isEmpty)
        #expect((try? FileManager.default.contentsOfDirectory(atPath: directory.path))?.isEmpty != false)
    }

    @Test func theAppReadsItsDraftsWhenItRestoresTheSignIn() async throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let written = Drafts(directory: directory)
        written.load(for: testGateway)
        written["forge"] = "Ship it"
        written.save()

        let store = MemoryTokenStore()
        try store.save(
            TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let model = AppModel(
            tokenStore: store, http: ScriptedHTTP { _ in (200, "{}") }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            draftsDirectory: directory, makeSocket: { _ in FakeSocket() })
        // In the background, so nothing connects.
        model.setForeground(false)
        await model.restore()

        #expect(model.drafts["forge"] == "Ship it")
    }

    @Test func signingOutDeletesDrafts() async throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let model = model(drafts: directory)
        model.drafts.load(for: testGateway)
        model.drafts["forge"] = "Ship it"
        model.drafts.save()

        model.signOut()

        #expect(model.drafts["forge"].isEmpty)
        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched["forge"].isEmpty)
    }

    @Test func aDraftFollowsARenamedBotAndGoesWithADeletedOne() throws {
        let model = model()
        model.drafts["scout"] = "Find the"
        model.drafts["ops"] = "Restart"
        let quote = DraftQuote(author: "Scout", excerpt: "Found it", mention: nil, lines: ["Found it"], note: "")
        model.drafts[quotes: "scout"] = [quote]
        model.drafts[quotes: "ops"] = [quote]

        model.moveAgent(from: "scout", to: "finder")
        model.forgetAgent("ops")

        #expect(model.drafts["finder"] == "Find the")
        #expect(model.drafts["scout"].isEmpty)
        #expect(model.drafts["ops"].isEmpty)
        #expect(model.drafts[quotes: "finder"] == [quote])
        #expect(model.drafts[quotes: "scout"].isEmpty)
        #expect(model.drafts[quotes: "ops"].isEmpty)
    }

    @Test func typingInOneChatLeavesTheOthersMessageBoxesAlone() throws {
        let drafts = model().drafts
        /// Whether `change` tells a message box showing `id`'s draft to draw again.
        func redraws(_ id: Contact.ID, _ change: () -> Void) -> Bool {
            let changed = Mutex(false)
            withObservationTracking {
                _ = drafts[id]
                _ = drafts[quotes: id]
            } onChange: {
                changed.withLock { $0 = true }
            }
            change()
            return changed.withLock { $0 }
        }
        #expect(!redraws("ops") { drafts["scout"] = "Find the" })
        #expect(redraws("scout") { drafts["scout"] = "Find the rest" })
        #expect(!redraws("ops") { drafts.forget("forge") })
        // Reading another gateway's drafts reaches every box.
        #expect(redraws("scout") { drafts.clear() })
        #expect(drafts["scout"].isEmpty)
    }

    /// 0.7.0's New Chat kept earlier chats in the drafts file. They go at the next save, unread, so
    /// whatever the key holds can't stop the rest from loading.
    @Test func earlierChatsFromNewChatAreDroppedUnread() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        drafts["forge"] = "Ship it on"
        drafts.save()
        let file = try #require(
            try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil).first)
        var stored = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        stored["earlier"] = ["forge": "not what any version wrote"]
        try JSONSerialization.data(withJSONObject: stored).write(to: file)

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched["forge"] == "Ship it on")
        relaunched.save()
        let saved = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        #expect(saved["earlier"] == nil)
        #expect(saved["texts"] as? [String: String] == ["forge": "Ship it on"])

        // A file that held nothing else goes.
        try JSONSerialization.data(withJSONObject: ["texts": [:], "quotes": [:], "earlier": ["forge": []]])
            .write(to: file)
        let emptied = Drafts(directory: directory)
        emptied.load(for: testGateway)
        emptied.save()
        #expect(!FileManager.default.fileExists(atPath: file.path))
    }
}
