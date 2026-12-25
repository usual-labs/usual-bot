#if DEBUG
    import Foundation

    extension AppModel {
        /// The demo's second gateway, "Home": a smaller made-up team, one of them the gateway's own
        /// `default` profile, as every gateway has.
        func showHomeDemo(now: Date) {
            let home = DemoHome(now: now)
            showDemo(
                gateway: DemoHome.gateway, contacts: home.agents, threads: home.threads, rooms: [:],
                routines: Dictionary(uniqueKeysWithValues: home.agents.map { ($0.id, RoutineList.sample([])) }),
                skills: Dictionary(uniqueKeysWithValues: home.agents.map { ($0.id, SkillList.sample([])) }),
                vaults: [:], apps: [:])
            // Work going on after a reply: Garden's routine runs in a session of its own, and Hermes
            // left a command running in the background.
            runningRoutines.showDemo(["garden"])
            showDemoInbox(now: now)
            snoozes.showDemo(until: [:])
            pauses.showDemo([:])
            // No Bot here uses the iPhone yet, so its Phone pages start with every switch off.
            phone.showDemo([:])
            // Every demo Bot has a computer that's on (`BotScreen.demo`); Errands' chat asks you to it.
            for thread in threads.values { thread.computerReady = true }
            showDemoMainBotTerminal()
            showDemoVoice()
        }
    }

    @MainActor
    struct DemoHome {
        static let gateway = try! GatewayAddress(parsing: "https://home.example.com")

        let now: Date

        private func ago(_ minutes: Double) -> Date { now.addingTimeInterval(-minutes * 60) }

        var agents: [Contact] {
            [
                agent(
                    "default", "Hermes", preview: "The heating's back on the winter schedule", minutesAgo: 3,
                    about: "Runs the house: heating, lights and the shopping list."),
                agent(
                    "pantry", "Pantry", preview: "Three dinners for this week, all under 30 minutes", minutesAgo: 50,
                    about: "Plans meals from what's in the fridge and writes the shopping list."),
                agent(
                    "garden", "Garden", preview: "Frost tonight: cover the lemon tree", minutesAgo: 8 * 60,
                    about: "Keeps the watering schedule and warns about the weather."),
                agent(
                    "travel", "Travel", preview: "Find me a train to Lyon on Friday morning.", minutesAgo: 30,
                    about: "Books trains and hotels, and keeps the trip plans."),
                agent(
                    "post", "Post", preview: "Did the parcel from Berlin arrive?", minutesAgo: 70,
                    about: "Tracks parcels and the post."),
                agent(
                    "errands", "Errands", preview: Self.errandsAsk, minutesAgo: 6,
                    about: "Orders the shopping and household things online."),
                agent(
                    "music", "Music", preview: "Make a playlist for Sunday's dinner.", minutesAgo: 20,
                    about: "Plays music around the house and makes playlists."),
            ]
        }

        static let errandsAsk =
            "The grocer's checkout wants you to sign in and confirm the payment before it places the order."

        private func agent(_ id: String, _ name: String, preview: String, minutesAgo: Double, about: String) -> Contact
        {
            Contact(
                id: id, name: name, preview: preview, lastActive: ago(minutesAgo), chatID: "demo-home-\(id)",
                details: AgentDetails(
                    profile: id, description: about, model: "claude-haiku-5-5", provider: "anthropic", skillCount: 4))
        }

        var threads: [Contact.ID: ChatThread] {
            let hermes = ChatThread.sample(
                "default",
                state: ThreadState(
                    history: [
                        HistoryMessage(
                            role: "user", text: "It's getting cold. Put the heating back on the winter schedule.",
                            timestamp: ago(5).timeIntervalSince1970),
                        HistoryMessage(role: "tool", name: "home_assistant", context: "climate.set_schedule winter"),
                        HistoryMessage(
                            role: "assistant",
                            text: """
                                The heating's back on the **winter schedule**: 21° from 6:30 to 9:00 and from \
                                17:00 to 22:30, and 16° overnight.
                                """, timestamp: ago(3).timeIntervalSince1970),
                    ], running: false))
            hermes.unreadCount = 1
            hermes.playsDemoReplies = true
            hermes.runningProcesses = [
                BackgroundProcess(
                    id: "demo-boiler-watch", command: "./watch-boiler.sh --until-temp 21", startedAt: ago(12),
                    output: "00:41 living room 19.2°\n00:46 living room 19.8°\n00:51 living room 20.3°")
            ]
            let pantry = ChatThread.sample(
                "pantry",
                state: ThreadState(
                    history: [
                        HistoryMessage(
                            role: "user", text: "What can I cook this week with what's in the fridge?",
                            timestamp: ago(52).timeIntervalSince1970),
                        HistoryMessage(
                            role: "assistant",
                            text: """
                                Three dinners, all under 30 minutes:

                                - Leek and potato soup
                                - Chickpea curry with the spinach
                                - Omelettes with the last of the mushrooms

                                You'd only need to buy coriander and a lemon.
                                """, timestamp: ago(50).timeIntervalSince1970),
                    ], running: false))
            pantry.playsDemoReplies = true
            // Errands filled the basket on its computer and stopped at the shop's sign-in, so its chat
            // asks you to the computer: the card over the message box, and Waiting on you.
            let errands = ChatThread.sample(
                "errands",
                state: ThreadState(
                    history: [
                        HistoryMessage(
                            role: "user", text: "Order the shopping list from the grocer for Saturday morning.",
                            timestamp: ago(11).timeIntervalSince1970),
                        HistoryMessage(role: "tool", name: "browser_navigate", context: "grocer.example.com"),
                        HistoryMessage(role: "tool", name: "computer_use", context: "click “Checkout”"),
                        HistoryMessage(
                            role: "assistant",
                            text: "Everything on the list is in the basket, and Saturday 9:00–10:00 is held. "
                                + Self.errandsAsk + " Take over on my computer, then tell me to carry on.",
                            timestamp: ago(6).timeIntervalSince1970),
                    ], running: false))
            var threads = ["default": hermes, "pantry": pantry, "errands": errands]
            for id in ["garden", "travel", "post", "music"] {
                threads[id] = ChatThread.sample(id, state: ThreadState(history: [], running: false))
            }
            DemoFailures.showHome(threads, now: now)
            return threads
        }
    }
#endif
