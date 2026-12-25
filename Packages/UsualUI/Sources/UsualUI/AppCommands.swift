import HermesKit
import SwiftUI

/// Next and Previous Chat: the sidebar's order, without the chats in folded sections.
enum ChatOrder {
    static func shown(_ blocks: [SidebarBlock], isFolded: (SidebarBlock.ID) -> Bool) -> [Contact] {
        blocks.flatMap { isFolded($0.id) ? [] : $0.contacts }
    }

    /// The chat `step` away from `current`, wrapping around. With none open (or one not listed),
    /// forward starts at the first and back at the last.
    static func step(from current: Contact.ID?, by step: Int, in ids: [Contact.ID]) -> Contact.ID? {
        guard !ids.isEmpty else { return nil }
        guard let index = current.flatMap({ ids.firstIndex(of: $0) }) else {
            return step > 0 ? ids.first : ids.last
        }
        return ids[((index + step) % ids.count + ids.count) % ids.count]
    }

    /// The chat to open once `id` is gone, deleted or hidden: the one below it, else the one above.
    static func neighbour(of id: Contact.ID, in ids: [Contact.ID]) -> Contact.ID? {
        guard let index = ids.firstIndex(of: id) else { return nil }
        if index + 1 < ids.count { return ids[index + 1] }
        return index > 0 ? ids[index - 1] : nil
    }

    /// The open chat going, hidden or deleted: made while it's still listed, then `settle`d once
    /// it's gone. `nil` when the chat going isn't the one open.
    struct Departure {
        let id: Contact.ID
        let next: Contact.ID?

        init?(_ id: Contact.ID, open: Contact.ID?, in ids: [Contact.ID]) {
            guard open == id else { return nil }
            self.id = id
            next = ChatOrder.neighbour(of: id, in: ids)
        }

        /// What's open once it's gone. The list lets go of a row that's gone, so by then nothing
        /// may be open; a chat picked meanwhile stays.
        func settle(_ open: Contact.ID?) -> Contact.ID? {
            open == id || open == nil ? next : open
        }
    }

    /// ⌘1 to ⌘9 open the first nine chats of that order.
    static func numbered(_ ids: [Contact.ID]) -> [Contact.ID: Int] {
        Dictionary(zip(ids.prefix(9), 1...9), uniquingKeysWith: { first, _ in first })
    }
}

/// The chat open now, in an object every copy of a view shares, for a closure made by an
/// earlier copy to read.
@MainActor final class OpenChat {
    var id: Contact.ID?
}

/// Back and Forward (⌘[ and ⌘]): the chats and rooms you opened, as a browser keeps pages.
struct ChatHistory: Equatable {
    private(set) var back: [Contact.ID] = []
    private(set) var forward: [Contact.ID] = []
    private(set) var current: Contact.ID?
    /// Far enough back for anyone; older ones drop off.
    static let limit = 50

    /// You opened `id` yourself: it goes on top, and what was ahead is gone.
    mutating func visit(_ id: Contact.ID?) {
        guard id != current else { return }
        if let current {
            back.removeAll { $0 == current }
            back.append(current)
            if back.count > Self.limit { back.removeFirst(back.count - Self.limit) }
        }
        forward.removeAll()
        current = id
    }

    /// The chat before this one that's still there, skipping the deleted and hidden.
    mutating func goBack(among ids: Set<Contact.ID>) -> Contact.ID? {
        back.removeAll { !ids.contains($0) }
        guard let target = back.popLast() else { return nil }
        if let current { forward.append(current) }
        current = target
        return target
    }

    mutating func goForward(among ids: Set<Contact.ID>) -> Contact.ID? {
        forward.removeAll { !ids.contains($0) }
        guard let target = forward.popLast() else { return nil }
        if let current { back.append(current) }
        current = target
        return target
    }

