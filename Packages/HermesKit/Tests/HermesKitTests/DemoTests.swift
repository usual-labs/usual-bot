import Foundation
import Testing

@testable import HermesKit

@MainActor
struct DemoTests {
    /// Scribe's unread reply answers a message of yours, so it's its own row. What the demo picks by
    /// place in Scribe's chat (its pins, the quote-reply, the Bot exchanges that fold) stays where it
    /// was before that reply was made long: on the anonymized chat.
    @Test func scribesUnreadReplyLeavesItsChatsOtherStatesWhereTheyWere() throws {
        let model = AppModel.demo()
        let items = try #require(model.threads["scribe"]).state.items
        try #require(items.count > 2)
        if case .assistant(let text) = items[items.count - 1].content {
            #expect(text == DemoUnread.scribeReply)
        } else {
            Issue.record("Scribe's last item isn't its reply")
        }
        if case .user(let text) = items[items.count - 2].content {
            #expect(text == DemoUnread.scribeAsk.first?.text)
        } else {
            Issue.record("Scribe's reply doesn't answer a message of yours")
        }
        let chat = Array(items.dropLast(2))
        #expect(BotExchange.all(in: items) == BotExchange.all(in: chat))

        // The pins as picked from the chat alone, where the reply wasn't one of the long ones.
        let yours = chat.filter { if case .user = $0.content { true } else { false } }
        let replies = chat.filter { if case .assistant(let text) = $0.content { text.count > 120 } else { false } }
        try #require(!yours.isEmpty && replies.count > 3)
        let pinned = [yours[0], replies[replies.count / 3], replies[replies.count * 2 / 3]]
        #expect(model.drafts[pins: "scribe"].map(\.key) == pinned.compactMap { PinnedMessage($0, author: "")?.key })
        #expect(chat.contains { if case .user(let text) = $0.content { text.hasPrefix("> Scribe:") } else { false } })
    }

