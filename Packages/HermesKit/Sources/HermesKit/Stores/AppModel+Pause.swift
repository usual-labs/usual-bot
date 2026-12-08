import Foundation

/// Pausing a Bot, or every Bot. Hermes's own `/pause` holds the whole gateway, your messages from
/// this app included, and has no Webapp call, so a pause here is built from parts: the Bot's
/// routines are turned off (`/api/cron/jobs/{id}/pause`), and what it's doing is stopped (its
/// reply, goal, helpers and background commands, and a routine's run). `BotPauses` remembers which
/// routines were on, and Resume turns back on those and no others. Messages still reach a paused
/// Bot, here and from messaging apps, and it answers them: a pause holds what it does on its own.
extension AppModel {
    /// Every Bot, hidden ones too: a hidden Bot's routines still run.
    public var pausableBots: [Contact] {
        var seen: Set<Contact.ID> = []
        return (contacts + hiddenBots).filter { $0.kind == .agent && seen.insert($0.id).inserted }
    }

    /// How many Bots are paused.
    public var pausedBotCount: Int {
        pausableBots.filter { pauses.isPaused($0.id) }.count
    }

    /// Every Bot is paused, so Pause Every Bot becomes Resume All.
    public var everyBotPaused: Bool {
        let bots = pausableBots
        return !bots.isEmpty && bots.allSatisfy { pauses.isPaused($0.id) }
    }

    /// Why nothing can be paused or resumed now; `nil` when it can.
    public var pausingUnavailable: String? {
        if isDemo { return nil }
        guard case .online = link else { return String(localized: "Connect to your gateway to pause or resume.") }
        return nil
    }

    /// Pauses `contact`: its routines are turned off, after saving which were on, and what it's
    /// doing is stopped. A routine that won't turn off is said under the Bot and tried again later.
    public func pauseBot(_ contact: Contact) async {
        let id = contact.id
        guard contact.kind == .agent, !pauses.isPaused(id), !pauses.isBusy(id) else { return }
        pauses.setProblem(nil, for: id)
        if let reason = pausingUnavailable { return pauses.setProblem(reason, for: id) }
        pauses.setBusy(id, true)
        defer { pauses.setBusy(id, false) }
        let list = routines(for: contact)
        await list.refresh()
        guard list.phase == .ready else {
            return pauses.setProblem(
                String(localized: "Couldn't pause \(contact.name): its routines couldn't be read. Nothing changed."),
                for: id)
        }
        // Saved first: if the app stops half-way, the next launch finishes it and still knows.
        let held = list.routines.filter { $0.isOn && !$0.isFinished }.map(\.id)
        pauses.set(BotPause(since: .now, heldRoutines: held), for: id)
        await hold(contact, list: list)
        for routine in list.routines where routine.isRunningNow { list.stop(routine) }
        await threads[id]?.stopForPause()
        await copyPause(of: contact)
    }

    /// Resumes `contact`: turns back on the routines its pause turned off, those that are still
    /// there and still off. A routine you turned off yourself was never held, so it stays off.
    public func resumeBot(_ contact: Contact) async {
        let id = contact.id
        guard pauses.isPaused(id), !pauses.isBusy(id) else { return }
        pauses.setProblem(nil, for: id)
        if let reason = pausingUnavailable { return pauses.setProblem(reason, for: id) }
        pauses.setBusy(id, true)
        defer { pauses.setBusy(id, false) }
        pauses.update(id) { $0.isResuming = true }
        await finishResume(contact)
        // Pause Every Bot's hold on new helpers ends with the last pause.
        if pauses.holdsHelpers, pausedBotCount == 0 { await holdHelpers(false) }
    }

    /// Pauses every Bot that isn't, one after another, and holds new helpers on the whole gateway
    /// where it can (`delegation.pause`).
    public func pauseEveryBot() async {
        for bot in pausableBots where !pauses.isPaused(bot.id) { await pauseBot(bot) }
        await holdHelpers(true)
    }

    /// Resumes every paused Bot, and lets helpers start again if Pause Every Bot held them.
    public func resumeEveryBot() async {
        for bot in pausableBots where pauses.isPaused(bot.id) { await resumeBot(bot) }
        await holdHelpers(false)
    }

    // MARK: - Steps

    /// Turns off the routines the pause holds. Settled once each is off, or gone.
    private func hold(_ contact: Contact, list: RoutineList) async {
        guard let pause = pauses.pause(for: contact.id) else { return }
        let failed = await list.switchRoutines(pause.heldRoutines, on: false)
        if failed.isEmpty {
            pauses.update(contact.id) { $0.isSettled = true }
        } else {
            pauses.setProblem(Self.routineProblem(failed, pausing: true), for: contact.id)
        }
    }