    func canGoBack(among ids: Set<Contact.ID>) -> Bool { back.contains(where: ids.contains) }
    func canGoForward(among ids: Set<Contact.ID>) -> Bool { forward.contains(where: ids.contains) }
}

#if os(macOS)
    /// What the main window in front offers the menu bar. `nil` actions are disabled there.
    struct WindowCommands {
        var newBot: (() -> Void)?
        var newRoom: (() -> Void)?
        var search: () -> Void
        /// Collapse or Expand Sidebar; `nil` when the window is too narrow to leave the rail.
        var sidebar: (title: LocalizedStringKey, toggle: () -> Void)?
        var previousChat: (() -> Void)?
        var nextChat: (() -> Void)?
        var back: (() -> Void)?
        var forward: (() -> Void)?
        var showShortcuts: (() -> Void)?
        /// Window ▸ Library; `nil` while another sheet is up.
        var library: (() -> Void)?
        /// The chats ⌘1 to ⌘9 open, in order.
        var numberedChats: [(name: String, open: () -> Void)] = []
        /// The sidebar's Unread filter.
        var unreadOnly: Binding<Bool>?
        /// Mark All as Read; `nil` while nothing is unread.
        var markAllRead: (() -> Void)?
        /// Pause Every Bot; `nil` while every Bot is paused, or nothing can be paused.
        var pauseAll: (() -> Void)?
        /// Resume All, with how many are paused; `nil` while none is, or nothing can be resumed.
        var resumeAll: (count: Int, run: () -> Void)?
    }

    /// The open chat's side panel: an agent's profile or a room's details.
    struct ChatPanelCommand {
        let title: LocalizedStringKey
        let toggle: () -> Void
    }

    /// The open chat or room's Stop; `stop` is `nil` while nothing runs.
    struct StopReplyCommand {
        let stop: (() -> Void)?
    }

    extension FocusedValues {
        @Entry var windowCommands: WindowCommands?
        @Entry var chatPanel: ChatPanelCommand?
        @Entry var stopReply: StopReplyCommand?
        @Entry var openDraftEditor: OpenDraftEditorCommand?
    }

    /// The menu bar's File, View, Go and Help items for the main window.
    public struct UsualBotCommands: Commands {
        @FocusedValue(\.windowCommands) private var window
        @FocusedValue(\.chatPanel) private var panel
        @FocusedValue(\.stopReply) private var stopReply
        @FocusedValue(\.openDraftEditor) private var openDraftEditor
        @FocusedValue(\.chatFind) private var chatFind
        /// The terminal drawer's shell has the keyboard: ⌥↑ and ⌥↓ are its keys then.
        @FocusedValue(\.shellHasFocus) private var shellHasFocus
        @FocusedValue(\.terminal) private var terminal
        @FocusedValue(\.chatAlerts) private var alerts
        @FocusedValue(\.exportChat) private var exportChat
        @FocusedValue(\.showAllowed) private var showAllowed
        /// An open picture: View's zoom items zoom it instead of the window.
        @FocusedValue(\.pictureZoom) private var pictureZoom
        /// An open table: View's zoom items zoom it instead of the window.
        @FocusedValue(\.tableZoom) private var tableZoom
        @FocusedValue(\.chatLink) private var chatLink
        @Environment(\.openWindow) private var openWindow
        @Environment(\.openSettings) private var openSettings
        @AppStorage(Zoom.key) private var zoom = Zoom.initialLevel(
            chatTextSize: UserDefaults.standard.integer(forKey: AppPreferences.textSizeKey))
        /// Settings › Diagnostics records: Help › Mark a Slow Moment works.
        @AppStorage(Diagnostics.recordKey) private var recordsDiagnostics = false

        /// For Help › Report a Problem; without it the window opens with whatever it last read.
        private let model: AppModel?

        public init(model: AppModel? = nil) {
            self.model = model
        }

        /// Settings › Privacy's lock is closed: the commands are off, like the window they act on.
        private var isLocked: Bool { model?.lock.isLocked == true }

        /// A picture or table is open over the window: items that act on the chat or the window
        /// behind it are off, since what they'd change can't be seen. Copy, zoom, Settings and
        /// Quit stay on.
        private var isCovered: Bool { pictureZoom != nil || tableZoom != nil }

        /// The system's Quit did nothing while a window showed a sheet: SwiftUI puts a closed sheet
        /// back while its state says it's open, and refuses to quit while one is up. So this
        /// closes the sheets and quits, and if that's refused, exits: the app keeps nothing that
        /// only quitting writes.
        static func quit() {
            for window in NSApp.windows {
                for sheet in window.sheets { sheet.close() }
            }
            NSApp.terminate(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { exit(0) }
        }

        public var body: some Commands {
            CommandGroup(replacing: .appTermination) {
                Button("Quit Usual Bot", action: Self.quit).keyboardShortcut("q")
            }
            // Replaces New Window: a second main window would share the first one's open chat. A chat
            // opens in a window of its own instead (`ChatWindow`).
            CommandGroup(replacing: .newItem) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Button("New Bot") { window?.newBot?() }
                        .keyboardShortcut("n")
                        .disabled(window?.newBot == nil)
                    Button("New Room") { window?.newRoom?() }
                        .keyboardShortcut("n", modifiers: [.command, .shift])
                        .disabled(window?.newRoom == nil)
                    Divider()
                    Button("Open in New Window") { chatLink?.openWindow?() }
                        .keyboardShortcut("o", modifiers: [.command, .option])
                        .disabled(chatLink?.openWindow == nil)
                    Button("Copy Link to Chat") { chatLink?.copy() }
                        .disabled(chatLink == nil)
                }
                .disabled(isLocked || isCovered)
            }
            CommandGroup(replacing: .importExport) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    // Over the main window, signed in or not: before sign-in it asks for Hermes first.
                    Button("Bring Over from Another Bot") {
                        model?.requestedBringOver = true
                        BringOverWindow.showMain(openWindow)
                    }
                    .disabled(model == nil)
                    Button("Export Chat") { exportChat?.open() }
                        .keyboardShortcut("e", modifiers: [.command, .shift])
                        .disabled(exportChat == nil)
                    Button("Open in Editor") { openDraftEditor?.open() }
                        .keyboardShortcut("e", modifiers: [.command, .option])
                        .disabled(openDraftEditor == nil)
                }
                .disabled(isLocked || isCovered)
            }
            CommandGroup(after: .pasteboard) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Divider()
                    // In the open chat or room; with none open, search everything (⌘K).
                    Button(chatFind == nil ? "Find" : "Find in Chat") {
                        if let chatFind { chatFind.find() } else { window?.search() }
                    }
                    .keyboardShortcut("f")
                    .disabled(window == nil && chatFind == nil)
                    Button("Find Next") { chatFind?.step(1) }
                        .keyboardShortcut("g")
                        .disabled(chatFind == nil)
                    Button("Find Previous") { chatFind?.step(-1) }
                        .keyboardShortcut("g", modifiers: [.command, .shift])
                        .disabled(chatFind == nil)
                }
                .disabled(isLocked || isCovered)
            }
            CommandGroup(replacing: .sidebar) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Button(window?.sidebar?.title ?? "Collapse Sidebar") { window?.sidebar?.toggle() }
                        .keyboardShortcut("s", modifiers: [.command, .control])
                        .disabled(window?.sidebar == nil)
                    Toggle("Show Unread Only", isOn: window?.unreadOnly ?? .constant(false))
                        .disabled(window?.unreadOnly == nil)
                    Button("Mark All as Read") { window?.markAllRead?() }
                        .disabled(window?.markAllRead == nil)
                    Button(panel?.title ?? "Show Profile") { panel?.toggle() }
                        .keyboardShortcut("i")
                        .disabled(panel == nil)
                    Button(terminal?.isShown == true ? "Hide Terminal" : "Show Terminal") { terminal?.toggle() }
                        .keyboardShortcut("j")
                        .disabled(terminal == nil)
                    if let alerts {
                        Menu("Notifications") {
                            ChatAlertsItems(contact: alerts.contact, push: alerts.push, isOnline: alerts.isOnline)
                        }
                    } else {
                        Menu("Notifications") {}.disabled(true)
                    }
                    Button("What You've Allowed") { showAllowed?.open() }
                        .disabled(showAllowed == nil)
                    Divider()
                    // Where Safari keeps Stop, on the same key.
                    Button("Stop Reply") { stopReply?.stop?() }
                        .keyboardShortcut(".")
                        .disabled(stopReply?.stop == nil)
                    Divider()
                }
                .disabled(isLocked || isCovered)
            }
            CommandGroup(after: .toolbar) {
                Divider()
                if let table = tableZoom?.zoom {
                    Button("Actual Size") { table.wrappedValue.reset() }
                        .keyboardShortcut("0")
                        .disabled(table.wrappedValue.isHome)
                    Button("Zoom In") { table.wrappedValue.zoomIn() }
                        .keyboardShortcut("+")
                        .disabled(!table.wrappedValue.canZoomIn)
                    Button("Zoom Out") { table.wrappedValue.zoomOut() }
                        .keyboardShortcut("-")
                        .disabled(!table.wrappedValue.canZoomOut)
                } else if let picture = pictureZoom?.zoom {
                    Button("Actual Size") { picture.wrappedValue = PictureZoom() }
                        .keyboardShortcut("0")
                        .disabled(!picture.wrappedValue.isZoomed)
                    Button("Zoom In") { picture.wrappedValue.zoomIn() }
                        .keyboardShortcut("+")
                        .disabled(picture.wrappedValue.scale >= PictureZoom.range.upperBound)
                    Button("Zoom Out") { picture.wrappedValue.zoomOut() }
                        .keyboardShortcut("-")
                        .disabled(!picture.wrappedValue.isZoomed)
                } else {
                    Button("Actual Size") { Zoom.set(&zoom, to: Zoom.actualSize) }
                        .keyboardShortcut("0")
                        .disabled(Zoom.level(zoom) == Zoom.actualSize)
                    // ⌘= zooms in too, the key + shares on most keyboards (`ZoomKeys`).
                    Button("Zoom In") { Zoom.set(&zoom, to: Zoom.zoomedIn(zoom)) }
                        .keyboardShortcut("+")
                        .disabled(!Zoom.canZoomIn(zoom))
                    Button("Zoom Out") { Zoom.set(&zoom, to: Zoom.zoomedOut(zoom)) }
                        .keyboardShortcut("-")
                        .disabled(!Zoom.canZoomOut(zoom))
                }
            }
            CommandGroup(before: .windowList) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Button("Library") { window?.library?() }
                        .keyboardShortcut("l", modifiers: [.command, .shift])
                        .disabled(window?.library == nil)
                    Divider()
                }
                .disabled(isLocked || isCovered)
            }
            CommandMenu("Go") {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Group {
                        Button("Search") { window?.search() }
                            .keyboardShortcut("k")
                            .disabled(window == nil)
                        Divider()
                        Button("Back") { window?.back?() }
                            .keyboardShortcut("[")
                            .disabled(window?.back == nil)
                        Button("Forward") { window?.forward?() }
                            .keyboardShortcut("]")
                            .disabled(window?.forward == nil)
                        Divider()
                        // With a draft in the box, the keys move through it as they always do.
                        Button("Your Previous Message") { if !TypedKeys.passToText() { chatFind?.yours(-1) } }
                            .keyboardShortcut(.upArrow, modifiers: .option)
                            .disabled(chatFind == nil || shellHasFocus == true)
                        Button("Your Next Message") { if !TypedKeys.passToText() { chatFind?.yours(1) } }
                            .keyboardShortcut(.downArrow, modifiers: .option)
                            .disabled(chatFind == nil || shellHasFocus == true)
                        Divider()
                        Button("Previous Chat") { window?.previousChat?() }
                            .keyboardShortcut(.tab, modifiers: [.control, .shift])
                            .disabled(window?.previousChat == nil)
                        Button("Next Chat") { window?.nextChat?() }
                            .keyboardShortcut(.tab, modifiers: .control)
                            .disabled(window?.nextChat == nil)
                    }
                    .disabled(isCovered)
                    Divider()
                    // Its own window: on over a picture too.
                    Button("Routines") { openWindow(id: RoutinesWindow.id) }
                        .keyboardShortcut("r", modifiers: [.command, .shift])
                    if let chats = window?.numberedChats, !chats.isEmpty {
                        Divider()
                        ForEach(Array(chats.enumerated()), id: \.offset) { index, chat in
                            Button(chat.name, action: chat.open)
                                .keyboardShortcut(KeyEquivalent(Character("\(index + 1)")))
                        }
                        .disabled(isCovered)
                    }
                }
                .disabled(isLocked)
            }
            CommandGroup(replacing: .appSettings) {
                // macOS's own item ends in "…" (docs/guides/writing.md rule 11). Like it, this one
                // stays on behind the lock and before sign-in: the window covers itself, and opens
                // to unlock. A Settings window already open comes forward.
                Button("Settings") { openSettings() }
                    .keyboardShortcut(",")
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    // Settings › Gateway: what works on Hermes and what's worth doing.
                    Button("Check Hermes") {
                        model?.requestedCheckup = true
                        openSettings()
                    }
                    .disabled(model?.isSignedIn != true)
                    // The plugin, the Bot's browser and computer. Shown in the main window.
                    Button("Plugins") {
                        model?.requestedPlugins = true
                        BringOverWindow.showMain(openWindow)
                    }
                    .disabled(model?.isSignedIn != true)
                    // The Hermes in use as a code for the iPhone to scan.
                    Button("Add iPhone") { openWindow(id: AddPhoneWindow.id) }
                        .disabled(model?.isSignedIn != true)
                    Divider()
                    // Shown in the window in front, Settings included (`asksHermes(model:)`).
                    Button("Ask Hermes") { model?.askHermes() }
                        .disabled(model?.isSignedIn != true)
                    Button("Pause Every Bot") { window?.pauseAll?() }
                        .disabled(window?.pauseAll == nil)
                    if let resume = window?.resumeAll {
                        Button("Resume All (\(resume.count))", action: resume.run)
                    }
                }
                .disabled(isLocked)
            }
            CommandGroup(replacing: .help) {
                // Off behind Settings › Privacy's lock, like the window they act on.
                Group {
                    Link("Usual Bot Help", destination: Self.guide)
                    Button("Keyboard Shortcuts") { window?.showShortcuts?() }
                        .keyboardShortcut("/")
                        .disabled(window?.showShortcuts == nil)
                    Divider()
                    // ⇧⌘M: no item in the app or macOS's own menus has it, and a text field
                    // doesn't take it, so it works wherever the keyboard is.
                    Button("Mark a Slow Moment") { model?.markSlowMoment() }
                        .keyboardShortcut("m", modifiers: [.command, .shift])
                        .disabled(!recordsDiagnostics)
                    // Shows everything a report would include; nothing is sent from the app.
                    Button("Report a Problem") {
                        if let model { ProblemReportWindow.ask(model) }
                        openWindow(id: ProblemReportWindow.id)
                    }
                }
                .disabled(isLocked)
            }
        }

        static let guide = URL(string: "https://github.com/usual-labs/usual-bot/blob/main/docs/guides/user-guide.md")!
    }
#endif
