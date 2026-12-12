#if DEBUG
    import Foundation

    /// Bring Over in the demo: two Grok Bot exports, Scout's and Penny's, already added. Sending them
    /// plays the main Bot running the importer, then Scout and Penny join with their routines
    /// paused. Only the Home gateway has a main Bot (`default`); Work shows it missing.
    enum DemoBringOver {
        static var files: [Attachment] {
            [
                Attachment(name: "Scout.json", data: Data(scout.utf8)),
                Attachment(name: "Penny.json", data: Data(penny.utf8)),
            ]
        }

        /// 9 notes, 5 skills, 3 routines on a schedule and one on Slack.
        static let scout = """
            {"format": "grok-bot-export", "version": 1, "bots": [{
              "name": "Scout", "title": "Lead researcher",
              "instructions": "Find and qualify sales leads. Keep each to three lines: who, why now, next step.",
              "memories": ["The team sells to clinics with 5 to 50 staff", "Leads from referrals close fastest",
                "Skip anyone already in the CRM", "The sales call slot is Tuesday afternoon",
                "Q1 focus is the Benelux"],
              "user_facts": ["Your name is Sam", "You're in Amsterdam (Europe/Amsterdam)",
                "You like short lists, not paragraphs", "You read the digest before 9"],
              "skills": [
                {"name": "Qualify a lead", "description": "When a new lead comes in", "instructions": "Check size, fit and timing."},
                {"name": "Company brief", "description": "Before a call", "instructions": "One paragraph on the company."},
                {"name": "Find the decision maker", "description": "When a lead fits", "instructions": "Name and role."},
                {"name": "Draft an intro", "description": "After qualifying", "instructions": "Three sentences, no jargon."},
                {"name": "Weekly pipeline", "description": "On Fridays", "instructions": "Every open lead by stage."}
              ],
              "routines": [
                {"name": "Morning lead digest", "instruction": "List yesterday's new leads, qualified.",
                 "trigger": "schedule", "schedule_cron": "0 8 * * 1-5", "schedule_text": "Weekdays at 8:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "Friday pipeline review", "instruction": "Run Weekly pipeline.",
                 "trigger": "schedule", "schedule_cron": "0 16 * * 5", "schedule_text": "Fridays at 16:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "Monthly market scan", "instruction": "Look for new clinics opening in the Benelux.",
                 "trigger": "schedule", "schedule_cron": "0 9 1 * *", "schedule_text": "The 1st at 9:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "New lead in #sales", "instruction": "Qualify the lead posted and reply in the thread.",
                 "trigger": "slack", "trigger_details": "#sales, messages with a link"}
              ],
              "apps": [{"name": "Web search", "mcp_url": "https://search.example.com/mcp"}]
            }]}
            """

        /// 9 notes, 4 skills, 3 routines on a schedule and one on GitHub.
        static let penny = """
            {"format": "grok-bot-export", "version": 1, "bots": [{
              "name": "Penny", "title": "Bookkeeper",
              "instructions": "Keep the books tidy: invoices, reminders and a weekly cash summary.",
              "memories": ["Invoices go out on the 1st", "Clients pay within 30 days",
                "The accountant wants receipts by the 5th", "VAT is filed every quarter",
                "The bank account ends in 4410"],
              "user_facts": ["Your name is Sam", "You're in Amsterdam (Europe/Amsterdam)",
                "You approve anything over 500 euros", "You prefer euros with no decimals"],
              "skills": [
                {"name": "Draft an invoice", "description": "When work is done", "instructions": "From the hours log."},
                {"name": "Payment reminder", "description": "When an invoice is late", "instructions": "Friendly, short."},
                {"name": "Cash summary", "description": "On Fridays", "instructions": "In, out and what's due."},
                {"name": "Receipt check", "description": "Before the 5th", "instructions": "List what's missing."}
              ],
              "routines": [
                {"name": "Invoice reminders", "instruction": "Remind clients whose invoices are late.",
                 "trigger": "schedule", "schedule_cron": "0 9 * * 1", "schedule_text": "Mondays at 9:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "Weekly cash summary", "instruction": "Run Cash summary.",
                 "trigger": "schedule", "schedule_cron": "0 17 * * 5", "schedule_text": "Fridays at 17:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "Month-end close", "instruction": "Run Receipt check and list what's left to close.",
                 "trigger": "schedule", "schedule_cron": "0 9 28 * *", "schedule_text": "The 28th at 9:00",
                 "timezone": "Europe/Amsterdam"},
                {"name": "Pricing change", "instruction": "Update the forecast when the prices change.",
                 "trigger": "github", "trigger_details": "pricing.json in the website repository"}
              ],
              "apps": []
            }]}
            """

        /// The main Bot's answer once the importer has run.
        static let summary = """
            Scout and Penny are here, each a Bot of its own.

            - **What they know about you:** 18 notes.
            - **Skills:** 9.
            - **Routines:** 6, all paused, so nothing runs twice while Grok Bot still has them.

            Two didn't come over: Scout's Slack trigger and Penny's GitHub trigger. Routines here can't \
            start on those, so I saved their instructions in each Bot's import notes. Ask me and I'll help \
            rebuild them.
            """

        /// A Bot as the import leaves it: its routines paused, named as the importer names them.
        static func bot(_ name: String, about: String, skills: [String], routines: [(String, String, String)])
            -> (contact: Contact, routines: [Routine], skills: [Skill])
        {
            let id = BringOverNames.profile(for: name)
            let contact = Contact(
                id: id, name: name, preview: nil, chatID: "demo-home-\(id)",
                details: AgentDetails(
                    profile: id, description: about, model: "claude-haiku-5-5", provider: "anthropic",
                    skillCount: skills.count))
            let list = routines.enumerated().map { index, routine in
                Routine(
                    id: "\(id)-import-\(index + 1)", name: "\(name): \(routine.0)", schedule: routine.1, isOn: false,
                    prompt: "Imported from Grok Bot.", scheduleText: routine.2,
                    timeZone: TimeZone(identifier: "Europe/Amsterdam"))
            }
            return (contact, list, skills.map { Skill(name: $0, description: "Imported from Grok Bot.") })
        }

        static var arrivals: [(contact: Contact, routines: [Routine], skills: [Skill])] {
            [
                bot(
                    "Scout", about: "Finds and qualifies sales leads.",
                    skills: [
                        "Qualify a lead", "Company brief", "Find the decision maker", "Draft an intro",
                        "Weekly pipeline",
                    ],
                    routines: [
                        ("Morning lead digest", "0 8 * * 1-5", "Weekdays at 8:00"),
                        ("Friday pipeline review", "0 16 * * 5", "Fridays at 16:00"),
                        ("Monthly market scan", "0 9 1 * *", "The 1st at 9:00"),
                    ]),
                bot(
                    "Penny", about: "Keeps the books: invoices, reminders and cash.",
                    skills: ["Draft an invoice", "Payment reminder", "Cash summary", "Receipt check"],
                    routines: [
                        ("Invoice reminders", "0 9 * * 1", "Mondays at 9:00"),
                        ("Weekly cash summary", "0 17 * * 5", "Fridays at 17:00"),
                        ("Month-end close", "0 9 28 * *", "The 28th at 9:00"),
                    ]),
            ]
        }
    }

    extension AppModel {
        /// The demo main Bot takes the files, runs the importer for each Bot, and answers with what
        /// came over; then Scout and Penny join, their routines paused.
        func playDemoBringOver(_ preview: GrokBotPreview, text: String, files: [Attachment], in main: Contact) {
            let thread = thread(for: main)
            let refs = files.map { thread.demoRef(for: $0) }
            thread.state.sendLocally(([text] + [refs.map(\.line).joined(separator: "\n")]).joined(separator: "\n\n"))
            var script: [(pause: Double, type: String, payload: JSONValue)] = [
                (0.4, "thinking.delta", ["text": "(¬‿¬) reading the exports..."])
            ]
            for (index, bot) in preview.bots.enumerated() {
                let profile = BringOverNames.profile(for: bot.name)
                let source = refs.first { $0.name == bot.file }?.path ?? bot.file
                let commands = [
                    (
                        "hermes profile create \(profile) --clone --no-alias",
                        "Profile '\(profile)' created at /home/hermes/.hermes/profiles/\(profile)"
                    ),
                    (
                        "hermes -p \(profile) migrate grok-bot --source \(source) --bot \"\(bot.name)\" --yes",
                        "Imported \(bot.notes) memories, \(bot.skills) skills and \(bot.routines) routines (paused)."
                    ),
                ]
                for (step, command) in commands.enumerated() {
                    let id: JSONValue = .string("demo-bring-over-\(index)-\(step)")
                    script.append(
                        (
                            0.6, "tool.start",
                            [
                                "tool_id": id, "name": "terminal", "context": .string(command.0),
                                "args": ["command": .string(command.0)],
                            ]
                        ))
                    script.append(
                        (
                            1.1, "tool.complete",
                            [
                                "tool_id": id, "duration_s": 1.1,
                                "result": ["output": .string(command.1), "exit_code": 0],
                            ]
                        ))
                }
            }
            let words = DemoBringOver.summary.split(separator: " ", omittingEmptySubsequences: false)
            for (index, chunk) in stride(from: 0, to: words.count, by: 6).enumerated() {
                let piece = words[chunk..<min(chunk + 6, words.count)].joined(separator: " ")
                let text = (index == 0 ? "" : " ") + piece
                script.append((index == 0 ? 0.8 : 0.12, "message.delta", ["text": .string(text)]))
            }
            script.append((0.3, "message.complete", [:]))
            Task { [weak self, weak thread] in
                for step in script {
                    try? await Task.sleep(for: .seconds(step.pause))
                    thread?.apply(GatewayEvent(type: step.type, sessionID: "sample", seq: nil, payload: step.payload))
                }
                self?.addDemoArrivals()
            }
        }

        /// Scout and Penny, as the import leaves them.
        func addDemoArrivals() {
            for arrival in DemoBringOver.arrivals where !contacts.contains(where: { $0.id == arrival.contact.id }) {
                addDemoBot(arrival.contact)
                routineLists[arrival.contact.id] = RoutineList.sample(arrival.routines, profile: arrival.contact.id)
                skillLists[arrival.contact.id] = SkillList.sample(arrival.skills)
                contacts.append(arrival.contact)
            }
            sections.reconcile(contacts)
        }
    }
#endif