    @Test func demoShowsAgentsARoomAndAnApprovalWithoutAGateway() throws {
        let model = AppModel.demo()
        #expect(model.session == .signedIn(try GatewayAddress(parsing: "https://hermes.example.com")))
        let contacts = model.sidebarContacts
        #expect(contacts.filter { $0.kind == .agent }.count == 8)
        // Finch was just made, so its chat is empty and offers things to try.
        let finch = try #require(contacts.first { $0.id == "finch" })
        #expect(model.thread(for: finch).state.items.isEmpty)
        #expect(contacts.first { $0.id == "forge" }?.activity == .needsYou)

        let room = try #require(contacts.first { $0.kind != .agent })
        // Its messages, a quoted reply among them, and the lead's pick.
        #expect(model.room(for: room)?.state.items.count == 9)
        let atlas = model.thread(for: try #require(contacts.first { $0.id == "atlas" }))
        #expect(atlas.state.items.count == 16)
        // Found by kind, not place: other demo states (rich replies, a message not sent) sit among them.
        let helperResult = atlas.state.items.lazy.compactMap { item -> String? in
            if case .result(_, let helpers) = item.content { helpers } else { nil }
        }.first
        guard let helpers = helperResult else {
            Issue.record("Atlas's helpers aren't a result")
            return
        }
        #expect(HelperReport.parse(helpers)?.tasks.map(\.succeeded) == [true, true, false])
        // Atlas asks Forge and tells Scribe; Forge's answer comes back.
        let asks: [Bool] = atlas.state.items.compactMap {
            if case .botAsk(let ask) = $0.content { ask.wantsReply } else { nil }
        }
        #expect(asks == [true, false])
        let answers = atlas.state.items.lazy.compactMap { item -> [BotAnswer]? in
            if case .botAnswer(let answers) = item.content { answers } else { nil }
        }.first
        guard case .answered = answers?.first?.outcome else {
            Issue.record("Forge's answer isn't one")
            return
        }
        #expect(
            atlas.state.items.contains {
                $0.content
                    == .routine(
                        name: "Competitor pricing watch",
                        output:
                            "Northwind cut its Team plan from $12 to $10 a seat. The other two pages haven't changed.")
            })

        let ops = model.thread(for: try #require(contacts.first { $0.id == "ops" }))
        #expect(!ops.isLinkUnencrypted)
        #expect(ops.state.items.contains { $0.content == .botAnswer([BotAnswer(from: "ledger", outcome: .lost)]) })
        // Forge's chat folds what it did for Atlas, after its long real history.
        let forge = model.thread(for: try #require(contacts.first { $0.id == "forge" }))
        #expect(forge.state.items.count > 60, "\(forge.state.items.count)")
        let exchange = BotExchange.all(in: forge.state.items).last
        #expect(exchange?.from == "Atlas")
        // A helper's start counts too (`DemoBranches`).
        #expect(exchange?.steps(in: forge.state.items) == 5)
        // Yesterday's marked-up screenshot and Forge's three, for the picture viewer.
        #expect(
            model.pictures(in: "forge").suffix(4).map(\.title) == [
                "search-phone-marked.png", "search-desktop.png", "search-tablet.png", "search-phone.png",
            ])
        let ledger = model.thread(for: try #require(contacts.first { $0.id == "ledger" }))
        #expect(ledger.secrets.first?.kind == .sudo(command: "sudo systemctl restart invoice-worker"))
        #expect(ledger.secrets.count == 2)
        #expect(ledger.isLinkUnencrypted)
        let scribe = model.thread(for: try #require(contacts.first { $0.id == "scribe" }))
        #expect(scribe.questions.count == 1)
        #expect(scribe.state.items.count > 400, "\(scribe.state.items.count)")
        #expect(scribe.connection != nil)
    }

    @Test func demoListMixesIdleUnreadWorkingAndNeedsYou() throws {
        let contacts = AppModel.demo().sidebarContacts
        let activity = Dictionary(uniqueKeysWithValues: contacts.map { ($0.name, $0.activity) })
        #expect(
            activity == [
                "Forge": .needsYou, "Atlas": .idle, "Scribe": .needsYou, "Ops": .working, "Ledger": .needsYou,
                "Tutor": .idle, "Scout": .idle, "Finch": .idle, "Launch crew": .needsYou,
            ])
        #expect(contacts.first { $0.id == "atlas" }?.unreadCount == 1)
        // Snoozed, with nothing waiting that would bring it back.
        #expect(contacts.first { $0.id == "scout" }?.snoozedUntil != nil)
        let scout = try #require(AppModel.demo().threads["scout"])
        #expect(scout.state.items.count > 300)
        // The long notes sit above Scout's calendar turn and its stopped reply, which stay at the end.
        #expect(
            scout.state.items.contains {
                if case .user(let text) = $0.content { return text.contains("When am I free on Thursday") }
                return false
            })
        #expect(scout.state.items.last?.content == .notice("Stopped"))
        #expect(contacts.first { $0.id == "ledger" }?.isMarkedUnread == true)
        #expect(contacts.first { $0.id == "ops" }?.preview == "Find what's filling the disk on db-1.")
    }

    /// Forge's roster row says what it's waiting on. Its chat ends before that, so the chat's newest
    /// message never takes the row over. Dated at the same minute, rounding picked either, so a
    /// strict `<` passed by luck: it has to be older by more than rounding.
    @Test func forgesRowShowsWhatItWaitsOnEveryLaunch() throws {
        let model = AppModel.demo()
        let roster = try #require(model.contacts.first { $0.id == "forge" }?.lastActive)
        let newest = try #require(model.threads["forge"]?.sidebar.line?.date)
        #expect(roster.timeIntervalSince(newest) > 1)
        #expect(model.sidebarContacts.first { $0.id == "forge" }?.preview == "Needs your OK to run the migration")
    }

    @Test func stoppingTheDemosRunningReplyEndsIt() throws {
        let model = AppModel.demo()
        let ops = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "ops" }))
        ops.stop()
        #expect(!ops.state.isRunning)
        #expect(ops.state.items.last?.content == .notice("Stopped"))
    }

    /// New Room works in the demo, as renaming and deleting one do, instead of failing on the
    /// gateway it doesn't have.
    @Test func demoMakesARoomWithoutAGateway() async throws {
        let model = AppModel.demo()
        let agents = model.sidebarContacts.filter { $0.id == "forge" || $0.id == "ledger" }
        let id = try await model.createRoom(named: "Billing", agents: agents)
        let room = try #require(model.sidebarContacts.first { $0.id == id })
        #expect(room.name == "Billing")
        #expect(room.kind == .room(memberIDs: ["forge", "ledger"]))
        #expect(model.room(for: room)?.phase == .ready)
        // A second room gets its own ID.
        #expect(try await model.createRoom(named: "Billing", agents: agents) != id)
    }

    /// Push's switches and Send Test work in the demo, as if the gateway had taken them.
    @Test func demoPushMutesAndSendsATestWithoutAGateway() async throws {
        let model = AppModel.demo()
        let push = model.push
        #expect(push.isActive)
        try await push.setMuted("forge", true)
        try await push.sendTest()
        try await push.save(.init(previews: false))
    }

    @Test func demoShowsUsageForEveryBotThatAgreesAcrossPeriods() async {
        let model = AppModel.demo()
        await model.usage.refresh()
        #expect(model.usage.bots.map(\.id) == ["forge", "atlas", "ops", "scribe", "tutor", "ledger"])
        let week = model.usage.combined.totalTokens
        #expect(model.usage.combined.cost != nil)
        model.usage.period = .month
        await model.usage.refresh()
        #expect(model.usage.combined.totalTokens > week)
    }

    @Test func opsReadsItsSummaryAsAVoiceMemoWithItsTranscript() throws {
        let model = AppModel.demo()
        let ops = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "ops" }))
        let items = ops.state.items
        let reply = try #require(items.lastIndex { if case .assistant = $0.content { true } else { false } })
        #expect(
            SpokenAudio.transcripts(in: items, replyAt: reply, audioPaths: [DemoMedia.voiceMemoPath])
                == [DemoMedia.voiceMemoPath: DemoMedia.voiceMemoText])
        #expect(
            Set(model.media.demoMakers.keys) == [
                DemoMedia.voiceMemoPath, DemoMedia.clipPath, DemoSending.voiceNotePath,
            ])
    }

    @Test func demoShowsTheVaultAndItsPromptsWithFakeData() throws {
        let model = AppModel.demo()
        let ledger = try #require(model.sidebarContacts.first { $0.id == "ledger" })
        #expect(ledger.activity == .needsYou)
        let thread = model.thread(for: ledger)
        #expect(thread.vaultPrompts.count == 3)
        #expect(!thread.vaultAnswersAreUnencrypted)
        #expect(!thread.answer(thread.vaultPrompts[0], secret: "nothing connects here"))

        let vault = model.vault(for: ledger)
        #expect(vault.phase == .ready)
        #expect(vault.items.map(\.kind) == ["login", "login", "payment", "address"])
        #expect(vault.items.allSatisfy { ($0.origin ?? "example.com").contains("example.com") })
        #expect(vault.managers.count == 2)
    }

    @Test func theHomeDemoShowsWorkThatGoesOnAfterAReply() {
        let model = AppModel.demo()
        model.showHomeDemo(now: .now)
        let activity = Dictionary(uniqueKeysWithValues: model.sidebarContacts.map { ($0.id, $0.activity) })
        // Garden's routine is running; Hermes left a command running in the background. Travel, Post
        // and Music only show failure cards. Errands waits on you at its computer.
        #expect(
            activity == [
                "default": .working, "pantry": .idle, "garden": .working, "travel": .idle, "post": .idle,
                "music": .idle, "errands": .needsYou,
            ])
        model.showWorkDemo(now: .now, longConversations: false)
        #expect(model.runningRoutines.profiles.isEmpty)
    }

    /// Forge's reply with links in it (the inline links' demo) was rewritten in place: the rows
    /// around it are the ones that were there, so nothing picked by place moved.
    @Test func forgesLinkReplyHoldsEveryKindInPlace() throws {
        let model = AppModel.demo()
        let items = model.thread(for: try #require(model.sidebarContacts.first { $0.id == "forge" })).state.items
        let index = try #require(
            items.firstIndex {
                guard case .assistant(let text) = $0.content else { return false }
                return text.contains(DemoTrackedLinks.openPullRequest)
            })
        guard case .assistant(let text) = items[index].content else { return }
        for link in [
            DemoTrackedLinks.pullRequest, DemoTrackedLinks.issue, DemoTrackedLinks.page, DemoTrackedLinks.longPage,
            "[the search dashboard](\(DemoTrackedLinks.dashboard))",
        ] {
            #expect(text.contains(link), "\(link)")
        }
        #expect(text.contains("\n- Re-run the backfill"))
        #expect(text.contains("| Check | Result | Link |"))
        #expect(DemoTrackedLinks.page.count - "https://".count <= 28)
        let merged = try #require(TrackedLink(url: URL(string: DemoTrackedLinks.pullRequest)!))
        let open = try #require(TrackedLink(url: URL(string: DemoTrackedLinks.openPullRequest)!))
        #expect(DemoTrackedLinks.status(of: merged)?.state == .merged)
        #expect(DemoTrackedLinks.status(of: open)?.state == .open)
        // The rows on either side are the ones before the rewrite.
        guard case .activity(let steps) = items[index - 1].content, case .pluginCard = items[index + 1].content else {
            Issue.record("The rows around Forge's reply moved")
            return
        }
        #expect(steps.last?.context == "npm test -- search")
    }

    /// Tutor teaches Dutch. A practice question must not get the software status every other
    /// demo Bot used to share. The chat starts reconnecting, so the reply is played directly.
    @Test func tutorAnswersAPracticeMessageAsADutchTeacher() async throws {
        let model = AppModel.demo()
        let tutor = try #require(model.threads["tutor"])
        tutor.demoReplyPace = 0
        let before = tutor.state.items.count
        tutor.playDemoReply()
        // `playDemoReply` never sends `message.start`, so `isRunning` is false before the reply
        // and stays false while tools and streamed words arrive. The assistant item is sealed
        // only by `message.complete`. Items before `before` are already in the chat, so they
        // cannot end the wait or be read as this reply.
        try await waitUntilOnMain(seen: { "running \(tutor.state.isRunning) items \(tutor.state.items.count)" }) {
            let added = tutor.state.items.dropFirst(before)
            let replied = added.contains {
                if case .assistant(let text) = $0.content { !text.isEmpty } else { false }
            }
            return replied && !tutor.state.isRunning
        }
        let reply = tutor.state.items.dropFirst(before).compactMap { item -> String? in
            if case .assistant(let text) = item.content, !text.isEmpty { text } else { nil }
        }.joined()
        try #require(!reply.isEmpty)
        #expect(!reply.contains("I read the notes"), "Tutor answered with the software status: \(reply)")
        #expect(
            reply.localizedCaseInsensitiveContains("Dutch") || reply.contains("Goede")
                || reply.localizedCaseInsensitiveContains("goedemorgen"),
            "Tutor's reply doesn't fit a Dutch lesson: \(reply)")
    }
}
