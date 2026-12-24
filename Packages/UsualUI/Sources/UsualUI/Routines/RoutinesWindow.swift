import HermesKit
import SwiftUI

#if os(macOS)
    /// The Mac's Routines window: every Bot's routines and the Inbox, with the routine or result you
    /// open in a side panel beside them, as a Bot's profile sits beside its chat. Opened from the
    /// sidebar's Routines button, Go › Routines and a result's notification.
    public struct RoutinesWindow: View {
        /// The window's scene ID, for `openWindow`.
        public static let id = "routines"

        let model: AppModel

        @State private var opened: OpenRoutine?
        /// The Inbox result open in the panel, in place of a routine.
        @State private var result: InboxChat?
        /// The picture viewer is open, and takes the keys.
        @State private var showsPicture = false

        public init(model: AppModel) {
            self.model = model
        }

        public var body: some View {
            Group {
                if case .signedIn = model.session {
                    let groups = model.routineGroups
                    AllRoutinesView(
                        groups: groups, inbox: inbox,
                        open: {
                            closeResult()
                            opened = $0
                        }, opened: opened
                    )
                    .sidePanel(
                        isPresented: panelGroup(in: groups) != nil || result != nil, widthKey: "routinePanelWidth",
                        idealWidth: ProfilePanel.width, widthRange: ProfilePanel.width...520,
                        closeTitle: result == nil ? "Close Routine" : "Close Result"
                    ) {
                        closePanel()
                    } panel: {
                        panel(groups)
                    }
                    .onExitCommand(perform: opened == nil && result == nil ? nil : { closePanel() })
                    // A reply's session is let go of with the window.
                    .onDisappear { closeResult() }
                } else {
                    ContentUnavailableView(
                        "Not signed in", systemImage: "clock",
                        description: Text("Sign in from the main window to see routines."))
                }
            }
            .pictureViewer(
                library: LibraryReading(model), chatName: { $0 }, isShown: $showsPicture, showInChat: { _, _ in }
            )
            .appPreferences()
            .environment(\.media, model.media)
            .environment(\.botPictures, model.pictures)
            .environment(\.gatewayOnline, model.isOnline)
            .environment(\.linkStatus, model.linkStatus)
            .background(Theme.pane)
            .navigationTitle(Text("Routines"))
            .zoomedFrame(minWidth: 520, minHeight: 420)
            // Another gateway's routines start afresh.
            .id(model.activeGateway?.id)
        }

        private var inbox: InboxAccess {
            InboxAccess(
                inbox: model.inbox, refresh: { await model.refreshInbox() },
                open: { result in
                    opened = nil
                    self.result = model.inbox.open(result)
                }, opened: result?.id)
        }

        private func closePanel() {
            opened = nil
            closeResult()
        }

        private func closeResult() {
            guard result != nil else { return }
            result = nil
            model.inbox.close()
        }

        /// The Bot whose routine is open, while it's still there.
        private func panelGroup(in groups: [RoutineGroup]) -> RoutineGroup? {
            guard let opened else { return nil }
            return groups.first { $0.id == opened.contactID }
        }

        @ViewBuilder private func panel(_ groups: [RoutineGroup]) -> some View {
            if let result {
                let group = groups.first { $0.list.profile == result.result.profile }
                InboxResultView(chat: result, agentName: group?.contact.name ?? result.result.profile) {
                    closeResult()
                }
                .environment(\.routinePanel, RoutinePanel { closeResult() })
                .environment(\.mediaProfile, result.result.profile)
                .id(result.id)
            } else if let opened, let group = panelGroup(in: groups) {
                RoutinePage(sheet: opened.page, list: group.list, agentName: group.contact.name) { self.opened = nil }
                    .environment(\.routinePanel, RoutinePanel { self.opened = nil })
                    .environment(\.mediaProfile, group.list.profile)
                    // Another routine starts on its own first page.
                    .id(opened)
            }
        }
    }
#endif

/// iPhone's Routines, from the chat list: every Bot's routines and the Inbox, each routine or
/// result opening as a sheet, as on a Bot's own Routines page.
struct RoutinesSheet: View {
    let groups: [RoutineGroup]
    /// `nil` leaves the Inbox out.
    var inbox: RoutineInbox? = nil
    var refreshInbox: () async -> Void = {}
    var library: LibraryReading? = nil
    let done: () -> Void

    @State private var opened: OpenRoutine?
    @State private var result: InboxChat?
    @State private var showsPicture = false

    var body: some View {
        NavigationStack {
            AllRoutinesView(groups: groups, inbox: access) { opened = $0 }
                .sheet(item: $result, onDismiss: { inbox?.close() }) { chat in
                    let group = groups.first { $0.list.profile == chat.result.profile }
                    InboxResultView(chat: chat, agentName: group?.contact.name ?? chat.result.profile) {
                        result = nil
                    }
                    .environment(\.mediaProfile, chat.result.profile)
                    .pictureViewer(
                        library: library, chatName: { $0 }, isShown: $showsPicture, showInChat: { _, _ in })
                }
                .navigationTitle("Routines")
                #if os(iOS)
                    .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done", action: done)
                    }
                }
        }
        .tint(Theme.ink)
        .sheet(item: $opened) { opened in
            if let group = groups.first(where: { $0.id == opened.contactID }) {
                RoutinePage(sheet: opened.page, list: group.list, agentName: group.contact.name) {
                    self.opened = nil
                }
                .environment(\.mediaProfile, group.list.profile)
                .pictureViewer(
                    library: library, chatName: { $0 }, isShown: $showsPicture, showInChat: { _, _ in })
            }
        }
    }

    private var access: InboxAccess? {
        inbox.map { inbox in
            InboxAccess(inbox: inbox, refresh: refreshInbox, open: { result = inbox.open($0) }, opened: result?.id)
        }
    }
}
