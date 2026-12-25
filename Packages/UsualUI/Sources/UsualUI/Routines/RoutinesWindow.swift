import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit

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
                library: LibraryReading(model), chatName: { $0 }, isShown: .constant(false), showInChat: { _, _ in },
                closesWithWindow: true
            )
            .appPreferences()
            .environment(\.media, model.media)
            .environment(\.botPictures, model.pictures)
            .environment(\.gatewayOnline, model.isOnline)
            .environment(\.linkStatus, model.linkStatus)
            .background(Theme.pane)
            .navigationTitle(Text("Routines"))
            // 520 fits the list alone. With a result open the side panel keeps 390, and the list
            // needs 233 more before its edges and "4 hours ago" stay inside: 623.
            .zoomedFrame(minWidth: sidePanelOpen ? 623 : 520, minHeight: 420)
            .background(RoutinesWindowMinimum(width: sidePanelOpen ? 623 : 520))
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

        /// A result or a routine is open in the side panel, which keeps 390 points.
        private var sidePanelOpen: Bool { opened != nil || result != nil }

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

    /// The window can be 520 wide with the list alone. Opening the side panel raises the minimum,
    /// and a narrower window grows to it. Closing the panel puts the minimum back to 520.
    private struct RoutinesWindowMinimum: NSViewRepresentable {
        var width: CGFloat
        @Environment(\.windowZoom) private var zoom

        func makeNSView(context: Context) -> WidthView {
            WidthView()
        }

        func updateNSView(_ view: WidthView, context: Context) {
            view.minimum = Theme.zoomed(width, for: zoom)
            view.apply()
        }

        final class WidthView: NSView {
            var minimum: CGFloat = 520

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                apply()
            }

            func apply() {
                guard let window else { return }
                var size = window.minSize
                size.width = minimum
                window.minSize = size
                guard window.frame.width + 0.5 < minimum else { return }
                var frame = window.frame
                frame.size.width = minimum
                window.setFrame(frame, display: true)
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
    /// Required: without it the sheet has no viewer, and a picture opens the window's, behind the sheet.
    let library: LibraryReading?
    let done: () -> Void

    @State private var opened: OpenRoutine?
    @State private var result: InboxChat?

    var body: some View {
        NavigationStack {
            AllRoutinesView(groups: groups, inbox: access) { opened = $0 }
                .sheet(item: $result, onDismiss: { inbox?.close() }) { chat in
                    let group = groups.first { $0.list.profile == chat.result.profile }
                    InboxResultView(chat: chat, agentName: group?.contact.name ?? chat.result.profile) {
                        result = nil
                    }
                    .environment(\.mediaProfile, chat.result.profile)
                    .sheetPictureViewer(library: library)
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
                .sheetPictureViewer(library: library)
            }
        }
    }

    private var access: InboxAccess? {
        inbox.map { inbox in
            InboxAccess(inbox: inbox, refresh: refreshInbox, open: { result = inbox.open($0) }, opened: result?.id)
        }
    }
}