    private func finishResume(_ contact: Contact) async {
        let id = contact.id
        guard let pause = pauses.pause(for: id) else { return }
        // The gateway's copy goes first: left behind, it would pause the Bot again at the next read.
        if pause.isOnGateway, let channel {
            do {
                try await BotPauseCopy.write(nil, profile: profile(of: contact), on: channel)
                pauses.update(id) { $0.isOnGateway = false }
            } catch {
                return pauses.setProblem(
                    String(localized: "Couldn't resume \(contact.name): \(Self.describe(error))"), for: id)
            }
        }
        let list = routines(for: contact)
        await list.refresh()
        guard list.phase == .ready else {
            return pauses.setProblem(
                String(localized: "Couldn't resume \(contact.name): its routines couldn't be read. Try again."),
                for: id)
        }
        let failed = await list.switchRoutines(pause.heldRoutines, on: true)
        guard failed.isEmpty else {
            pauses.update(id) {
                $0.heldRoutines = pause.heldRoutines.filter { failed[$0] != nil }
                $0.isResuming = false
            }
            pauses.setProblem(Self.routineProblem(failed, pausing: false), for: id)
            await copyPause(of: contact)
            return
        }
        pauses.set(nil, for: id)
    }

    /// Keeps a copy on the gateway for your other devices. A gateway that won't take one leaves the
    /// pause on this device alone.
    private func copyPause(of contact: Contact) async {
        guard let pause = pauses.pause(for: contact.id), !pause.isOnGateway, !pause.isResuming, let channel else {
            return
        }
        guard (try? await BotPauseCopy.write(pause, profile: profile(of: contact), on: channel)) != nil else { return }
        pauses.update(contact.id) { $0.isOnGateway = true }
    }

    /// Hermes's hold on new helpers covers the whole gateway and lasts until it restarts. Only a
    /// hold Pause Every Bot made is lifted, never one set elsewhere.
    private func holdHelpers(_ hold: Bool) async {
        guard let channel, hold != pauses.holdsHelpers else { return }
        if hold {
            // Already held by someone else: theirs to lift.
            guard let status = try? await channel.call("delegation.status"), status["paused"]?.boolValue == false
            else { return }
            // Saved first, so a relaunch still knows to lift it.
            pauses.setHoldsHelpers(true)
            let answer = try? await channel.call("delegation.pause", params: ["paused": true])
            if answer?["paused"]?.boolValue != true { pauses.setHoldsHelpers(false) }
        } else {
            guard (try? await channel.call("delegation.pause", params: ["paused": false])) != nil else { return }
            pauses.setHoldsHelpers(false)
        }
    }

    private func profile(of contact: Contact) -> String {
        contact.details?.profile ?? contact.id
    }

    private static func routineProblem(_ failed: [Routine.ID: String], pausing: Bool) -> String {
        let reason = failed.values.first ?? ""
        return pausing
            ? String(localized: "\(failed.count) of its routines didn't turn off: \(reason). It tries again later.")
            : String(localized: "\(failed.count) of its routines didn't turn back on: \(reason). Resume tries again.")
    }

    // MARK: - After a relaunch, and other devices

    /// Takes in the pauses the gateway keeps: one made on another device shows here, and one
    /// another device resumed goes. A pause made here that the gateway never took stays, and so
    /// does any change made here after the read was sent (`readAt`), which it can't know of.
    func adoptGatewayPauses(_ rows: [ProfileRow], readAt: Date = .distantFuture) {
        for row in rows {
            let id = row.name
            guard !pauses.isBusy(id), (pauses.changedAt[id] ?? .distantPast) < readAt else { continue }
            let local = pauses.pause(for: id)
            if let copy = row.pause {
                if local == nil { pauses.set(copy.pause, for: id) }
            } else if let local, local.isOnGateway, !local.isResuming {
                pauses.set(nil, for: id)
            }
        }
    }

    /// Finishes what a relaunch or a lost link left half-done: a pause whose routines didn't all
    /// turn off, a resume that didn't finish, a hold on helpers Resume All didn't lift. Called with
    /// the roster, at most every few minutes, so a refusal isn't asked again every read.
    func settlePauses(now: ContinuousClock.Instant = .now) {
        if let last = lastPauseSettle, now - last < Self.pauseSettleInterval { return }
        let bots = pausableBots
        let unsettled = bots.filter { bot in
            guard let pause = pauses.pause(for: bot.id), !pauses.isBusy(bot.id) else { return false }
            return pause.isResuming || !pause.isSettled || !pause.isOnGateway
        }
        let liftHelpers = pauses.holdsHelpers && !bots.contains { pauses.isPaused($0.id) }
        guard !unsettled.isEmpty || liftHelpers else { return }
        lastPauseSettle = now
        Task {
            for bot in unsettled { await settle(bot) }
            if liftHelpers { await holdHelpers(false) }
        }
    }

    static let pauseSettleInterval: Duration = .seconds(300)

    private func settle(_ bot: Contact) async {
        let id = bot.id
        guard let pause = pauses.pause(for: id), !pauses.isBusy(id) else { return }
        pauses.setBusy(id, true)
        defer { pauses.setBusy(id, false) }
        if pause.isResuming {
            await finishResume(bot)
            return
        }
        if !pause.isSettled {
            let list = routines(for: bot)
            await list.refresh()
            if list.phase == .ready { await hold(bot, list: list) }
        }
        await copyPause(of: bot)
    }

    #if DEBUG
        /// The demo's paused Bot, with its routine held.
        func showDemoPause(_ id: Contact.ID, held: [Routine.ID], since: Date) {
            var pause = BotPause(since: since, heldRoutines: held)
            pause.isSettled = true
            pauses.showDemo([id: pause])
        }
    #endif
}
