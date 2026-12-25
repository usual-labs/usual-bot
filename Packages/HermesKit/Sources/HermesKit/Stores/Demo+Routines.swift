#if DEBUG
    import Foundation

    /// A past run in the demo, with what was said in it.
    struct DemoRun {
        let run: RoutineRun
        let messages: [HistoryMessage]
    }

    /// Routines kept in memory, for the demo and previews. Nothing leaves the device: Run Now waits
    /// a moment and adds a made-up run.
    @MainActor
    final class DemoRoutines: RoutineBackend {
        private var routines: [Routine]
        private var runsByRoutine: [String: [DemoRun]]
        private let runTime: Duration
        private var nextID = 1
        /// Runs going now, and those asked to stop.
        private var live: Set<String> = []
        private var cancelled: Set<String> = []
        /// What New Routine offers, and the skills the agent has for them.
        var templates = DemoTemplate.all
        private let installedSkills: [Skill]
        /// The demo's clock, so a next run stays the one its list was built with.
        let now: Date

        /// `runTime`: how long Run Now takes.
        init(
            _ routines: [Routine], runs: [String: [DemoRun]], runTime: Duration = .seconds(4), skills: [Skill] = [],
            now: Date = .now
        ) {
            self.routines = routines
            self.runsByRoutine = runs
            self.runTime = runTime
            self.installedSkills = skills
            self.now = now
        }

        func list() async throws -> [Routine] {
            routines.map { routine in
                var shown = routine
                shown.isRunningNow = live.contains(routine.id) || routine.isRunningNow
                return shown
            }
        }

        func features() async -> RoutineFeatures? { .all }

        /// Telegram has a home channel; Discord is connected without one.
        func deliveryTargets() async throws -> [DeliveryTarget] {
            [
                DeliveryTarget(id: "telegram", name: "Telegram"),
                DeliveryTarget(id: "discord", name: "Discord", hasHome: false),
            ]
        }

        func cancel(id: String) async throws -> Bool {
            guard let index = routines.firstIndex(where: { $0.id == id }) else { throw Self.notFound }
            // One the demo shows running from the start has no Run Now to end it: end it here.
            if routines[index].isRunningNow {
                routines[index].isRunningNow = false
                routines[index].lastRunCancelled = true
                let run = RoutineRun(
                    id: "demo-run-\(UUID().uuidString)", started: routines[index].lastRun ?? .now,
                    status: .cancelled, reason: "cancelled on request (Stop)", ended: .now)
                runsByRoutine[id, default: []].insert(DemoRun(run: run, messages: []), at: 0)
                return true
            }
            guard live.contains(id) else { return false }
            cancelled.insert(id)
            return true
        }

        func setOn(_ on: Bool, id: String) async throws -> Routine? {
            try change(id) { routine in
                routine.copy(isOn: on, nextRun: on ? nextRun(for: routine) : nil)
            }
        }

        func create(_ body: JSONValue) async throws -> Routine? {
            let schedule = body["schedule"]?.stringValue ?? ""
            try Self.check(schedule)
            let prompt = body["prompt"]?.stringValue ?? ""
            defer { nextID += 1 }
            let zone = body["timezone"]?.stringValue.flatMap(TimeZone.init(identifier:))
            var routine = Routine(
                id: "demo-\(nextID)", name: body["name"]?.stringValue?.nonBlank ?? String(prompt.prefix(50)),
                schedule: schedule, isOn: true,
                nextRun: nextRun(of: schedule, lastRun: nil, timeZone: zone), prompt: prompt,
                deliver: body["deliver"]?.stringValue ?? "local",
                timeZone: zone,
                scheduleKind: RoutineSchedule.isOneOff(schedule) ? "once" : nil)
            Self.apply(body, to: &routine)
            routines.append(routine)
            return routine
        }

        func update(id: String, _ updates: JSONValue) async throws -> Routine? {
            if let schedule = updates["schedule"]?.stringValue { try Self.check(schedule) }
            return try change(id) { routine in
                var changed = routine
                if let name = updates["name"]?.stringValue { changed.name = name }
                if let schedule = updates["schedule"]?.stringValue {
                    changed.schedule = schedule
                    changed.scheduleText = schedule
                    changed.scheduleKind = RoutineSchedule.isOneOff(schedule) ? "once" : nil
                }
                if let prompt = updates["prompt"]?.stringValue { changed.prompt = prompt }
                if let deliver = updates["deliver"]?.stringValue { changed.deliver = deliver }
                if let zone = updates["timezone"]?.stringValue.flatMap(TimeZone.init(identifier:)) {
                    changed.timeZone = zone
                }
                Self.apply(updates, to: &changed)
                return changed
            }
        }

        /// The options as the gateway would store them: `repeat`, `context_from`, `catch_up`.
        private static func apply(_ fields: JSONValue, to routine: inout Routine) {
            if let repeatValue = fields["repeat"] {
                switch repeatValue {
                case .number(let times): routine.repeatTimes = times > 0 ? Int(times) : nil
                case .object:
                    if case .number(let times) = repeatValue["times"] {
                        routine.repeatTimes = times > 0 ? Int(times) : nil
                    } else {
                        routine.repeatTimes = nil
                    }
                default: routine.repeatTimes = nil
                }
            }
            if case .array(let sources) = fields["context_from"] {
                let names = sources.compactMap(\.stringValue)
                routine.continuity = names.contains { $0.lowercased() == "self" }
                routine.contextFrom = names.filter { $0.lowercased() != "self" }
            }
            if let catchUp = fields["catch_up"] { routine.catchUp = catchUp.boolValue }
        }

        func delete(id: String) async throws {
            guard routines.contains(where: { $0.id == id }) else { throw Self.notFound }
            routines.removeAll { $0.id == id }
            runsByRoutine[id] = nil
        }

        func trigger(id: String) async throws -> Routine? {
            guard let routine = routines.first(where: { $0.id == id }) else { throw Self.notFound }
            guard !live.contains(id) else {
                throw GatewayError.http(
                    status: 409, message: "Job is already running or was claimed by another scheduler")
            }
            let started = Date.now
            live.insert(id)
            defer { live.remove(id) }
            // In steps, so Stop ends it as Hermes does: at the run's next check.
            let steps = 20
            for _ in 0..<steps {
                try await Task.sleep(for: runTime / steps)
                if cancelled.contains(id) { break }
            }
            if cancelled.remove(id) != nil {
                let run = RoutineRun(
                    id: "demo-run-\(UUID().uuidString)", started: started, status: .cancelled,
                    reason: "cancelled on request (Stop)", ended: .now)
                runsByRoutine[id, default: []].insert(DemoRun(run: run, messages: []), at: 0)
                return try change(id) { routine in
                    var stopped = routine.copy(
                        isOn: true, nextRun: routine.nextRun, lastRun: started, lastRunFailed: false)
                    stopped.lastRunCancelled = true
                    return stopped
                }
            }
            if routine.lastRunBlocked {
                // Hermes refuses it again before asking the agent anything: a session with nothing in it.
                let run = RoutineRun(
                    id: "demo-run-\(UUID().uuidString)", started: started, status: .didNotRun, ended: started)
                runsByRoutine[id, default: []].insert(DemoRun(run: run, messages: []), at: 0)
                return try change(id) { $0.copy(isOn: true, nextRun: $0.nextRun, lastRun: started) }
            }
            let reply = "Ran “\(routine.name)” just now. Everything looks as it should, and nothing needs you."
            let run = DemoRun(
                run: RoutineRun(
                    id: "demo-run-\(UUID().uuidString)", started: started, status: .finished, preview: reply,
                    ended: .now),
                messages: [
                    HistoryMessage(role: "user", text: routine.prompt.nonBlank ?? routine.name),
                    HistoryMessage(role: "assistant", text: reply),
                ])
            runsByRoutine[id, default: []].insert(run, at: 0)
            return try change(id) { $0.copy(isOn: true, nextRun: $0.nextRun, lastRun: started, lastRunFailed: false) }
        }

        func runs(id: String) async throws -> [RoutineRun] { (runsByRoutine[id] ?? []).map(\.run) }

        func messages(runID: String) async throws -> [HistoryMessage] {
            runsByRoutine.values.joined().first { $0.run.id == runID }?.messages ?? []
        }

        func templates() async throws -> [RoutineTemplate] { templates.map(\.template) }

        func create(template key: String, values: [String: String]) async throws -> JSONValue {
            guard let demo = templates.first(where: { $0.template.key == key }) else {
                throw GatewayError.http(status: 404, message: "Unknown blueprint: \(key)")
            }
            let template = demo.template
            // What Hermes's fill_blueprint refuses, in its words.
            for field in template.fields {
                let value = values[field.name] ?? field.defaultValue
                if value.isEmpty, !field.isOptional {
                    throw GatewayError.http(
                        status: 422, message: "missing required value: \(field.name) (\(field.label))")
                }
            }
            var filled = template.defaults
            filled.merge(values) { _, new in new }
            guard let schedule = template.schedule(filled), let prompt = RoutineTemplate.fill(demo.prompt, with: filled)
            else { throw GatewayError.http(status: 422, message: "a time is required") }
            defer { nextID += 1 }
            let deliver = filled["deliver"] ?? "origin"
            let next = nextRun(of: schedule, lastRun: nil, timeZone: nil)
            routines.append(
                Routine(
                    id: "demo-\(nextID)", name: template.title, schedule: schedule, isOn: true,
                    nextRun: next, prompt: prompt, deliver: deliver,
                    worksWithoutPrompt: !demo.skills.isEmpty))
            return [
                "id": .string("demo-\(nextID)"), "name": .string(template.title), "prompt": .string(prompt),
                "schedule": ["kind": "cron", "expr": .string(schedule), "display": .string(schedule)],
                "schedule_display": .string(schedule), "enabled": true, "state": "scheduled",
                "next_run_at": .string(next.formatted(.iso8601)),
                "deliver": .string(deliver), "skills": .array(demo.skills.map(JSONValue.string)),
            ]
        }

        func skills() async throws -> [Skill] { installedSkills }

        private func change(_ id: String, _ transform: (Routine) -> Routine) throws -> Routine {
            guard let index = routines.firstIndex(where: { $0.id == id }) else { throw Self.notFound }
            routines[index] = transform(routines[index])
            return routines[index]
        }

        private static let notFound = GatewayError.http(status: 404, message: "Job not found")

        /// Roughly what the gateway accepts, so the demo can show its message for the rest.
        private static func check(_ schedule: String) throws {
            let text = schedule.trimmingCharacters(in: .whitespaces).lowercased()
            let accepted =
                text.hasPrefix("every ") || text.hasPrefix("in ") || text.hasPrefix("weekdays")
                || text.split(separator: " ").count == 5 || text.wholeMatch(of: /\d+[mhd]/) != nil
                || text.wholeMatch(of: /\d{4}-\d{2}-\d{2}.*/) != nil
            guard !accepted else { return }
            throw GatewayError.http(
                status: 400,
                message: """
                    Invalid schedule '\(schedule)'. Use:
                      - Interval: '30m', 'every 30m', 'every 2h' (recurring)
                      - One-shot delay: 'in 30m', 'in 2h' (fires once)
                      - Weekly/daily: 'every monday 9am', 'weekdays at 9am' (recurring)
                      - Cron: '0 9 * * *' (cron expression)
                      - Timestamp: '2026-02-03T14:00:00' (one-shot at time)
                    """)
        }
    }

    extension DemoRoutines {
        /// The routines each demo agent has: Ops and Atlas have some, with past runs, and Tutor's are
        /// held by its pause.
        static func list(
            for agent: String, now: Date, skills: [Skill] = [], runTime: Duration = .seconds(4)
        ) -> RoutineList {
            let hours = { (count: Double) in now.addingTimeInterval(count * 3600) }
            let next = { (schedule: String, lastRun: Date?, zone: TimeZone?) in
                Self.nextRun(of: schedule, after: now, lastRun: lastRun, timeZone: zone)
            }
            switch agent {
            case "ops":
                let routines = [
                    Routine(
                        id: "health", name: "Morning health check", schedule: "0 8 * * *", isOn: true,
                        nextRun: next("0 8 * * *", hours(-15), nil), lastRun: hours(-15),
                        prompt: "Check CPU, memory and disk on all three servers. Tell me only what needs attention.",
                        deliver: "bot-chat:ops"),
                    Routine(
                        id: "backups", name: "Verify last night's backups", schedule: "0 6 * * *", isOn: true,
                        nextRun: next("0 6 * * *", hours(-17), nil), lastRun: hours(-17), lastRunFailed: true,
                        prompt: "Restore last night's database backup to the scratch server and check it opens.",
                        deliver: "local",
                        lastError: "The scratch server didn't answer on port 5432 within 60 seconds."),
                    // Set up in Hermes on the gateway's clock, so its time says which clock that is.
                    Routine(
                        id: "costs", name: "Weekly cost report", schedule: "0 9 * * 1", isOn: true,
                        nextRun: next("0 9 * * 1", nil, TimeZone(identifier: "UTC")),
                        prompt: "Compare this week's cloud costs with last week's and list anything that grew.",
                        deliver: "telegram:-100123456", timeZone: TimeZone(identifier: "UTC")),
                    Routine(
                        id: "certs", name: "Renew staging certificates", schedule: "0 3 1 * *", isOn: false,
                        prompt: "Renew the staging TLS certificates and restart the proxy.", deliver: "local"),
                    // Running as the demo opens, so Stop has something to stop; it skips runs missed
                    // while the gateway was off, and each run sees what the last one said.
                    Routine(
                        id: "deploys", name: "Watch the deploy queue", schedule: "every 30m", isOn: true,
                        nextRun: now.addingTimeInterval(27 * 60), lastRun: now.addingTimeInterval(-3 * 60),
                        prompt: "Look at the deploy queue. Tell me only about deploys that are new since last time.",
                        deliver: "bot-chat:ops", continuity: true, catchUp: false, isRunningNow: true,
                        scheduleKind: "interval"),
                ]
                let health = [
                    run(
                        "health-2", hours(-15), "Check CPU, memory and disk on all three servers.",
                        "All three servers are healthy.\n\n- **web-1**: CPU 12%, disk 41%\n- **web-2**: CPU 9%, disk 38%\n- **db-1**: CPU 22%, disk 67%\n\nNothing needs you today."
                    ),
                    run(
                        "health-1", hours(-39), "Check CPU, memory and disk on all three servers.",
                        "**db-1** is at 81% disk. The oldest WAL archives can go; say the word and I'll clear them."
                    ),
                ]
                let backups = [
                    DemoRun(
                        run: RoutineRun(
                            id: "backups-2", started: hours(-17), status: .failed,
                            preview: "The scratch server didn't answer on port 5432 within 60 seconds."),
                        messages: [
                            HistoryMessage(
                                role: "user", text: "Restore last night's database backup to the scratch server."),
                            HistoryMessage(
                                role: "assistant",
                                text:
                                    "I couldn't finish: the scratch server didn't answer on port 5432 within 60 seconds."
                            ),
                        ]),
                    run(
                        "backups-1", hours(-41), "Restore last night's database backup to the scratch server.",
                        "Restored 2.3 GB in 4 minutes. All 48 tables open and the row counts match production."),
                    DemoRun(
                        run: RoutineRun(
                            id: "backups-0", started: hours(-65), status: .cancelled,
                            reason: "cancelled on request (Stop)", ended: hours(-65).addingTimeInterval(412)),
                        messages: [
                            HistoryMessage(
                                role: "user", text: "Restore last night's database backup to the scratch server."),
                            HistoryMessage(role: "assistant", text: "Copying the backup to the scratch server…"),
                        ]),
                ]
                let deploys = [
                    run(
                        "deploys-2", now.addingTimeInterval(-33 * 60), "Look at the deploy queue.",
                        "One new deploy since last time: **api 2.14.1** went out at 10:12 and its checks passed."),
                    run(
                        "deploys-1", now.addingTimeInterval(-63 * 60), "Look at the deploy queue.",
                        "Nothing new in the queue since last time."),
                ]
                return RoutineList.sample(
                    routines, profile: "ops", runs: ["health": health, "backups": backups, "deploys": deploys],
                    runTime: runTime, skills: skills, now: now)
            case "atlas":
                let routines = [
                    Routine(
                        id: "pricing", name: "Competitor pricing watch", schedule: "0 9 * * 1-5", isOn: true,
                        nextRun: next("0 9 * * 1-5", hours(-10), nil), lastRun: hours(-10),
                        prompt: "Check the three competitors' pricing pages and tell me what changed since yesterday.",
                        deliver: "bot-chat:atlas"),
                    Routine(
                        id: "papers", name: "New papers on vector search", schedule: "every 1440m", isOn: true,
                        nextRun: next("every 1440m", hours(-4), nil), lastRun: hours(-4),
                        prompt: "Find new papers on vector search from the last day and summarise the useful ones.",
                        deliver: "inbox"),
                    Routine(
                        id: "reading", name: "Export reading list", schedule: "0 18 * * 5", isOn: true,
                        nextRun: next("0 18 * * 5", hours(-3 * 24), nil), lastRun: hours(-3 * 24), deliver: "local",
                        worksWithoutPrompt: true),
                    // Its skill is installed but not set up, so Hermes refuses each run before it starts.
                    Routine(
                        id: "calendar", name: "Morning calendar", schedule: "0 7 * * 1-5", isOn: true,
                        nextRun: next("0 7 * * 1-5", hours(-6), nil), lastRun: hours(-6),
                        prompt: "List today's meetings and what I should read before each one.",
                        deliver: "bot-chat:atlas", lastError: Self.calendarNotReady, worksWithoutPrompt: true,
                        lastRunBlocked: true),
                    // Stops for good after its fifth run.
                    Routine(
                        id: "tickets", name: "Conference ticket watch", schedule: "0 12 * * *", isOn: true,
                        nextRun: next("0 12 * * *", hours(-22), nil), lastRun: hours(-22),
                        prompt: "Check whether early-bird tickets for VectorConf are on sale yet.",
                        deliver: "bot-chat:atlas", repeatTimes: 5, repeatCompleted: 2),
                    // A one-off reminder, set with Once.
                    Routine(
                        id: "invoice", name: "Remind me to send the invoice", schedule: "once in 3h", isOn: true,
                        nextRun: hours(3), prompt: "Remind me to send this month's invoice to Northwind.",
                        deliver: "bot-chat:atlas", scheduleText: "in 3h", repeatTimes: 1, scheduleKind: "once"),
                ]
                let pricing = [
                    run(
                        "pricing-1", hours(-10), "Check the three competitors' pricing pages.",
                        "Nobody changed their pricing since yesterday. Turbopuffer still has the lowest price at our size."
                    )
                ]
                let papers = [
                    run(
                        "papers-1", hours(-4), "Find new papers on vector search from the last day.",
                        "Two worth reading:\n\n1. **Faster HNSW rebuilds**: cuts index rebuild time by half.\n2. **Filtered search without a second index**: fits how we filter by team."
                    ),
                    run(
                        "papers-0", hours(-28), "Find new papers on vector search from the last day.",
                        "Nothing new worth your time today. One survey of quantization methods, but it covers what we already use."
                    ),
                ]
                let reading = [
                    DemoRun(
                        run: RoutineRun(
                            id: "cron_output:reading:2026-10-30_18-00-00", started: hours(-3 * 24), status: .finished,
                            preview: "Exported 14 saved articles to reading-list.md (3 new this week).",
                            isScriptOnly: true),
                        messages: [])
                ]
                let calendar = [
                    DemoRun(run: RoutineRun(id: "calendar-2", started: hours(-6), status: .didNotRun), messages: []),
                    run(
                        "calendar-1", hours(-30), "List today's meetings and what I should read before each one.",
                        "Three meetings today. Before the 10:00 roadmap review, skim **Q1 priorities.md**; the other two need nothing."
                    ),
                ]
                return RoutineList.sample(
                    routines, profile: "atlas",
                    runs: ["pricing": pricing, "papers": papers, "reading": reading, "calendar": calendar],
                    runTime: runTime, skills: skills, now: now)
            case "tutor":
                // Tutor is paused (`showWorkDemo`): the pause holds the daily lesson, and Resume turns
                // it back on. The weekly review was off before the pause, so it stays off.
                let routines = [
                    Routine(
                        id: "lesson", name: "Daily Dutch lesson", schedule: "0 7 * * *", isOn: false,
                        lastRun: hours(-17), prompt: "Write today's 10-minute Dutch lesson and post it here.",
                        deliver: "bot-chat:tutor"),
                    Routine(
                        id: "review", name: "Weekly review quiz", schedule: "0 10 * * 0", isOn: false,
                        lastRun: hours(-12 * 24), prompt: "Quiz me on this week's words.", deliver: "bot-chat:tutor"),
                ]
                return RoutineList.sample(routines, profile: "tutor", runTime: runTime, skills: skills, now: now)
            default:
                return RoutineList.sample([], profile: agent, runTime: runTime, skills: skills, now: now)
            }
        }

        /// Hermes's words for a skill that's installed but not set up (`scheduler_preflight.py`).
        private static let calendarNotReady =
            "attached skill 'google-workspace' is not ready: missing env $GOOGLE_CLIENT_SECRET. Provide the missing prerequisites or detach the skill from this job."

        private static func run(_ id: String, _ started: Date, _ prompt: String, _ reply: String) -> DemoRun {
            DemoRun(
                // A minute or two, as a run that reads a few pages takes.
                run: RoutineRun(
                    id: id, started: started, status: .finished, preview: reply,
                    ended: started.addingTimeInterval(Double(40 + reply.count % 90))),
                messages: [HistoryMessage(role: "user", text: prompt), HistoryMessage(role: "assistant", text: reply)])
        }
    }

    extension Routine {
        fileprivate func copy(isOn: Bool, nextRun: Date?, lastRun: Date? = nil, lastRunFailed: Bool? = nil)
            -> Routine
        {
            var copy = self
            copy.isOn = isOn
            copy.nextRun = nextRun
            copy.lastRun = lastRun ?? self.lastRun
            copy.lastRunFailed = lastRunFailed ?? self.lastRunFailed
            copy.lastRunCancelled = false
            if lastRunFailed == false {
                copy.lastError = nil
                copy.lastRunBlocked = false
            }
            return copy
        }
    }
#endif
