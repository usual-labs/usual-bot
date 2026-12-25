import Foundation
import Observation

/// One agent's routines, loaded from the gateway's cron routes and changed there.
@MainActor
@Observable
public final class RoutineList {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    /// How the last Run Now went, shown on that routine until the next one.
    public struct RunOutcome: Equatable, Sendable {
        public let succeeded: Bool
        public let message: String
    }

    /// The Hermes profile the routines belong to.
    public let profile: String
    public private(set) var routines: [Routine] = []
    public private(set) var phase: Phase = .loading
    /// The last switch that didn't go through, shown under the list.
    public private(set) var problem: String?
    /// Routines Run Now is waiting on. The gateway answers only when the run ends.
    public private(set) var running: Set<Routine.ID> = []
    /// Routines asked to stop, until the gateway says the run has ended.
    public private(set) var stopping: Set<Routine.ID> = []
    /// What the gateway takes beyond the basics: Stop and the editor's options.
    public private(set) var features: RoutineFeatures = .none
    public private(set) var outcomes: [Routine.ID: RunOutcome] = [:]
    /// The fill-in templates New Routine offers, once loaded.
    public private(set) var templates: [RoutineTemplate] = []
    public private(set) var templatePhase: TemplatePhase = .loading
    /// The messaging apps "Send results to" offers (`loadDeliveryTargets()`).
    public internal(set) var deliveryTargets: [DeliveryTarget] = []
    /// Whether this Bot has an Inbox (`inbox.list`, Hermes 0.23.6 and later), set by `RoutineInbox`.
    public internal(set) var offersInbox = false

    /// Whether New Routine can offer templates yet.
    public enum TemplatePhase: Equatable, Sendable {
        case loading
        case ready
        /// None to offer: an older gateway, or it couldn't be reached. New Routine is a blank form.
        case unavailable
    }

    /// The clock new routines keep. Tests set another.
    @ObservationIgnored var deviceTimeZone: TimeZone = .current

    let backend: any RoutineBackend
    /// The gateway answered about delivery targets: no need to ask again.
    var deliveryTargetsSettled = false
    private var refreshing = false
    private var loadingTemplates = false
    private var featuresSettled = false
    /// Run Now's answers that a Stop already spoke for.
    private var stopped: Set<Routine.ID> = []
    /// The gateway answered about templates, even with none: no need to ask again.
    private var templatesSettled = false

    init(
        profile: String, auth: @escaping @MainActor () -> AuthSession?,
        features: @escaping @MainActor () async -> RoutineFeatures? = { RoutineFeatures.none }
    ) {
        self.profile = profile
        self.backend = GatewayRoutines(profile: profile, auth: auth, features: features)
    }

    init(profile: String, backend: any RoutineBackend) {
        self.profile = profile
        self.backend = backend
    }

