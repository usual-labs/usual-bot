import Foundation
import Testing

@testable import HermesKit

@MainActor
struct AllowedTests {
    private func rules(_ http: ScriptedHTTP) -> AlwaysAllowList {
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        return AlwaysAllowList(profile: "ops team", auth: { auth })
    }

    @Test func answersInOneTurnFoldIntoOneLine() {
        var state = ThreadState()
        state.sendLocally("Ship it")
        state.addAnswered(AnsweredApproval(command: "npm test", choice: .once))
        state.addNotice("Working")
        state.addAnswered(AnsweredApproval(command: "rm -rf dist", choice: .deny))
        state.addAnswered(AnsweredApproval(command: "npm run build", choice: .session))
        let lines = state.items.compactMap { item -> [AnsweredApproval]? in
            if case .approvals(let answers) = item.content { answers } else { nil }
        }
        #expect(lines.count == 1)
        #expect(lines.first?.map(\.command) == ["npm test", "rm -rf dist", "npm run build"])
        #expect(AnsweredApproval.summary(of: lines.first ?? []) == "Allowed 2 commands · Denied 1")
    }

    @Test func aNewMessageStartsANewLine() {
        var state = ThreadState()
        state.sendLocally("One")
        state.addAnswered(AnsweredApproval(command: "npm test", choice: .once))
        state.sendLocally("Two")
        state.addAnswered(AnsweredApproval(command: "npm test", choice: .deny))
        let lines = state.items.filter { if case .approvals = $0.content { true } else { false } }
        #expect(lines.count == 2)
        #expect(lines.last?.content == .approvals([AnsweredApproval(command: "npm test", choice: .deny)]))
    }

    @Test func foldersAndSitesAreNotCountedAsCommands() {
        let answers = [
            AnsweredApproval(command: "npm test", choice: .once),
            AnsweredApproval(command: "~/Projects/site", choice: .once, subject: .folder),
            AnsweredApproval(command: "rm -rf /", choice: .deny),
        ]
        #expect(AnsweredApproval.summary(of: answers) == "Allowed 2 · Denied 1")
        #expect(answers[1].subjectLabel == "Folder")
        #expect(answers[0].subjectLabel == nil)
    }

    @Test func anAnswerInATurnFromElsewhereDoesntJoinTheTurnBefore() {
        var state = ThreadState()
        state.sendLocally("One")
        state.addAnswered(AnsweredApproval(command: "npm test", choice: .once))
        state.endTurnLocally()
        // A turn another device started, with nothing here that starts it yet.
        state.beginTurn()
        state.addAnswered(AnsweredApproval(command: "npm run build", choice: .deny))
        let lines = state.items.filter { if case .approvals = $0.content { true } else { false } }
        #expect(lines.count == 2)
        #expect(lines.last?.content == .approvals([AnsweredApproval(command: "npm run build", choice: .deny)]))
    }

    @Test func summarySaysOnlyWhatHappened() {
        let deny = AnsweredApproval(command: "a", choice: .deny)
        let once = AnsweredApproval(command: "b", choice: .once)
        #expect(AnsweredApproval.summary(of: [once]) == "Allowed 1 command")
        #expect(AnsweredApproval.summary(of: [deny]) == "Denied 1 command")
        #expect(AnsweredApproval.summary(of: [deny, deny]) == "Denied 2 commands")
    }

    @Test func removingOnlyEverNarrows() {
        #expect(AlwaysAllowList.removing("b", from: ["a", "b", "c"]) == ["a", "c"])
        #expect(AlwaysAllowList.removing("z", from: ["a", "b"]) == nil)
        #expect(AlwaysAllowList.removing("a", from: ["a", "a"]) == [])
    }

    @Test func aListThatIsntAllStringsReadsAsNone() {
        #expect(AlwaysAllowList.patterns(in: ["command_allowlist": ["rm", "podman *"]]) == ["rm", "podman *"])
        #expect(AlwaysAllowList.patterns(in: ["command_allowlist": ["rm", 3]]) == [])
        #expect(AlwaysAllowList.patterns(in: [:]) == [])
    }

    @Test func theOldOneStringFormIsShownAsSuchAndNeverWritten() async {
        // Hermes still honours this form, so it mustn't read as "None".
        #expect(AlwaysAllowList.patterns(in: ["command_allowlist": "[rm]"]) == nil)
        let http = ScriptedHTTP { request in
            request.httpMethod == "PUT" ? (200, "{}") : (200, #"{"command_allowlist":"[rm, podman *]"}"#)
        }
        let list = rules(http)
        await list.refresh()
        #expect(list.phase == .ready)
        #expect(list.isOldFormat)
        #expect(list.rules.isEmpty)
        #expect(await !list.remove(AlwaysAllowList.Rule(pattern: "rm")))
        #expect(!http.requests.contains { $0.httpMethod == "PUT" })
    }

    @Test func removeSendsBackTheFreshListWithoutTheRule() async throws {
        let http = ScriptedHTTP { request in
            if request.httpMethod == "PUT" { return (200, #"{"ok":true}"#) }
            // A rule Hermes saved since the page loaded is on the fresh read.
            return (200, #"{"command_allowlist":["rm","podman *","docker compose up -d"],"model":"x"}"#)
        }
        let list = rules(http)
        await list.refresh()
        #expect(list.phase == .ready)
        #expect(list.rules.map(\.pattern) == ["rm", "podman *", "docker compose up -d"])
        #expect(list.rules[1].isGlob)

        let removed = await list.remove(list.rules[0])
        #expect(removed)
        let put = try #require(http.requests.last)
        #expect(put.httpMethod == "PUT")
        #expect(put.url?.path == "/api/config")
        #expect(put.url?.query == "profile=ops%20team")
        let body = try JSONDecoder().decode(JSONValue.self, from: try #require(put.httpBody))
        #expect(
            body == ["config": ["command_allowlist": ["podman *", "docker compose up -d"]], "profile": "ops team"])
        #expect(list.rules.map(\.pattern) == ["podman *", "docker compose up -d"])
    }

    @Test func aRuleAlreadyGoneWritesNothing() async {
        let http = ScriptedHTTP { _ in (200, #"{"command_allowlist":["rm"]}"#) }
        let list = rules(http)
        await list.refresh()
        let gone = AlwaysAllowList.Rule(pattern: "podman *")
        #expect(await list.remove(gone))
        #expect(!http.requests.contains { $0.httpMethod == "PUT" })
    }

    @Test func aRefusedRemovalSaysWhy() async {
        let http = ScriptedHTTP { request in
            request.httpMethod == "PUT"
                ? (409, #"{"detail":"Managed config"}"#) : (200, #"{"command_allowlist":["rm"]}"#)
        }
        let list = rules(http)
        await list.refresh()
        #expect(await !list.remove(list.rules[0]))
        #expect(list.problem?.hasPrefix("Couldn't remove “rm”") == true)
        #expect(list.rules.map(\.pattern) == ["rm"])
    }
}
