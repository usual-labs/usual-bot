#if os(macOS)
    import AppKit
    import HermesKit
    import UsualUI

    /// The menu bar item: what waits on you, the panel, the main window, Pause Every Bot, Settings
    /// and Quit, while the app runs without a window. AppKit's own. SwiftUI's `MenuBarExtra` drew
    /// itself again after every update anywhere in the app, each time inside the commit a scroll
    /// was waiting for (see the known issues).
    @MainActor
    final class MenuBarItem: NSObject, NSMenuDelegate {
        private let controller: QuickPanelController
        private let model: AppModel
        private var item: NSStatusItem?
        private var quickMessage: NSMenuItem?
        /// Pause Every Bot, while any Bot isn't paused.
        private var pauseAll: NSMenuItem?
        /// Resume All, while any Bot is paused.
        private var resumeAll: NSMenuItem?
        /// "Hold Right ⌥ to Talk", while push-to-talk has a key.
        private var talkHint: NSMenuItem?
        /// "Waiting on you" and its rows, at the top of the menu while anything waits.
        private var waitingItems: [NSMenuItem] = []
        /// How many things wait on you, beside the icon (`GlanceWatcher`).
        private var waitingCount = 0

        /// The menu lists this many rows; the ⌥Space panel has the rest.
        private static let shownRows = 8

        init(controller: QuickPanelController, model: AppModel) {
            self.controller = controller
            self.model = model
            super.init()
            // The menu bar takes items once the app has launched, which is after the app's own
            // `init`.
            NotificationCenter.default.addObserver(
                forName: NSApplication.didFinishLaunchingNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.show() }
            }
        }

        private func show() {
            guard item == nil else { return }
            let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            // macOS remembers an item that was taken out of the menu bar and brings the next
            // one back hidden. The app has no setting that would show it again.
            item.isVisible = true
            // Named, or VoiceOver reads the symbol's name, "Conversation".
            let name = String(localized: "Usual Bot")
            item.button?.image = NSImage(
                systemSymbolName: "bubble.left.and.bubble.right", accessibilityDescription: name)
            item.button?.setAccessibilityLabel(name)
            self.item = item
            showCount()
            let menu = NSMenu()
            menu.delegate = self
            let quickMessage = entry(String(localized: "Quick Message"), #selector(showPanel))
            menu.addItem(quickMessage)
            let talkHint = NSMenuItem(title: "", action: nil, keyEquivalent: "")
            talkHint.isEnabled = false
            talkHint.isHidden = true
            menu.addItem(talkHint)
            self.talkHint = talkHint
            menu.addItem(entry(String(localized: "Open Usual Bot"), #selector(showMainWindow)))
            let pauseAll = entry(String(localized: "Pause Every Bot"), #selector(pauseEveryBot))
            menu.addItem(pauseAll)
            let resumeAll = entry(String(localized: "Resume All"), #selector(resumeEveryBot))
            menu.addItem(resumeAll)
            menu.addItem(entry(String(localized: "Settings…"), #selector(showSettings)))
            menu.addItem(entry(String(localized: "Report a Problem…"), #selector(reportProblem)))
            menu.addItem(.separator())
            let quit = NSMenuItem(
                title: String(localized: "Quit Usual Bot"), action: #selector(NSApplication.terminate(_:)),
                keyEquivalent: "q")
            quit.target = NSApp
            menu.addItem(quit)
            item.menu = menu
            self.quickMessage = quickMessage
            self.pauseAll = pauseAll
            self.resumeAll = resumeAll
        }

        private func entry(_ title: String, _ action: Selector) -> NSMenuItem {
            let entry = NSMenuItem(title: title, action: action, keyEquivalent: "")
            entry.target = self
            return entry
        }

        /// The shortcut is the one macOS accepted, and Settings can change it. The rows are read
        /// as the menu opens, so they're never older than that.
        func menuNeedsUpdate(_ menu: NSMenu) {
            quickMessage?.title =
                controller.shortcut.map { String(localized: "Quick Message (\($0))") }
                ?? String(localized: "Quick Message")
            showPauseAll()
            let talk = controller.pushToTalk
            talkHint?.isHidden = talk.key == nil
            if let key = talk.key {
                talkHint?.title =
                    talk.isWatching
                    ? String(localized: "Hold \(key.shortLabel) to Talk")
                    : String(localized: "Hold to Talk needs Input Monitoring, in Settings")
            }
            for old in waitingItems { menu.removeItem(old) }
            waitingItems = waitingSection()
            for (index, new) in waitingItems.enumerated() { menu.insertItem(new, at: index) }
        }

        /// The count beside the icon: none while nothing waits, as in the sidebar.
        func show(_ glance: Glance) {
            waitingCount = glance.isSignedIn ? glance.waitingCount : 0
            showCount()
        }

        private func showCount() {
            guard let button = item?.button else { return }
            button.title = waitingCount > 0 ? String(waitingCount) : ""
            button.imagePosition = waitingCount > 0 ? .imageLeading : .imageOnly
            button.setAccessibilityLabel(
                waitingCount > 0
                    ? String(localized: "Usual Bot, \(waitingCount) waiting on you") : String(localized: "Usual Bot"))
        }

        private func waitingSection() -> [NSMenuItem] {
            let rows = WaitingOnYou.rows(in: model)
            guard !rows.isEmpty else { return [] }
            // Locked, the rows stay hidden: the count beside the icon is all that shows.
            let lock = model.lock
            lock.refresh()
            if lock.isLocked {
                return [
                    ActionItem(String(localized: "Unlock to See What's Waiting…")) {
                        Task { await lock.unlock() }
                    },
                    .separator(),
                ]
            }
            var items = [NSMenuItem.sectionHeader(title: String(localized: "Waiting on you"))]
            items += rows.prefix(Self.shownRows).map(menuItem)
            if rows.count > Self.shownRows {
                items.append(
                    ActionItem(String(localized: "\(rows.count - Self.shownRows) More in Quick Message…")) {
                        [weak self] in self?.controller.show()
                    })
            }
            items.append(.separator())
            return items
        }

        /// An approval opens to its command, Allow Once and Deny; a room's reply that stopped, to
        /// Try Again; a pairing request, to Approve and Deny. Each can open its chat, and the rest open it when chosen. Offline, only
        /// opening works.
        private func menuItem(_ row: WaitingRow.Row) -> NSMenuItem {
            let id = row.contact.id
            let open = row.contact.kind == .agent ? String(localized: "Open Chat") : String(localized: "Open Room")
            let openChat: () -> Void = { [weak self] in self?.controller.openChat(id) }
            if case .open = row.action { return ActionItem(row.title, openChat) }
            let item = NSMenuItem(title: row.title, action: nil, keyEquivalent: "")
            let submenu = NSMenu()
            submenu.autoenablesItems = false
            let online = model.link.isOnline
            if let detail = row.detail {
                let line = NSMenuItem(title: detail, action: nil, keyEquivalent: "")
                line.isEnabled = false
                submenu.addItem(line)
                submenu.addItem(.separator())
            }
            switch row.action {
            case .approve(let answer):
                submenu.addItem(ActionItem(String(localized: "Allow Once"), enabled: online) { answer(.once) })
                submenu.addItem(ActionItem(String(localized: "Don't Allow"), enabled: online) { answer(.deny) })
            case .retry(let retry):
                submenu.addItem(ActionItem(String(localized: "Try Again"), enabled: online, retry))
            case .pairing(let approve, let deny):
                submenu.addItem(ActionItem(String(localized: "Approve"), enabled: online, approve))
                submenu.addItem(ActionItem(String(localized: "Deny"), enabled: online, deny))
            case .open:
                break
            }
            // A pairing request isn't in the main Bot's chat, so there's nothing there to open.
            if case .pairing = row.action {
                item.submenu = submenu
                return item
            }
            submenu.addItem(.separator())
            submenu.addItem(ActionItem(open, openChat))
            item.submenu = submenu
            return item
        }

        /// Pause Every Bot while any Bot isn't paused, and Resume All while any is. Hidden while
        /// signed out; greyed out offline or while a pause is under way.
        private func showPauseAll() {
            guard let pauseAll, let resumeAll else { return }
            let paused = model.pausedBotCount
            pauseAll.isHidden = !model.isSignedIn || model.everyBotPaused
            resumeAll.isHidden = !model.isSignedIn || paused == 0
            resumeAll.title = String(localized: "Resume All (\(paused) Paused)")
            // The menu enables an item by its action, so one without is greyed out.
            let free = model.pausingUnavailable == nil && model.pauses.busy.isEmpty
            pauseAll.action = free ? #selector(pauseEveryBot) : nil
            resumeAll.action = free ? #selector(resumeEveryBot) : nil
        }

        @objc private func pauseEveryBot() {
            let model = model
            Task { @MainActor in await model.pauseEveryBot() }
        }

        @objc private func resumeEveryBot() {
            let model = model
            Task { @MainActor in await model.resumeEveryBot() }
        }

        @objc private func showPanel() { controller.show() }

        @objc private func showMainWindow() { controller.showMainWindow() }

        @objc private func reportProblem() { controller.report() }

        @objc private func showSettings() {
            // The menu opens while another app is in front, and Settings would open behind it.
            NSApp.activate()
            controller.openSettings()
        }
    }

    /// A menu item that runs a closure.
    final class ActionItem: NSMenuItem {
        private let run: () -> Void

        init(_ title: String, enabled: Bool = true, _ run: @escaping () -> Void) {
            self.run = run
            super.init(title: title, action: #selector(runAction), keyEquivalent: "")
            target = self
            isEnabled = enabled
        }

        required init(coder: NSCoder) {
            fatalError("Not made from a nib")
        }

        @objc private func runAction() { run() }
    }
#endif
