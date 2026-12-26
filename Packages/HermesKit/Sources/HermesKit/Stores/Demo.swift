#if DEBUG
    import CoreGraphics
    import Foundation
    import ImageIO
    import UniformTypeIdentifiers

    extension AppModel {
        /// A made-up team of agents, their chats, a room and routines, shown as signed in to an
        /// example gateway. For screenshots, and for trying the app without Hermes: Debug builds
        /// launched with `USUALBOT_DEMO=1` use it. It never connects: a chat answers what you send
        /// with a scripted reply. With `share`, what you share from other apps can go into the demo's
        /// chats; without it the demo leaves the shared folder alone.
        public static func demo(
            now: Date = .now, longConversations: Bool = false, share: ShareContainer? = nil, firstRun: Bool = false
        ) -> AppModel {
            let model = AppModel(
                tokenStore: KeychainTokenStore(), http: URLSession.shared,
                defaults: UserDefaults(suiteName: "UsualBotDemo") ?? .standard,
                cache: OfflineCache(directory: .temporaryDirectory.appending(path: "UsualBotDemo")), share: share)
            // Two made-up gateways, so the switcher shows. Neither is saved anywhere the real app reads.
            model.gatewayList = GatewayList(defaults: model.defaults, keepsNames: false)
            let work = SavedGateway(id: "demo-work", address: Demo.gateway, name: "Work")
            let home = SavedGateway(id: "demo-home", address: DemoHome.gateway, name: "Home")
            model.gateways = [work, home]
            model.gatewayList.activeAddress = work.address
            // Home has notifications waiting, so the switcher's dot shows.
            model.gatewaysWithNews = [home.id]
            model.demoSwitch = { [weak model] saved in
                guard let model else { return }
                model.gatewaysWithNews.remove(saved.id)
                if saved.id == home.id {
                    model.showHomeDemo(now: now)
                } else {
                    model.showWorkDemo(now: now, longConversations: longConversations)
                }
                // Switching forgot the checkup; both demo gateways have the same one, so Home's
                // Hermes can take what Needs You drafts.
                model.checkup.showDemo()
                model.applyDemoPluginMissing()
                model.publishShareTargets()
            }
            model.showWorkDemo(now: now, longConversations: longConversations)
            // Settings › Gateway: the plugin missing and Hermes 0.23.7 out, with fake installs.
            model.checkup.showDemo()
            model.applyDemoPluginMissing()
            model.gatewayDetails = GatewayDetails(version: "0.23.6", isHealthy: true, account: "Sam")
            model.usage = .demo(
                agents: { [weak model] in model?.contacts.filter { $0.kind == .agent } ?? [] }, now: now)
            model.planLimits = PlanLimitOverview(
                agents: { [weak model] in model?.contacts.filter { $0.kind == .agent } ?? [] }, now: { now }
            ) { _ in
                let anthropic = Demo.models(now: now)[0]
                return .init(provider: anthropic, model: "claude-sonnet-5-5")
            }
            model.modelSetup.showDemo(now: now)
            // Settings › Gateway's Hermes Cloud: Studio running, Night Shift asleep.
            model.cloudMachines.showDemo()
            model.gatewaySearch.fetch = { profile, query in
                // sleep-ok: a gateway takes a moment, so "Searching older messages" shows.
                try await Task.sleep(for: .milliseconds(900))
                return DemoSearch.results(profile: profile, query: query)
            }
            model.messaging = .demo(defaults: model.defaults)
            model.media.demoMakers = DemoMedia.makers.merging(DemoSending.makers) { $1 }
            model.media.isDemo = true
            model.trackedLinks.isDemo = true
            model.rankDemoShareTargets(now: now)
            model.publishShareTargets()
            model.lookForSharedItems()
            if firstRun {
                // `--demo-first-run`: the Welcome screen, as on a device nobody has signed in on. Signing
                // in, however it's started, enters the demo.
                model.demoEnter = { [weak model] in
                    model?.gateways = [work, home]
                    model?.activate(work)
                    // As after a real first sign-in.
                    model?.startAfterSignIn(work, firstTime: true)
                }
                model.showDemoFirstRun()
            }
            return model
        }

        /// Signed out with no gateways, as before the first sign-in.
        func showDemoFirstRun() {
            session = .signedOut
            gateways = []
            gatewaysWithNews = []
            gatewayList.activeAddress = nil
            gatewayInput = ""
            contacts = []
            threads = [:]
            rooms = [:]
        }

        /// The demo's main gateway: the made-up team, its room, routines and a hidden Bot.
        func showWorkDemo(now: Date, longConversations: Bool) {
            let demo = Demo(now: now, longConversations: longConversations)
            let routines = Dictionary(
                uniqueKeysWithValues: demo.agents.map {
                    ($0.id, DemoRoutines.list(for: $0.id, now: now, skills: Demo.skills))
                })
            showDemo(
                gateway: Demo.gateway, contacts: demo.agents + [demo.roomContact], threads: demo.threads,
                rooms: [demo.roomContact.id: demo.room], routines: routines,
                skills: Dictionary(uniqueKeysWithValues: demo.agents.map { ($0.id, SkillList.sample(Demo.skills)) }),
                vaults: Dictionary(
                    uniqueKeysWithValues: demo.agents.map {
                        ($0.id, VaultList.sample(items: demo.vaultItems, sources: Demo.vaultSources))
                    }),
                apps: Dictionary(
                    uniqueKeysWithValues: demo.agents.map { ($0.id, MCPServerList.demo(gateway: Demo.gateway)) }))
            runningRoutines.showDemo([])
            // Scout reads your iPhone's calendar, and its chat shows the answer.
            showDemoPhone()
            // Atlas and Ops have results in the Inbox, one unread; Home's Bots have none yet.
            showDemoInbox(now: now)
            // Notification levels: Atlas muted for an hour, Tutor only when it needs you, Ledger off.
            push.showAlerts(
                [
                    "atlas": ChatAlerts(muted: true, until: now.addingTimeInterval(3600)),
                    "tutor": ChatAlerts(level: .needsYou), "ledger": ChatAlerts(level: .nothing),
                ], onGateway: push.alertsOnGateway)
            // Every demo Bot has a computer that's on (`BotScreen.demo`).
            for thread in threads.values {
                thread.computerReady = true
                // A voice note you send plays back from here.
                thread.demoFileSent = { [weak media] path, data in media?.demoFiles[path] = data }
            }
            // Scout, which has nothing waiting, is snoozed until tomorrow morning, so the Snoozed list
            // shows (a Bot that needs you comes straight back), and Ledger has just come back from
            // one, so it's at the top of Back office.
            snoozes.showDemo(
                until: ["scout": ChatSnoozes.end(of: .tomorrow, from: now)],
                returned: ["ledger": now.addingTimeInterval(-30)])
            // Tutor is paused since this morning, holding its daily lesson (`DemoRoutines`).
            showDemoPause("tutor", held: ["lesson"], since: now.addingTimeInterval(-5 * 3600))
            // One Bot hidden, so Settings › General has one to show again.
            hiddenBots = [demo.courier]
            addDemoBot(demo.courier)
            showDemoVoice()
            media.demoFiles = [Demo.chartPath: Demo.chart()].compactMapValues { $0 }
                .merging(DemoWidget.files) { $1 }
                .merging(DemoDocuments.files) { $1 }
                .merging(DemoPictures.files) { $1 }
            threads["ops"]?.demoWidgetAnswered = { [weak media] prompt in
                guard prompt.hasPrefix("Clear") else { return }
                media?.demoFiles[DemoWidget.diskPath] = DemoWidget.diskAfterCleanup
            }
            addDemoPins()
        }
    }

    extension AppModel {
        /// The share sheet's order in the demo (with `--demo-share`): Tutor and Ledger, messaged most
        /// lately, come before the pinned Bots.
        func rankDemoShareTargets(now: Date) {
            var ranking = ShareRanking()
            // Oldest first, as they'd have been sent.
            for (id, days) in [("forge", 6.0), ("ledger", 4), ("tutor", 3), ("tutor", 2), ("ledger", 1), ("tutor", 1)] {
                ranking.record(id, at: now.addingTimeInterval(-days * 24 * 3600))
            }
            defaults.set(
                try? JSONEncoder().encode(ranking), forKey: Self.rankingKey + ShareTargets.key(for: Demo.gateway))
        }

        /// `--demo-limit-used-up`: the Claude login's weekly limit is used up, so the chats on it
        /// show the limit notice used up instead of warning at 91%. Switching demo gateways brings
        /// the warning back.
        public func showDemoLimitUsedUp() {
            for thread in threads.values where thread.model?.provider == "anthropic" {
                thread.modelProviders = Demo.models(now: .now, weekUsed: 100)
            }
        }
    }

    extension ChatThread {
        /// A turn from a pretend gateway: thinking, three tool calls (one fails, as a command that exits
        /// non-zero does), then a reply as it streams.
        func playDemoReply() {
            if playDemoAskHermesReply() { return }
            let chunks = Demo.demoReplyChunks(for: contactID)
            func todos(_ read: String, _ check: String) -> JSONValue {
                let list: JSONValue = [
                    ["id": "read", "content": "Read the notes", "status": .string(read)],
                    ["id": "check", "content": "Run the checks", "status": .string(check)],
                ]
                return ["todos": list, "revision": 1]
            }
            let helper: JSONValue = ["subagent_id": "demo-helper", "goal": "Look through the logs"]
            var script: [(pause: Double, type: String, payload: JSONValue)] = [
                (0.3, "thinking.delta", ["text": "(¬‿¬) pondering..."]),
                (
                    0.4, "reasoning.delta",
                    ["text": "I'll read the notes first, then run the tests to see which check fails."]
                ),
                (0.5, "todo.updated", todos("in_progress", "pending")),
                (1.0, "tool.start", ["tool_id": "demo-1", "name": "read_file", "context": "notes.md"]),
                (1.2, "tool.complete", ["tool_id": "demo-1"]),
                (
                    0.1, "tool.start",
                    ["tool_id": "demo-0", "name": "terminal", "context": "npm test", "args": ["command": "npm test"]]
                ),
                (
                    0.9, "tool.complete",
                    [
                        "tool_id": "demo-0", "duration_s": 0.9,
                        "result": [
                            "output":
                                "  search\n    ✓ falls back when Turbopuffer errors\n    1) answers within 300 ms\n\n  1 failing",
                            "exit_code": 1,
                        ],
                    ]
                ),
                (0.1, "thinking.delta", ["text": "(◔_◔) mulling..."]),
                (0.1, "todo.updated", todos("completed", "in_progress")),
                (0.1, "subagent.start", helper),
                (
                    0.1, "tool.start",
                    [
                        "tool_id": "demo-2", "name": "terminal", "context": "npm test",
                        "args": ["command": "npm test -- --timeout 500"],
                    ]
                ),
                (
                    0.5, "subagent.tool",
                    ["subagent_id": "demo-helper", "tool_name": "read_file", "tool_preview": "app.log"]
                ),
                (0.6, "tool.progress", ["tool_id": "demo-2", "percent": 60]),
                (0.8, "subagent.complete", ["subagent_id": "demo-helper", "status": "completed"]),
                (
                    0.4, "tool.complete",
                    [
                        "tool_id": "demo-2", "duration_s": 1.8,
                        "result": [
                            "output":
                                "  search\n    ✓ falls back when Turbopuffer errors\n    ✓ answers within 300 ms\n\n  2 passing",
                            "exit_code": 0,
                        ],
                    ]
                ),
                (0.1, "todo.updated", todos("completed", "completed")),
                (0.1, "status.update", ["kind": "compacting"]),
                (1.2, "status.update", ["kind": "compacted"]),
                (0.1, "thinking.delta", ["text": "٩(๑❛ᴗ❛๑)۶ formulating..."]),
            ]
            // The first words wait a moment, so the last mood shows.
            // The Bot reacts to a message you just sent, as `react_to_message` does. The demo's rows
            // have no IDs, so a message without one isn't certain to be the Bot's target
            // (`receiveReaction`); the sent message gets its row first, as a reload would give it.
            // A goal's next step has no message to react to.
            if let sent = state.items.last, case .user = sent.content {
                let row = 900_000 + state.items.count
                state.setReactions(sent.reactions, rowID: row, on: sent.id)
                let reaction: JSONValue = [
                    "row_id": .number(Double(row)), "role": "user", "reactions": [["emoji": "👀", "author": "agent"]],
                ]
                script.insert((0.2, "message.reaction", reaction), at: 1)
            }
            script += chunks.enumerated().map { ($0 == 0 ? 1.2 : 0.35, "message.delta", ["text": .string($1)]) }
            script.append((0.3, "message.complete", [:]))
            Task {
                for step in script {
                    try? await Task.sleep(for: .seconds(step.pause * demoReplyPace))
                    apply(GatewayEvent(type: step.type, sessionID: "sample", seq: nil, payload: step.payload))
                }
            }
        }
    }

    @MainActor
    struct Demo {
        static let gateway = try! GatewayAddress(parsing: "https://hermes.example.com")
        /// The Bots that browse with your real profile, two on each gateway, so the Plugins sheet
        /// names them. Errands' computer ask and the others' states don't depend on a browser.
        static let browsingProfiles: Set<String> = ["atlas", "forge", "errands", "travel"]

        let now: Date
        let longConversations: Bool

        func ago(_ minutes: Double) -> Date { now.addingTimeInterval(-minutes * 60) }

        var agents: [Contact] {
            [
                agent(
                    "forge", "Forge", preview: "Needs your OK to run the migration", minutesAgo: 2,
                    about: "Writes and ships code across the web app and the API; opens pull requests.",
                    section: Self.product),
                agent(
                    "atlas", "Atlas", preview: "Turbopuffer fits best: cheapest at our size, and…", minutesAgo: 14,
                    about: "Researches tools, papers and competitors, and writes short recommendations.",
                    section: Self.product, isPinned: true),
                agent(
                    "scribe", "Scribe", preview: "Two headline options for the launch post", minutesAgo: 95,
                    about: "Drafts posts, release notes and emails in the house style.", isPinned: true),
                agent(
                    "ops", "Ops", preview: Self.opsTask, minutesAgo: 1,
                    about: "Watches servers, backups and costs, and reports each morning.",
                    section: Self.backOffice),
                agent(
                    "tutor", "Tutor", preview: Self.tutorReply, minutesAgo: 18 * 60,
                    about: "Teaches Dutch in short daily lessons, with a review every week."),
                agent(
                    "ledger", "Ledger", preview: "October invoices are drafted for review", minutesAgo: 26 * 60,
                    about: "Keeps the books: invoices, receipts and the monthly close.",
                    section: Self.backOffice),
                // Snoozed (`showWorkDemo`), with nothing waiting that would bring it back.
                agent(
                    "scout", "Scout", preview: "Three new leads for next week", minutesAgo: 3 * 1440,
                    about: "Finds leads: new companies to talk to, each week."),
                finch,
            ]
        }

        /// Just made from New Bot's "Just chat", so its empty chat offers things to try. Its ID
        /// draws the Finch character, as the uploaded picture would on a gateway.
        var finch: Contact {
            Contact(
                id: "finch", name: "Finch", chatID: "demo-finch",
                details: AgentDetails(
                    profile: "finch", description: "Here to talk things through.", model: "claude-sonnet-5-5",
                    provider: "anthropic", skillCount: 12))
        }

        var courier: Contact {
            agent(
                "courier", "Courier", preview: "The weekly newsletter went out", minutesAgo: 3 * 1440,
                about: "Sends the weekly newsletter and answers replies to it.")
        }

        static let tutorReply = "Tomorrow's lesson is ready: ordering at a café, 10 minutes."

        /// A reply of a few paragraphs, then a routine whose output is a title and a bulleted
        /// list, long enough to fold. Opening that line is how a routine's width is checked.
        static let tutorLessonNotes: [HistoryMessage] = [
            HistoryMessage(
                role: "assistant",
                text: """
                    Here's where this week's lessons stand, and what I'd change before Sunday.

                    Monday's kickoff went unread, so Tuesday picked up the same introduction. You answered the first card without a hint, then stopped. Wednesday you asked for ten minutes and we used them on the two phrases that still needed work.

                    Nothing is lost. The phrases stay saved, and a short lesson still counts as a full one if the evening is busy. Tell me a time that fits and I'll move the kickoff to it.
                    """),
            HistoryMessage(
                role: "user",
                text: """
                    [Cronjob "[bot:tutor] Lesson notes" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]

                    # Lesson notes

                    - The kickoff went unread, so Tuesday repeated Monday's introduction without starting a new block.
                    - You answered the first card on Wednesday with no hint, then asked to stop at ten minutes.
                    - The phrases stay saved. A short lesson still counts, and the kickoff can move to a time that fits.
                    - Thursday's café lesson is ready whenever you want it, ten minutes, ordering and the price.
                    - Sunday stays a light day unless you ask for the mock section as well.
                    """,
                displayKind: "internal_notification"),
        ]

        /// What a demo Bot says when you write to it. Each reply fits that Bot's work.
        static func demoReplyChunks(for id: String) -> [String] {
            switch id {
            case "tutor":
                [
                    "Let's practise. ", "Goedemorgen means “good morning”. ",
                    "Try five short questions: greet someone, order a coffee, and ask the price.",
                ]
            case "atlas":
                [
                    "I compared the three options again. ",
                    "Turbopuffer is still the cheapest at our size, ",
                    "and a two-week trial keeps the old search as a fallback.",
                ]
            case "scribe":
                [
                    "I can draft that. ", "I'll keep the house style, ",
                    "and send two short versions for you to pick from.",
                ]
            case "ops":
                [
                    "I checked the servers and last night's backups. ",
                    "Nothing is down, ", "and I'll flag it if disk or cost moves.",
                ]
            case "ledger":
                [
                    "The October invoices are still waiting for your review. ",
                    "I haven't sent any, ", "and the monthly close can wait until you have.",
                ]
            case "scout":
                ["I have three leads ready for next week. ", "Say which to write to first."]
            case "finch":
                ["I'm here. ", "Tell me what you'd like to talk through."]
            case "courier":
                ["The weekly newsletter is ready to go. ", "I can hold it if you want a last read."]
            default:
                [
                    "I read the notes and ran the checks. ", "Everything you asked about still holds, ",
                    "and nothing else needs your attention.\n\n", "- The tests pass on a second run.\n",
                    "- The logs are quiet.",
                ]
            }
        }

        private static let product = ContactSection(id: "demo-product", name: "Product")
        private static let backOffice = ContactSection(id: "demo-back-office", name: "Back office")

        private func agent(
            _ id: String, _ name: String, preview: String, minutesAgo: Double, about: String,
            section: ContactSection? = nil, isPinned: Bool = false
        ) -> Contact {
            Contact(
                id: id, name: name, preview: preview, lastActive: ago(minutesAgo), isPinned: isPinned,
                chatID: "demo-\(id)",
                details: AgentDetails(
                    profile: id, description: about, model: "claude-sonnet-5-5", provider: "anthropic", skillCount: 12),
                sectionID: section?.id, sectionName: section?.name)
        }

        var threads: [Contact.ID: ChatThread] {
            var threads = [
                // Atlas's question was yesterday and its answer today, so both date labels show.
                "atlas": ChatThread.sample(
                    "atlas",
                    state: ThreadState(
                        history: dated(olderHistory, from: ago(4 * 1440), to: ago(2 * 1440))
                            + dated(DemoRichReplies.turn, from: ago(1440 + 60), to: ago(1440 + 52))
                            + dated(Array(atlasChat.prefix(5)), from: ago(1440 + 20), to: ago(1440 + 14))
                            + dated(Array(atlasChat.dropFirst(5)), from: ago(16), to: ago(14)),
                        running: false)),
                "forge": ChatThread.sample(
                    "forge",
                    state: ThreadState(
                        history: DemoChats.history(DemoChats.forge, endingAt: ago(2 * 1440))
                            // A log you pasted went as a file (`PastedText`).
                            + dated(DemoSending.pasteTurn, from: ago(1440 + 120), to: ago(1440 + 118))
                            // Picture-only piles, older than the screenshots so those stay last (`DemoPictures`).
                            + dated(DemoPictures.pileTurns, from: ago(1440 + 90), to: ago(1440 + 50))
                            // Yesterday's screenshots, for the picture viewer (`DemoPictures`).
                            + dated(DemoPictures.turn, from: ago(1440 + 40), to: ago(1440 + 30))
                            + dated(forgeChat, from: ago(6), to: ago(2.5)),
                        running: false)),
            ]
            // Forge left a command watching its pull request's checks, so the bar above the message
            // box shows a background command and its output.
            threads["forge"]?.runningProcesses = [
                BackgroundProcess(
                    id: "demo-checks", command: "gh pr checks 214 --watch --interval 30", startedAt: ago(4),
                    output: """
                        Some checks are still pending
                        0 failing, 3 successful, 0 skipped, and 2 pending checks

                        ✓  lint            41s
                        ✓  unit-tests      2m10s
                        ✓  typecheck       58s
                        *  e2e (chromium)  pending
                        *  e2e (webkit)    pending
                        """)
            ]
            // Forge and its helper work on two branches, so "2 branches" shows above the message box.
            threads["forge"]?.branches = DemoBranches.forge
            threads["atlas"]?.sideQuestions = [
                SideQuestion(
                    id: "demo-btw", question: "How many pages does docs search hold today?",
                    answer: .answered(
                        "About **40,000 pages**, re-indexed nightly. Turbopuffer stores them for ~$6 a month."))
            ]
            // The list shows a mix, not only Bots that need you: Atlas's last reply is unread
            // and Ops is in the middle of one.
            threads["atlas"]?.unreadCount = 1
            // Nor how long a reply took: these show how many steps and how long.
            for (id, totals) in [("atlas", [38.0, 71]), ("forge", [46.0, 132])] {
                if let thread = threads[id] { DemoReplyTimes.add(totals, to: &thread.state) }
            }
            threads["ops"] = ChatThread.sample(
                "ops",
                state: ThreadState(
                    history: DemoChats.history(DemoChats.ops, endingAt: ago(20 * 60))
                        + dated(opsChat, from: ago(6 * 60 + 4), to: ago(6 * 60))
                        + dated(DemoTappableText.turn, from: ago(4 * 60 + 2), to: ago(4 * 60))
                        + dated(DemoWidget.diskTurn, from: ago(3 * 60 + 2), to: ago(3 * 60))
                        + dated(DemoWideTable.turn, from: ago(2 * 60 + 2), to: ago(2 * 60))
                        + dated(DemoMedia.voiceMemoTurn, from: ago(5), to: ago(4)), running: false))
            threads["ops"]?.state.addBackgroundResult(
                task: "Check last night's backups on all three servers",
                result: "All three backups finished between 02:10 and 02:40 and **restore-tested** clean.")
            threads["ops"]?.state.sendLocally(Self.opsTask)
            // Its reply has been running a while, so the working line says how long.
            threads["ops"]?.state.showReplyBegan(now.addingTimeInterval(-84))
            // Two of its replies are unread too, so Mark All as Read and the unread pill have more
            // than one chat to act on.
            threads["ops"]?.unreadCount = 2
            threads["ops"]?.apply(
                GatewayEvent(
                    type: "tool.start", sessionID: "sample", seq: nil,
                    payload: ["tool_id": "demo-du", "name": "terminal", "context": "ssh db-1 du -sh /var/* | sort -h"]))
            // What it says as it works: the Mac chat shows it as reply text, and the header a plain verb.
            threads["ops"]?.apply(
                GatewayEvent(
                    type: "reasoning.delta", sessionID: "sample", seq: nil,
                    payload: [
                        "text":
                            "I'm checking which folders under /var grew overnight, so I can tell whether it's the logs or the database's write-ahead files before I clear anything."
                    ]))
            // Two helpers work on parts of it, with Stop and Steer, and a third has finished.
            DemoHelpers.show(in: threads["ops"], now: now)
            // Two messages wait for Ops to finish, so the queue above the message box shows. The
            // second has a file, which a running reply can't take.
            let retention = Attachment(
                name: "retention-policy.md", data: Data("# Retention\n\nKeep 30 days of backups.\n".utf8))
            threads["ops"]?.queue = [
                QueuedMessage(id: "demo-queued-1", text: "Then check the same on db-2.", admissionID: "demo"),
                QueuedMessage(
                    id: "demo-queued-2", text: "When both are done, write up what to delete and what to keep.",
                    admissionID: "demo",
                    files: [AttachmentRef(kind: .file, path: "/home/hermes/shared/" + retention.name)],
                    originals: [retention]),
            ]
            // And Ops is three turns into a goal, which shows above the queue.
            threads["ops"]?.goal = Goal(
                text: "Free 20 GB on db-1 without touching the backups", turnsUsed: 3, turnsAllowed: 20,
                criteria: ["Leave /var/backups alone"],
                lastCheck: "The old logs are gone, but only 12 GB is free so far.")
            threads["ops"]?.usage = ChatUsage(
                context: .init(used: 172_000, max: 200_000, percent: 86, estimated: false), input: 2_340_000,
                output: 96_000, calls: 212, compressions: 2)
            threads["ops"]?.backgroundTasks = [
                BackgroundTask(id: "demo-bg", task: "Compare this month's server costs with last month's"),
                BackgroundTask(id: "demo-bg2", task: "Find unused volumes"),
            ]
            for thread in threads.values {
                thread.commands = Demo.commands
                thread.model = ChatModel(name: "claude-sonnet-5-5", provider: "anthropic", reasoning: .medium)
                if thread.contactID == "forge" {
                    // Switched for this chat only, so its menu offers Make Default.
                    thread.model?.name = "claude-opus-5-5"
                }
                thread.modelProviders = Demo.models(now: now)
                thread.usage =
                    thread.usage
                    ?? ChatUsage(
                        context: .init(used: 76_000, max: 200_000, percent: 38, estimated: false), input: 412_000,
                        output: 31_500, calls: 46)
                // Ops, busy all morning, has its prompt cached; the others have gone cold.
                let warmUntil = now.addingTimeInterval(thread.contactID == "ops" ? 42 * 60 : -600)
                thread.promptCache = PromptCache(.number(warmUntil.timeIntervalSince1970))
            }
            // Scribe's and Tutor's chats are long real ones, anonymized.
            let earlier = ["scribe": DemoChats.scribe, "tutor": DemoChats.tutor]
            for (id, text, minutesAgo) in [
                ("scribe", DemoUnread.scribeReply, 95.0),
                ("ledger", DemoDocuments.ledgerReply, 26.0 * 60),
                ("tutor", Self.tutorReply, 18.0 * 60),
            ] {
                let message = HistoryMessage(role: "assistant", text: text)
                // A reply in each quotes an earlier message, to tap through to it.
                let before =
                    earlier[id].map {
                        DemoFinding.quoting(
                            DemoChats.history($0, endingAt: ago(minutesAgo + 5)), author: id.capitalized)
                    } ?? []
                // Tutor heard a voice note you sent, and its transcript shows under it.
                let voiceNote =
                    id == "tutor"
                    ? dated(DemoSending.voiceNoteTurn, from: ago(minutesAgo + 4), to: ago(minutesAgo + 2)) : []
                // Scribe's unread reply answers a message of yours, so it draws as its own row, not
                // folded into the Bot's note before it.
                let asked = ago(minutesAgo + 1)
                let ask = id == "scribe" ? dated(DemoUnread.scribeAsk, from: asked, to: asked) : []
                let reply = dated([message], from: ago(minutesAgo), to: ago(minutesAgo))
                // A folded routine with a title and bullets, under a reply of a few paragraphs,
                // so opening it can be checked against the reply above.
                let notes =
                    id == "tutor"
                    ? dated(Demo.tutorLessonNotes, from: ago(minutesAgo - 2), to: ago(minutesAgo - 4)) : []
                threads[id] = ChatThread.sample(
                    id, state: ThreadState(history: before + voiceNote + ask + reply + notes, running: false))
            }
            DemoSearch.holdBack(threads["ledger"], now: now)
            // You called Ledger about the invoices after its reply: the app's own line for a call
            // (`voiceCall`), which a load of the full history keeps after the reply.
            if let ledger = threads["ledger"], let reply = ledger.state.items.last {
                ledger.state.insert(.voiceCall(seconds: 72), after: reply.id, date: reply.date?.addingTimeInterval(300))
            }
            // Scribe's last reply is unread and taller than an iPhone's screen, so the chat opens at its
            // top; Atlas's short one fits, so that chat opens at its end.
            threads["scribe"]?.unreadCount = 1
            // Scribe's model takes three thinking levels, with a saved level it doesn't take:
            // Thinking shows High, the level Hermes sends instead of Extra high. Set here, since
            // its chat is made just above.
            threads["scribe"]?.model = ChatModel(name: "x-ai/grok-5", provider: "openrouter", reasoning: .xhigh)
            threads["scribe"]?.modelProviders = Demo.models(now: now)
            // The outbox: Atlas has a message the gateway turned down, with Retry, Edit and Delete,
            // and Tutor's chat is reconnecting with one waiting to send. Tutor comes back a few
            // seconds after you open it or write to it, and what waits goes, in order.
            threads["atlas"]?.queue.append(
                QueuedMessage(
                    id: "demo-not-sent", text: "Can you add the search numbers to Monday's update?",
                    outbox: .failed, failure: "Too many messages are waiting. Try again in a moment."))
            threads["tutor"]?.queue.append(
                QueuedMessage(
                    id: "demo-waiting", text: "Can you give me five practice questions on what we covered?",
                    outbox: .waiting))
            threads["tutor"]?.showDemoReconnecting()
            threads["scribe"]?.receive(
                ClarifyPrompt(
                    id: "demo-question", sessionID: "sample",
                    questions: [
                        .init(
                            id: "headline", text: "Which headline should lead the launch post?",
                            choices: ["Search that keeps up", "Find anything in your docs", "Something else"],
                            allowsMultiple: false)
                    ]))
            threads["scribe"]?.showDemo(DemoConnections.request)
            // Ledger holds the rest of what can need you, so only three Bots do.
            threads["ledger"]?.receive(
                SecretPrompt(
                    id: "demo-sudo", sessionID: "sample", kind: .sudo(command: "sudo systemctl restart invoice-worker"))
            )
            threads["ledger"]?.receive(
                SecretPrompt(
                    id: "demo-secret", sessionID: "sample",
                    kind: .secret(
                        name: "STRIPE_API_KEY", message: "Stripe API key for invoicing",
                        help: "A restricted key from Stripe's dashboard, under Developers › API keys.")))
            for prompt in Demo.vaultPrompts { threads["ledger"]?.receive(prompt) }
            // Shows the warning a gateway on plain http gets.
            threads["ledger"]?.gateway = { try? GatewayAddress(parsing: "http://192.168.1.20:9119") }
            // Marked unread from an earlier reply, to come back to: a dot, and opening it goes there.
            if let ledger = threads["ledger"] {
                ledger.markUnread(from: ledger.state.items.first { $0.isReply })
            }
            threads["finch"] = ChatThread.sample("finch", state: ThreadState(history: [], running: false))
            // Scout's last reply was stopped, and two messages wait, held, behind it.
            // An hour before, Scout found time for calls in your iPhone's calendar (Phone access).
            DemoHeldQueue.show(
                in: &threads, stoppedAt: ago(3 * 1440),
                after: DemoPhoneChat.longHistory(endingAt: ago(3 * 1440 + 120))
                    + DemoPhoneChat.history(endingAt: ago(3 * 1440 + 60)))
            for thread in threads.values { thread.playsDemoReplies = true }
            DemoApprovals.show(in: threads)
            return threads
        }

        /// Made-up logins, a card and an address; there is no secret behind any of them.
        var vaultItems: [VaultItem] {
            let added = ISO8601DateFormatter().string(from: ago(9 * 24 * 60))
            return [
                VaultItem(
                    id: "demo-login", kind: "login", label: "Example Mail", origin: "https://mail.example.com",
                    createdAt: added, identifier: "demo-user@example.com", identifierType: "email", hasOtp: true),
                VaultItem(
                    id: "demo-team", kind: "login", label: "Example Docs", origin: "https://docs.example.com",
                    createdAt: added, identifier: "demo-user", identifierType: "username", backend: "bitwarden"),
                VaultItem(id: "demo-card", kind: "payment", label: "Demo test card", createdAt: added),
                VaultItem(id: "demo-address", kind: "address", label: "1 Example Street", createdAt: added),
            ]
        }

        static let vaultSources = [
            VaultSource(
                name: "local", displayName: "Hermes vault", enabled: true, needsUnlock: false, unlocked: true,
                installed: true),
            VaultSource(
                name: "bitwarden", displayName: "Bitwarden", enabled: true, needsUnlock: true, unlocked: true,
                installed: true),
            VaultSource(
                name: "onepassword", displayName: "1Password", enabled: true, needsUnlock: true, unlocked: false,
                installed: false),
        ]

        static let vaultPrompts = [
            VaultPrompt(
                id: "demo-unlock", sessionID: "sample", kind: .unlock(backend: "bitwarden", displayName: "Bitwarden")),
            VaultPrompt(
                id: "demo-save", sessionID: "sample",
                kind: .saveLogin(origin: "https://billing.example.com", site: "billing.example.com")),
            VaultPrompt(id: "demo-code", sessionID: "sample", kind: .code(site: "billing.example.com", hint: nil)),
        ]

        static let skills = [
            Skill(
                name: "web-research", description: "Search the web and summarise sources with links",
                category: "research",
                usage: 41, provenance: "bundled"),
            Skill(
                name: "release-notes", description: "Draft release notes from merged pull requests",
                category: "writing", usage: 12, provenance: "agent"),
            Skill(
                name: "postgres-migrations", description: "Write and check safe database migrations",
                category: "engineering", usage: 7, provenance: "hub"),
            Skill(
                name: "linkedin-post", description: "Turn notes into a LinkedIn post in the house style",
                category: "writing", enabled: false, usage: 0, provenance: "agent"),
        ]

        static let commands = [
            SlashCommand(
                name: "/web-research", description: "Search the web and summarise sources with links", kind: .skill),
            SlashCommand(
                name: "/release-notes", description: "Draft release notes from merged pull requests", kind: .skill),
            SlashCommand(
                name: "/postgres-migrations", description: "Write and check safe database migrations", kind: .skill),
            SlashCommand(
                name: "/btw", description: "Ask a side question without interrupting", kind: .command),
            SlashCommand(name: "/reasoning", description: "Show or set how hard the agent thinks", kind: .command),
            SlashCommand(name: "/status", description: "Show session, model and token status", kind: .command),
            SlashCommand(name: "/usage", description: "Show token usage and cost for this session", kind: .command),
            SlashCommand(name: "/retry", description: "Send your last message again", kind: .command),
            SlashCommand(name: "/undo", description: "Remove the last exchange", kind: .command),
            SlashCommand(name: "/compress", description: "Summarise the conversation to free context", kind: .command),
        ]

        /// The demo's catalog. The Claude login is near its weekly limit, so chats and rooms warn.
        static func models(now: Date, weekUsed: Double = 91) -> [ModelProvider] {
            [
                ModelProvider(
                    slug: "anthropic", name: "Anthropic",
                    models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
                    limits: [
                        PlanLimit(label: "Current session", usedPercent: 34, resetsAt: now + 2 * 3600 + 10 * 60),
                        PlanLimit(label: "Current week", usedPercent: weekUsed, resetsAt: now + 3 * 86_400 + 5 * 3600),
                        PlanLimit(
                            label: "Opus week", usedPercent: 62, resetsAt: now + 4 * 86_400 + 5 * 3600, scope: .model),
                    ]),
                ModelProvider(
                    slug: "openrouter", name: "OpenRouter", models: ["x-ai/grok-5", "deepseek/deepseek-v4"],
                    withoutReasoning: ["deepseek/deepseek-v4"],
                    declaredLevels: ["x-ai/grok-5": [.low, .medium, .high]]),
            ]
        }

        static let chartPath = "/home/hermes/.hermes/profiles/ops/cache/cpu-overnight.png"
        /// What Ops is working on when the demo opens.
        static let opsTask = "Find what's filling the disk on db-1."

        private var opsChat: [HistoryMessage] {
            [
                HistoryMessage(role: "user", text: "How did the servers do overnight?"),
                HistoryMessage(role: "tool", name: "terminal", context: "ssh web-1 uptime && df -h /"),
                HistoryMessage(role: "tool", name: "image_generate", context: "CPU chart, last 12 hours"),
                HistoryMessage(
                    role: "user",
                    text: """
                        [IMPORTANT: Background process proc_demo completed normally (exit code 0).
                        Command: ./verify-backups.sh --all
                        Output:
                        web-1: backup verified
                        web-2: backup verified
                        db-1: backup verified
                        ]
                        """,
                    displayKind: "process_complete",
                    displayText: "Background Process Finished: ./verify-backups.sh --all"),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        All 3 servers healthy, backups verified.
                        web-1: CPU peaked at 61% during the 03:00 backup.
                        web-2: under 40% all night.
                        db-1: disk at 78%, up from 74% yesterday.
                        MEDIA:\(Demo.chartPath)
                        """),
                // A reply to two lines of the report, each answered under its quote.
                HistoryMessage(
                    role: "user",
                    text: """
                        > Ops: web-1: CPU peaked at 61% during the 03:00 backup.

                        Fine, leave the backup where it is.

                        > Ops: db-1: disk at 78%, up from 74% yesterday.

                        What did its bigger disk cost us in October?
                        """),
                HistoryMessage(
                    role: "tool", name: "message_agent", context: "ledger", toolCallId: "demo-ask-ledger",
                    args: ["target": "ledger", "message": "What did db-1's extra 200 GB of disk cost in October?"]),
                HistoryMessage(role: "assistant", text: "I've asked Ledger, who keeps the invoices."),
                // A long answer Hermes cut to nothing on the way back (hermes-agent#152075).
                HistoryMessage(
                    role: "user",
                    text: Self.delivery(to: "ledger", output: "[… output truncated — showing last 0 chars]"),
                    displayKind: "process_complete"),
                HistoryMessage(
                    role: "assistant",
                    text: "Ledger finished, but its answer didn't reach me. It's in Ledger's chat."),
            ]
        }

        /// What Atlas asked Forge for.
        static let forgeTask = """
            Index the docs nightly into Turbopuffer and query it first, with the current search as the \
            fallback. The plan is in docs/search/turbopuffer-trial.md.
            """

        /// What Hermes tells a Bot when another Bot's answer comes back (`bot_mode_dm.py --run-delivery`).
        static func delivery(to profile: String, output: String) -> String {
            """
            [IMPORTANT: Background process proc_demo_\(profile) completed normally (exit code 0).
            Command: python3 ~/.hermes/hermes-agent/tools/bot_mode_dm.py --run-delivery --profile-home \
            ~/.hermes/profiles/\(profile) hermes -p \(profile)
            Output:
            \(output)
            ]
            """
        }

        /// The demo's CPU chart: hourly bars over twelve hours, drawn here so the demo needs no files.
        static func chart() -> Data? {
            let (width, height) = (1200, 640)
            guard
                let context = CGContext(
                    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return nil }
            context.setFillColor(CGColor(red: 0.98, green: 0.98, blue: 0.99, alpha: 1))
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            context.setFillColor(CGColor(red: 0.88, green: 0.89, blue: 0.91, alpha: 1))
            for line in 1...4 { context.fill(CGRect(x: 80, y: 60 + line * 120, width: 1060, height: 2)) }
            let load: [Double] = [22, 18, 16, 61, 34, 19, 17, 21, 28, 35, 38, 31]
            for (hour, percent) in load.enumerated() {
                let peak = percent > 50
                context.setFillColor(
                    peak
                        ? CGColor(red: 0.95, green: 0.55, blue: 0.2, alpha: 1)
                        : CGColor(red: 0.43, green: 0.48, blue: 1, alpha: 1))
                let barHeight = Int(percent / 70 * 480)
                context.fill(CGRect(x: 110 + hour * 86, y: 60, width: 54, height: barHeight))
            }
            guard let image = context.makeImage() else { return nil }
            let output = NSMutableData()
            guard
                let destination = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil)
            else { return nil }
            CGImageDestinationAddImage(destination, image, nil)
            return CGImageDestinationFinalize(destination) ? output as Data : nil
        }

        /// Spreads a scripted chat's messages evenly between two times, as the gateway dates them.
        private func dated(_ messages: [HistoryMessage], from start: Date, to end: Date) -> [HistoryMessage] {
            let step = messages.count > 1 ? end.timeIntervalSince(start) / Double(messages.count - 1) : 0
            return messages.enumerated().map { index, message in
                HistoryMessage(
                    role: message.role, text: message.text, name: message.name, context: message.context,
                    toolCallId: message.toolCallId,
                    timestamp: start.addingTimeInterval(step * Double(index)).timeIntervalSince1970,
                    rowId: message.rowId, reactions: message.reactions, displayKind: message.displayKind,
                    displayText: message.displayText, args: message.args)
            }
        }

        /// Uneven rows exercise scrolling without copying anyone’s actual conversations.
        private var olderHistory: [HistoryMessage] {
            guard longConversations else { return [] }
            return (1...80).flatMap { index in
                let paragraph =
                    "Archive item \(index). This is a made-up review of a change to the search service. "
                    + "The checks cover indexing, fallbacks and a staged rollout."
                var reply = Array(repeating: paragraph, count: index % 9 + 1).joined(separator: "\n\n")
                // Every third review carries the lists, tables and code a working chat is full of.
                if index % 3 == 0 {
                    reply += """


                        **What changed**
                        - Indexing moved to a nightly job, with a manual run for urgent fixes.
                        - The fallback now answers within 300 ms, or the old search takes over.
                          - Timeouts are logged with the query, so slow ones can be replayed.
                        - Rollout goes to 5%, then 25%, then everyone.

                        | Check | Before | After |
                        | --- | ---: | ---: |
                        | Median query | 180 ms | 95 ms |
                        | Slowest 1% | 1.4 s | 410 ms |
                        | Index size | 2.1 GB | 1.3 GB |

                        ```
                        search reindex --since 2d --dry-run
                        ```
                        """
                }
                return [
                    HistoryMessage(role: "user", text: "Review archive item \(index)."),
                    HistoryMessage(role: "tool", name: "read_file", context: "reviews/item-\(index).md"),
                    HistoryMessage(role: "tool", name: "web_search", context: "search rollout checklist \(index)"),
                    HistoryMessage(role: "assistant", text: "## Review \(index)\n\n" + reply),
                ]
            }
        }

        private var atlasChat: [HistoryMessage] {
            [
                HistoryMessage(
                    role: "user",
                    text: "Compare the three vector databases we shortlisted for docs search and pick one."),
                HistoryMessage(
                    role: "tool", name: "web_search", context: "pgvector vs Qdrant vs Turbopuffer pricing",
                    toolCallId: DemoRichReplies.pricingSearch),
                HistoryMessage(role: "tool", name: "read_file", context: "docs/search/requirements.md"),
                HistoryMessage(
                    role: "tool", name: "web_search", context: "Turbopuffer namespace limits",
                    toolCallId: DemoRichReplies.limitsSearch),
                HistoryMessage(role: "tool", name: "delegate_task", context: "3 helpers"),
                // Helpers' results, as Hermes stores them: one notice for the batch, one block a task.
                HistoryMessage(
                    role: "user", text: Self.atlasHelpers, displayKind: "async_delegation_complete",
                    displayText: "Subagent Tasks Completed: Price pgvector on our Postgres (3 tasks)"),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        **Turbopuffer** fits best: it's the cheapest at our size, and search stays fast with \
                        the 40k pages we index today.

                        | | Runs on | Cost for us | Watch out for |
                        | --- | --- | ---: | --- |
                        | **pgvector** | our Postgres | nothing extra | index builds slow the database our app leans on |
                        | **Qdrant** | a server we run | ~$40 a month | one more server to watch |
                        | **Turbopuffer** | object storage | ~$6 a month | newer, with a smaller community: see [their limits](https://docs.example.com/search/limits) |

                        I'd start with a two-week trial behind the existing search box. Want me to draft the \
                        plan for Forge?
                        """),
                HistoryMessage(
                    role: "user",
                    text:
                        "Yes, and keep the old search as a fallback. Our limits are on https://docs.example.com/search",
                    reactions: [Reaction(emoji: "👍", byAgent: true)]),
                HistoryMessage(role: "tool", name: "write_file", context: "docs/search/turbopuffer-trial.md"),
                // Atlas messages other Bots, as Hermes stores the calls.
                HistoryMessage(
                    role: "tool", name: "message_agent", context: "forge", toolCallId: "demo-ask-forge",
                    args: ["target": "forge", "message": .string(Self.forgeTask)]),
                HistoryMessage(
                    role: "tool", name: "message_agent", context: "scribe", toolCallId: "demo-tell-scribe",
                    args: [
                        "target": "scribe", "expects_reply": false,
                        "message":
                            "FYI for the release notes: docs search starts a two-week Turbopuffer trial this week.",
                    ]),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        Done. The plan is in `\(DemoDocuments.trialPlanPath)` and I've asked Forge to start on it.

                        ## Trial plan
                        - Index the docs nightly into Turbopuffer.
                        - Query Turbopuffer first, and fall back to the current search if it errors or takes \
                        over 300 ms.
                        - Compare both for two weeks on [the search dashboard](https://docs.example.com/search/stats).

                        > Keep the old search as a fallback.

                        That stays as you asked, so nobody notices if the trial misbehaves.
                        """,
                    reactions: [Reaction(emoji: "🎉", byAgent: false)]),
                // Forge's answer, as the background process that waited for it reports it.
                HistoryMessage(
                    role: "user",
                    text: Self.delivery(
                        to: "forge",
                        output:
                            #"{"outcome": "@forge answered.", "reply": "Started: the nightly job is in `jobs/index-docs.ts`, and the fallback has a test. The search index migration needs a database migration on staging, which I've asked for.", "status": "settled", "delivery_id": "demo"}"#
                    ),
                    displayKind: "process_complete"),
                HistoryMessage(
                    role: "assistant",
                    text:
                        "Forge has started: the nightly job is written and the fallback is tested. It needs your OK in its chat to run the migration on staging."
                ),
                // What a routine set to post in the chat leaves there, as Hermes stores it.
                HistoryMessage(
                    role: "user",
                    text: """
                        [Cronjob "Competitor pricing watch" output — scheduled job, not the user. Review it, act \
                        on anything that needs action, and summarize for the chat.]

                        Northwind cut its Team plan from $12 to $10 a seat. The other two pages haven't changed.
                        """,
                    displayKind: "internal_notification"),
                HistoryMessage(
                    role: "assistant",
                    text:
                        "Northwind is now $2 a seat under us on Team. Nothing to do yet; I'll tell you if Pro moves too."
                ),
            ]
        }

        private static let atlasHelpers = """
            [ASYNC DELEGATION BATCH COMPLETE — deleg_demo]
            A background fan-out unit you dispatched earlier — 3 subagent(s) — has finished; its consolidated \
            results are below.

            Dispatched: 2026-11-17 10:02:11 (2m40s ago)
            Role: leaf   Model: claude-sonnet-5-5   Total duration: 158.2s

            --- ✓ TASK 1/3: Price pgvector on our Postgres  (status=completed, api_calls=9, 96.4s) ---
            **Nothing extra** to pay: it runs in the database we have.
            - Index builds took **11 minutes** for 40k pages on a copy of production.
            - The app's p95 went from 80 ms to 210 ms while they ran.

            --- ✓ TASK 2/3: Price Qdrant on a server we run  (status=completed, api_calls=7, 81.0s) ---
            About **$40 a month** for the smallest server that holds our index, plus one more thing to patch.

            --- ✗ TASK 3/3: Load-test Turbopuffer with our queries  (status=failed, 158.2s) ---
            (failed: the trial key ran out of requests)
            Partial output:
            The first 2,000 queries came back in **under 40 ms** at p95.
            """

        private var forgeChat: [HistoryMessage] {
            [
                // Another Bot's message, as Hermes stores it.
                HistoryMessage(
                    role: "user",
                    text: """
                        Message from 🤖 Atlas (@atlas): \(Self.forgeTask)
                        """,
                    displayKind: "internal_notification"),
                HistoryMessage(role: "tool", name: "read_file", context: "docs/search/turbopuffer-trial.md"),
                HistoryMessage(role: "tool", name: "write_file", context: "jobs/index-docs.ts"),
                // A helper writes the fallback's test in a worktree of its own (`DemoBranches`).
                HistoryMessage(role: "tool", name: "delegate_task", context: "1 helper"),
                HistoryMessage(role: "tool", name: "write_file", context: "search/fallback.test.ts"),
                HistoryMessage(role: "tool", name: "terminal", context: "npm test -- search"),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        Started: the nightly job is in `jobs/index-docs.ts`, and the fallback has a test. The \
                        search index migration needs a database migration on staging, which I've asked for.

                        I merged \(DemoTrackedLinks.pullRequest) into main, so the docs index now builds every \
                        night. The flaky search test is still open as \(DemoTrackedLinks.issue), and the batch size \
                        comes from \(DemoTrackedLinks.page).

                        Next:

                        - Re-run the backfill on staging once \(DemoTrackedLinks.openPullRequest) is reviewed.
                        - Watch query times on [the search dashboard](\(DemoTrackedLinks.dashboard)) for a week, \
                        then switch the default.
                        - Close \(DemoTrackedLinks.issue) if the test passes ten runs in a row.

                        The index uses `pages.body_tsv`, so nothing changes for readers until then; Ivy asked for \
                        the numbers in [the search dashboard](\(DemoTrackedLinks.dashboard)) and \
                        \(DemoTrackedLinks.longPage) before Friday.

                        | Check | Result | Link |
                        |---|---|---|
                        | Index build | 4 min | \(DemoTrackedLinks.pullRequest) |
                        | Search test | Flaky | \(DemoTrackedLinks.issue) |
                        | Batch size | 5,000 rows | \(DemoTrackedLinks.page) |
                        """),
                // A card a plugin posted, as Hermes stores it: the line is for the model, the words for people.
                HistoryMessage(
                    role: "user", text: "[pr-watch posted a card 3f9a2c41d07be85e]", displayKind: "plugin_card",
                    displayText:
                        "Pull request #214 is open: lint, unit tests and typecheck passed. Two browser tests are still running."
                ),
                // A message you sent while it worked, as a compaction leaves it: still wrapped for the
                // model, its kind gone (`GatewayTurn.steerWords`). It reads as your quote-reply.
                HistoryMessage(
                    role: "user",
                    text: """
                        [OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this \
                        position; not tool output and not a new delivery when replayed from conversation history]
                        > Forge: The search index migration needs a database migration on staging, which I've asked for.

                        Keep the old index until the new one is checked.
                        [/OUT-OF-BAND USER MESSAGE]
                        """),
                HistoryMessage(
                    role: "user",
                    text: "Add the search index migration and run it on staging.\n\n@file:\(DemoDocuments.specPath)"),
                HistoryMessage(role: "tool", name: "write_file", context: "migrations/0042_search_index.sql"),
                HistoryMessage(role: "tool", name: "terminal", context: "npm test -- search"),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        The migration adds a GIN index on `pages.body_tsv` and backfills it in batches of \
                        5,000, so staging stays responsive. Tests pass.

                        Running it on staging needs your OK.
                        """),
            ]
        }

        var roomContact: Contact {
            var contact = Contact(room: roomSummary)
            contact.preview = "Forge: The migration ran on staging, so search is ready for Thursday."
            contact.lastActive = ago(30)
            return contact
        }

        var room: RoomThread {
            var seq = 0
            func event(
                _ kind: String, from actor: JSONValue, _ text: String, minutesAgo: Double, id: String? = nil,
                extra: [String: JSONValue] = [:]
            ) -> JSONValue {
                seq += 1
                var payload: [String: JSONValue] = ["text": .string(text), "thread_id": "main"]
                payload.merge(extra) { _, new in new }
                if case .string(let author) = actor["id"], kind == "message.member" {
                    payload["member_id"] = .string(author)
                }
                return [
                    "room_id": "launch", "seq": .number(Double(seq)), "event_id": .string(id ?? "demo-\(seq)"),
                    "kind": .string(kind), "actor": actor, "authority_epoch": 1, "payload": .object(payload),
                    "created_at": .number(ago(minutesAgo).timeIntervalSince1970),
                ]
            }
            /// A reply to `question`, in its first round unless said.
            func answering(_ question: String, round: Int = 0) -> [String: JSONValue] {
                ["discussion_event_id": .string(question), "round_index": .number(Double(round))]
            }
            let you: JSONValue = ["kind": "user", "id": "you"]
            func member(_ id: String) -> JSONValue { ["kind": "member", "id": .string(id)] }
            var events = olderHistory.map { message in
                event(
                    message.role == "user" ? "message.user" : "message.member",
                    from: message.role == "user" ? you : member("atlas"), message.text ?? "", minutesAgo: 60)
            }
            // Scribe joined once the post was being written; the room says so.
            seq += 1
            events.append([
                "room_id": "launch", "seq": .number(Double(seq)), "event_id": "demo-scribe-joined",
                "kind": "room.members_changed", "actor": ["kind": "system", "id": "room-control"],
                "payload": [
                    "previous_members": .array(["forge", "atlas"].map(RoomMember.seat)),
                    "members": .array(["forge", "atlas", "scribe"].map(RoomMember.seat)), "expected_revision": 1,
                ],
                "created_at": .number(ago(50).timeIntervalSince1970),
            ])
            events.append(
                event(
                    "message.user", from: you, "Launch is Thursday. What's left?", minutesAgo: 42,
                    id: "demo-question"))
            // Forge leads: it read the question first and gave it to itself and Atlas.
            seq += 1
            events.append([
                "room_id": "launch", "seq": .number(Double(seq)), "event_id": "demo-assignment",
                "kind": "room.assignment", "actor": ["kind": "gateway", "id": "demo"],
                "payload": [
                    "discussion_event_id": "demo-question", "thread_id": "main", "task_id": "demo-routing",
                    "lead_member_id": "forge", "member_ids": ["forge", "atlas"], "fallback": false,
                ],
                "created_at": .number(ago(41).timeIntervalSince1970),
            ])
            events += [
                event(
                    "message.member", from: member("forge"),
                    """
                    Search on Turbopuffer ships behind a flag tomorrow. Staging is waiting on one migration; \
                    the [launch checklist](https://docs.example.com/launch/checklist) has the rest.

                    | Step | Who | State |
                    | --- | --- | --- |
                    | Flag in production | Forge | ready |
                    | Staging migration | you | waiting for your OK |
                    | Launch post | Scribe | final read |
                    """,
                    minutesAgo: 40, extra: answering("demo-question")),
                event(
                    "message.member", from: member("atlas"), DemoWidget.pricingReply, minutesAgo: 38,
                    extra: answering("demo-question")),
                // Sent with a picture and a checklist, which open from the room.
                event(
                    "message.user", from: you, "@scribe how's the post? Here's the hero image and the checklist.",
                    minutesAgo: 33, id: "demo-post",
                    extra: ["attachments": .array(DemoRoomFiles.sent.map(\.manifest))]),
                event(
                    "message.member", from: member("scribe"),
                    """
                    The post is ready for a final read. I kept it under 600 words and led with the search demo.
                    MEDIA:\(DemoDocuments.launchPostPath)
                    """,
                    minutesAgo: 31, extra: answering("demo-post")),
                event(
                    "message.member", from: member("scribe"), DemoMedia.clipReply, minutesAgo: 30,
                    extra: answering("demo-post")),
                // Forge's answer to the first question came after the talk moved on, so it quotes it.
                event(
                    "message.member", from: member("forge"),
                    DemoUnread.roomReply, minutesAgo: 29,
                    extra: answering("demo-question")),
            ]
            let room = RoomThread.sample(
                roomSummary, events: events,
                settings: RoomSettings(
                    purpose: "Ship the Thursday launch", notes: "Staging first. Pricing stays as it is.",
                    routing: .lead, leadID: "forge"),
                approvals: [DemoApprovals.roomApproval],
                // Forge's last message is unread and taller than an iPhone's screen.
                unread: 1)
            room.downloaded = DemoRoomFiles.data
            return room
        }

        private var roomSummary: RoomSummary {
            let members: [JSONValue] = ["forge", "atlas", "scribe"].map {
                ["member_id": .string($0), "profile": .string($0), "handle": .string($0)]
            }
            return RoomSummary([
                "room_id": "launch", "name": "Launch crew", "members": .array(members),
                "updated_at": .number(ago(29).timeIntervalSince1970), "latest_seq": 6,
            ])!
        }
    }
#endif