    /// Reloads the list. Keeps showing the old one if the reload fails.
    public func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        do {
            let loaded = try await backend.list()
            // Reloaded as the tab opens and every 30 seconds: an unchanged list mustn't redraw.
            if loaded != routines { routines = loaded }
            if phase != .ready { phase = .ready }
            // A stop is done once its run is.
            let done = stopping.filter { id in !loaded.contains { $0.id == id && $0.isRunningNow } }
            if !done.isEmpty { stopping.subtract(done) }
            // Settled only by an answer: a failed read leaves the options hidden until the next refresh.
            if !featuresSettled, let read = await backend.features() {
                featuresSettled = true
                if read != features { features = read }
            }
        } catch GatewayError.disconnected {
            // Not signed in yet: nothing to say until there's a gateway to ask.
        } catch {
            if phase != .ready { phase = .failed(AppModel.describe(error)) }
        }
    }

    /// Pauses or resumes a routine. The switch moves at once and moves back if the gateway refuses.
    public func setOn(_ on: Bool, for routine: Routine) {
        guard let index = routines.firstIndex(where: { $0.id == routine.id }) else { return }
        problem = nil
        routines[index] = routine.with(isOn: on)
        Task {
            do {
                if let updated = try await backend.setOn(on, id: routine.id) { replace(updated) }
            } catch {
                if let current = routines.firstIndex(where: { $0.id == routine.id }) { routines[current] = routine }
                problem =
                    on
                    ? String(localized: "Couldn't turn on “\(routine.name)”: \(Self.describe(error))")
                    : String(localized: "Couldn't pause “\(routine.name)”: \(Self.describe(error))")
            }
        }
    }

    /// Creates a routine. Throws with the gateway's reason, such as a schedule it can't read.
    @discardableResult
    public func create(_ draft: RoutineDraft) async throws -> Routine? {
        let created = try await backend.create(
            draft.createBody(profile: profile, timeZone: deviceTimeZone, features: features))
        if let created { routines.append(created) }
        await refresh()
        return created.flatMap { new in routines.first { $0.id == new.id } } ?? created
    }

    /// Loads the templates once. A gateway without them settles on none; one that can't be reached
    /// is asked again on the next call.
    public func loadTemplates() async {
        guard !loadingTemplates, !templatesSettled else { return }
        loadingTemplates = true
        defer { loadingTemplates = false }
        do {
            templates = try await backend.templates()
            templatePhase = templates.isEmpty ? .unavailable : .ready
            templatesSettled = true
        } catch {
            templatePhase = .unavailable
        }
    }

    /// Creates a routine from `template`: Hermes fills in its prompt and schedule from `values` and
    /// adds the skills it uses. Says which of those skills the agent can't load, so the form can
    /// tell the user now rather than leave the first run without them.
    public func create(
        from template: RoutineTemplate, values: [String: String], delivery: RoutineDelivery
    ) async throws -> TemplateRoutine {
        let job = try await backend.create(
            template: template.key, values: template.filled(values, delivery: delivery, profile: profile))
        guard var created = Routine(job: job) else { throw GatewayError.invalidResponse }
        // Instantiate takes only the template's fields, so the time asked is the gateway's clock
        // until the job is pinned to this device's. A gateway that refuses keeps its own, and the
        // routine says which.
        if let zone = RoutineDraft.pin(deviceTimeZone), created.timeZone?.identifier != zone,
            let pinned = try? await backend.update(id: created.id, ["timezone": .string(zone)])
        {
            created = pinned
        }
        routines.append(created)
        var missing: [TemplateRoutine.MissingSkill] = []
        // Against no skills, every skill it uses is missing: ask for the agent's only if it uses any.
        if !TemplateRoutine.missing(in: job, installed: []).isEmpty, let installed = try? await backend.skills() {
            missing = TemplateRoutine.missing(in: job, installed: installed)
        }
        await refresh()
        return TemplateRoutine(routine: routines.first { $0.id == created.id } ?? created, missingSkills: missing)
    }

    /// Saves what changed in `draft`. Nothing changed sends nothing.
    @discardableResult
    public func save(_ draft: RoutineDraft, to routine: Routine) async throws -> Routine {
        let updates = draft.updates(from: routine, profile: profile)
        guard updates != [:] else { return routine }
        let updated = try await backend.update(id: routine.id, updates)
        if let updated { replace(updated) }
        return updated ?? routine
    }

    public func delete(_ routine: Routine) async throws {
        try await backend.delete(id: routine.id)
        routines.removeAll { $0.id == routine.id }
        outcomes[routine.id] = nil
    }

    /// Runs a routine now, in the background: `running` holds it until the gateway answers, which
    /// can take minutes, and `outcomes` then says how it went.
    public func runNow(_ routine: Routine) {
        guard !isRunning(routine) else { return }
        running.insert(routine.id)
        stopped.remove(routine.id)
        outcomes[routine.id] = nil
        // The list shows the run as the gateway's own once it has claimed it, so Stop can find it.
        Task {
            try? await Task.sleep(for: .seconds(2))
            if running.contains(routine.id) { await refresh() }
        }
        Task {
            defer { running.remove(routine.id) }
            do {
                let after = try await backend.trigger(id: routine.id)
                // Stop already said how it ended.
                guard !stopped.contains(routine.id) else {
                    await refresh()
                    return
                }
                if let after { replace(after) }
                outcomes[routine.id] = Self.outcome(of: after ?? routine)
                await refresh()
            } catch  where stopped.contains(routine.id) {
                await refresh()
            } catch GatewayError.http(status: 409, _) {
                outcomes[routine.id] = RunOutcome(
                    succeeded: false, message: String(localized: "It's already running. Check Runs soon."))
            } catch GatewayError.timedOut, GatewayError.unreachable, GatewayError.cancelled {
                outcomes[routine.id] = RunOutcome(
                    succeeded: false,
                    message: String(
                        localized: "Lost touch with the gateway while it ran. It may still be going: check Past Runs."
                    ))
            } catch {
                outcomes[routine.id] = RunOutcome(
                    succeeded: false, message: String(localized: "Couldn't run it: \(Self.describe(error))"))
            }
        }
    }

    /// A run is going: Run Now's here, or one the gateway says it holds, from its schedule or
    /// another device.
    public func isRunning(_ routine: Routine) -> Bool {
        running.contains(routine.id) || routines.first { $0.id == routine.id }?.isRunningNow == true
            || routine.isRunningNow
    }

    /// Stops the run going now. Its schedule stays as it is: the next run happens as planned.
    public func stop(_ routine: Routine) {
        guard features.stop, !stopping.contains(routine.id) else { return }
        stopping.insert(routine.id)
        problem = nil
        Task {
            do {
                let hadRun = try await backend.cancel(id: routine.id)
                if !hadRun, running.contains(routine.id) {
                    // Run Now is still waiting for the gateway to claim the run: there's nothing
                    // to stop yet, and the run's own answer is still to come.
                    stopping.remove(routine.id)
                    outcomes[routine.id] = RunOutcome(
                        succeeded: false, message: String(localized: "It hasn't started yet. Try again in a moment."))
                    return
                }
                stopped.insert(routine.id)
                outcomes[routine.id] = RunOutcome(
                    succeeded: true,
                    message: hadRun
                        ? String(localized: "Stopped. It runs again at its next time.")
                        : String(localized: "It had already finished."))
                running.remove(routine.id)
            } catch GatewayError.http(status: 404, _) {
                // Hermes answers 404 for a routine it no longer has; a gateway without the route
                // answers 404 too, so the list tells them apart.
                await refresh()
                stopping.remove(routine.id)
                guard routines.contains(where: { $0.id == routine.id }) else {
                    running.remove(routine.id)
                    problem = String(localized: "That routine is gone: it was deleted on the gateway.")
                    return
                }
                features.stop = false
                outcomes[routine.id] = RunOutcome(
                    succeeded: false,
                    message: String(localized: "Stopping a run needs Hermes 0.22.6 or later."))
                return
            } catch GatewayError.http(status: 405, _) {
                stopping.remove(routine.id)
                features.stop = false
                outcomes[routine.id] = RunOutcome(
                    succeeded: false,
                    message: String(localized: "Stopping a run needs Hermes 0.22.6 or later."))
                return
            } catch {
                stopping.remove(routine.id)
                outcomes[routine.id] = RunOutcome(
                    succeeded: false, message: String(localized: "Couldn't stop it: \(Self.describe(error))"))
                return
            }
            await refresh()
            // The run ends at its next check, well under a second for a script; look again soon.
            try? await Task.sleep(for: .seconds(3))
            await refresh()
            stopping.remove(routine.id)
        }
    }

    /// The routine's latest runs, newest first.
    public func runs(of routine: Routine) async throws -> [RoutineRun] {
        let runs = try await backend.runs(id: routine.id)
        return Self.explain(runs, by: routines.first { $0.id == routine.id } ?? routine)
    }

    /// A run's row doesn't say that it failed or never started, or why; the job says so of its last
    /// run. That's the newest row, unless it started after the job was last marked (it's running).
    static func explain(_ runs: [RoutineRun], by routine: Routine) -> [RoutineRun] {
        guard let newest = runs.first, !newest.isScriptOnly, newest.status != .running,
            routine.lastRunFailed || routine.lastRunBlocked, let lastRun = routine.lastRun, newest.started <= lastRun
        else { return runs }
        let explained = RoutineRun(
            id: newest.id, started: newest.started, status: routine.lastRunBlocked ? .didNotRun : .failed,
            preview: newest.preview, reason: routine.lastError, ended: newest.ended)
        return [explained] + runs.dropFirst()
    }

    /// What an agent run said, as a chat shows it. Script-only runs have only their preview.
    public func transcript(of run: RoutineRun) async throws -> [TranscriptItem] {
        ThreadState(history: try await backend.messages(runID: run.id), running: false).items
    }

    /// An error in words for the routine screens: the gateway's own reason when it gives one, such
    /// as how to write a schedule, without the status code.
    public static func describe(_ error: any Error) -> String {
        if case .http(let status, let message?) = error as? GatewayError, (400..<500).contains(status) {
            return message
        }
        return AppModel.describe(error)
    }

    private static func outcome(of routine: Routine) -> RunOutcome {
        if routine.lastRunBlocked {
            let reason = routine.lastError.map { String(localized: "It didn't run: \($0)") }
            return RunOutcome(
                succeeded: false,
                message: reason ?? String(localized: "It didn't run. Hermes stopped it before it started."))
        }
        if routine.lastRunFailed {
            let reason = routine.lastError.map { String(localized: "It failed: \($0)") }
            return RunOutcome(succeeded: false, message: reason ?? String(localized: "It failed."))
        }
        if routine.lastRunCancelled {
            return RunOutcome(succeeded: true, message: String(localized: "It was stopped before it finished."))
        }
        return RunOutcome(succeeded: true, message: String(localized: "Finished. The result is in Runs."))
    }

    /// Reads the list from the gateway now, whether or not a `refresh` is under way, and throws if
    /// it can't: pausing must not decide what was on from a list that may be old.
    func reload() async throws {
        let loaded = try await backend.list()
        if loaded != routines { routines = loaded }
        if phase != .ready { phase = .ready }
    }

    /// Turns routines on or off one at a time, waiting for each answer, for pausing and resuming a
    /// whole Bot. One already so, finished, or gone needs nothing. Stops before the next one once
    /// `goOn` says no, such as after a switch to another gateway. Answers why the rest didn't
    /// change, by ID.
    func switchRoutines(
        _ ids: [Routine.ID], on: Bool, goOn: () -> Bool = { true }
    ) async -> [Routine.ID: String] {
        var failed: [Routine.ID: String] = [:]
        for id in ids {
            guard goOn() else {
                failed[id] = String(localized: "You switched to another gateway.")
                continue
            }
            guard let routine = routines.first(where: { $0.id == id }), routine.isOn != on, !routine.isFinished
            else { continue }
            do {
                let updated = try await backend.setOn(on, id: id)
                if let index = routines.firstIndex(where: { $0.id == id }) {
                    routines[index] = updated ?? routine.with(isOn: on)
                }
            } catch GatewayError.http(status: 404, _) {
                routines.removeAll { $0.id == id }
            } catch {
                failed[id] = Self.describe(error)
            }
        }
        return failed
    }

    private func replace(_ routine: Routine) {
        if let index = routines.firstIndex(where: { $0.id == routine.id }) { routines[index] = routine }
    }

    #if DEBUG
        /// Tests and previews: a list already showing `routines`.
        static func sample(
            _ routines: [Routine], profile: String = "sample", runs: [String: [DemoRun]] = [:],
            runTime: Duration = .seconds(4), skills: [Skill] = [], now: Date = .now
        ) -> RoutineList {
            let list = RoutineList(
                profile: profile,
                backend: DemoRoutines(routines, runs: runs, runTime: runTime, skills: skills, now: now))
            list.routines = routines
            list.phase = .ready
            list.features = .all
            list.featuresSettled = true
            return list
        }
    #endif
}

extension Routine {
    fileprivate func with(isOn: Bool) -> Routine {
        var copy = self
        copy.isOn = isOn
        if !isOn { copy.nextRun = nil }
        return copy
    }
}

extension CharacterSet {
    /// RFC 3986 unreserved characters: letters, digits and `-._~`.
    static let urlUnreservedCharacters = CharacterSet(
        charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
}
