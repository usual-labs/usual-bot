import Foundation

/// What keeps iPhone notifications going once the app has left the screen.
extension AppModel {
    /// Tells the push plugin which chat you're reading, and what the chats are called. Its
    /// presence names one chat: the one in the window in front, a chat's own or the main one.
    func reportFocus() {
        focusReports += 1
        lookAtIdle()
        guard isSignedIn else { return }
        let names = Dictionary(contacts.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let visible = keyChatWindow.flatMap { windowChats[$0] } ?? visibleContactID
        Task { await push.report(visible: visible, names: names) }
        reportActivity()
    }

    /// Tells Hermes itself whether you're at this Mac, for the chat on screen (`client.activity`),
    /// so its own notifications and other plugins can stay quiet too. Repeats with every roster
    /// read, as the push report does; an unfocused window reports no chat. Only the Mac: an
    /// iPhone showing the app is in your hand, and the push plugin already knows which chat is open.
    func reportActivity() {
        #if os(macOS)
            guard reportsActivity, let channel else { return }
            // The main window's chat, and those in windows of their own (`windowChats`).
            var shown = [visibleContactID].compactMap(\.self)
            for id in windowChats.values.sorted() where !shown.contains(id) { shown.append(id) }
            // The contract takes at most 16 (`maxItems`); more and the whole report is refused.
            // Away from this Mac, nothing on screen is being read.
            let reading = isFocused && !isUserAway
            let sessions: [JSONValue] =
                reading ? shown.compactMap { threads[$0]?.sessionID }.prefix(16).map { .string($0) } : []
            // Saying "none" again changes nothing.
            guard !sessions.isEmpty || lastActivityHadSessions else { return }
            lastActivityHadSessions = !sessions.isEmpty
            let report: JSONValue = [
                "sessions": .array(sessions), "idle_seconds": .number(UserIdle.seconds), "basis": "system",
            ]
            Task { _ = try? await channel.call("client.activity", params: report) }
        #endif
    }

    /// Looks every couple of seconds whether you've stepped away from this Mac or come back
    /// (`UserIdle`), so a reply that lands while you're away stays unread, and the first input after
    /// reads the chat on screen. Only on the Mac: an iPhone showing the app is in your hand.
    public func watchAway() {
        #if os(macOS)
            idleNow = { UserIdle.now }
            awayWatch?.cancel()
            awayWatch = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(2))
                    guard let self else { return }
                    checkAway()
                }
            }
        #endif
    }

    /// Takes in whether you're away now, and tells the gateway when that changed.
    func checkAway() {
        if lookAtIdle() { reportFocus() }
    }

    /// Whether you're using this Mac, and reading the chat on screen, as of now. Says whether
    /// either changed.
    @discardableResult
    private func lookAtIdle() -> Bool {
        let idle = idleNow()
        let changed = idle.isAway != isIdle || idle.isAwayFromReading != isUserAway
        isIdle = idle.isAway
        isUserAway = idle.isAwayFromReading
        return changed
    }

    /// Whether a local alert about `chat` would only repeat what's on screen: a reply in the chat in
    /// front of you, even after you've stepped away. Its unread count still rises; a push about it
    /// is kept quiet the same way (`isReading`).
    public func keepsQuiet(_ alert: AgentAlert, chat: Contact.ID) -> Bool {
        alert.kind == .message && isReading(chat)
    }

    /// Whether you're at the app, on any of its surfaces. The chat on screen doesn't notify while
    /// you are; others still do.
    public var isFocused: Bool { push.isFocused }

    /// Whether you're at a window of the app. Each Mac window says so for itself, by `window`, so
    /// one closing doesn't speak for another still in front.
    public func setWindowFocused(_ focused: Bool, window: String = "main") {
        if focused { focusedWindows.insert(window) } else { focusedWindows.remove(window) }
        push.isWindowFocused = !focusedWindows.isEmpty
        reportFocusWhenDrawn()
    }

    /// `reportFocus()` after the window's next frame, once however often it's asked for before
    /// then: coming back to the app asks twice, for the chat on screen and for the window.
    func reportFocusWhenDrawn() {
        guard !focusReportWaiting else { return }
        focusReportWaiting = true
        whenDrawn { [weak self] in
            self?.focusReportWaiting = false
            self?.reportFocus()
        }
    }

    /// The quick panel takes the keyboard without making the app active.
    public func setPanelOpen(_ open: Bool) {
        push.isPanelOpen = open
        reportFocus()
    }

    public var isSignedIn: Bool {
        if case .signedIn = session { return true }
        return false
    }

    /// Whether what you type into Settings would cross the network unencrypted.
    public var gatewayIsUnencrypted: Bool { auth?.gateway.isUnencrypted ?? false }

    /// Whether a chat or room is mid-reply, so closing the link now would lose the end of it.
    public var isWorking: Bool {
        threads.values.contains { $0.state.isRunning } || rooms.values.contains(where: \.isBusy)
    }

    /// Returns when nothing is mid-reply, or `limit` runs out.
    public func finishWork(within limit: Duration) async {
        let deadline = ContinuousClock.now + limit
        while isWorking, ContinuousClock.now < deadline, !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(250))
        }
    }

    /// Connects for a moment while in the background, so what arrived since the app was last
    /// connected raises alerts. iOS may have launched the app just for this.
    public func checkIn(within limit: Duration = .seconds(20)) async {
        await restore()
        // A Hermes Cloud machine that's asleep would wake for it: it checks in when it notifies.
        guard let auth, !isForeground, !activeIsCloudMachine else { return }
        isCheckingIn = true
        let traced = Trace.begin("push.checkin")
        defer {
            // A notification's answer or a Shortcut still running keeps the link it uses, and closes
            // it itself when it ends.
            if !isAnsweringNotification, shortcutsRunning == 0, callsRunning == 0 { isCheckingIn = false }
            traced.end("online=\(link.isOnline) attached=\(allChatsAttached)")
        }
        connect(auth)
        let start = rosterReads
        let deadline = ContinuousClock.now + limit
        // Two reads, as rooms catch up after the first.
        while rosterReads < start + 2 || !allChatsAttached, ContinuousClock.now < deadline, !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard !isForeground else { return }
        saveCache(for: auth.gateway)
        guard !isAnsweringNotification, shortcutsRunning == 0, callsRunning == 0 else { return }
        linkTask?.cancel()
        linkTask = nil
    }

    /// A call came up: the link stays while it lasts, even in the background.
    public func beginCall() {
        callsRunning += 1
    }

    /// The call ended. Answers whether that was the last one, so the background path can let go.
    @discardableResult public func endCall() -> Bool {
        guard callsRunning > 0 else { return false }
        callsRunning -= 1
        guard callsRunning == 0 else { return false }
        callHoldEnded?()
        return true
    }

    /// A notification says `chat` has something new: connects from the background and loads that
    /// chat first, so tapping the notification opens it with the message there. Returns once it's
    /// loaded, or `limit` runs out, and leaves the link up for that tap; `endWarmUp()` closes it.
    /// Only for the gateway in use: switching gateways waits for the tap.
    public func warmUp(_ chat: Contact.ID, on gateway: String?, within limit: Duration) async {
        await restore()
        guard let auth, !isForeground, gateway == nil || gateway == activeGateway?.id else { return }
        isCheckingIn = true
        let traced = Trace.begin("push.warmup", "chat=\(Trace.tag(chat)) reused=\(linkTask != nil)")
        defer { traced.end("loaded=\(hasLoaded(chat, since: 0)) foreground=\(isForeground)") }
        // Woken again while the last one is still up: that link carries this one too.
        if linkTask == nil { connect(auth) } else { readRosterSoon() }
        let start = rosterReads
        let deadline = ContinuousClock.now + limit
        while !hasLoaded(chat, since: start), ContinuousClock.now < deadline, !isForeground, !Task.isCancelled {
            // Ahead of the others `attachChats()` opens a few at a time.
            if let contact = contacts.first(where: { $0.id == chat }), contact.kind == .agent {
                openThread(for: contact)
            }
            try? await Task.sleep(for: .milliseconds(250))
        }
        if !isForeground { saveCache(for: auth.gateway) }
    }

    /// Closes the link `warmUp` or a notification's action left up, unless you came to the app
    /// meanwhile or an action still needs it. Answers whether it did.
    @discardableResult public func endWarmUp() -> Bool {
        guard isCheckingIn, !isForeground, answeringNotifications == 0, callsRunning == 0, let auth else {
            return false
        }
        isCheckingIn = false
        saveCache(for: auth.gateway)
        linkTask?.cancel()
        linkTask = nil
        return true
    }

    /// A Bot Chat once it's attached, which loads its history; a room once the roster has been read
    /// twice since `reads`, as rooms catch up after the first.
    private func hasLoaded(_ chat: Contact.ID, since reads: Int) -> Bool {
        if contacts.first(where: { $0.id == chat })?.kind == .agent { return threads[chat]?.isAttached == true }
        return rosterReads >= reads + 2
    }

    private var allChatsAttached: Bool {
        contacts.allSatisfy { contact in
            contact.kind != .agent || contact.chatID == nil || threads[contact.id]?.isAttached == true
        }
    }
}
