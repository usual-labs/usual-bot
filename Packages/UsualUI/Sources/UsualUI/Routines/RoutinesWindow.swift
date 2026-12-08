import HermesKit
import SwiftUI

#if os(macOS)
    /// The Mac's Routines window: every Bot's routines, with the one you open in a side panel
    /// beside them, as a Bot's profile sits beside its chat. Opened from the sidebar's Routines
    /// button and Go › Routines.
    public struct RoutinesWindow: View {
        /// The window's scene ID, for `openWindow`.
        public static let id = "routines"

        let model: AppModel

        @State private var opened: OpenRoutine?

        public init(model: AppModel) {
            self.model = model
        }

        public var body: some View {
            Group {
                if case .signedIn = model.session {
                    let groups = model.routineGroups
                    AllRoutinesView(groups: groups, open: { opened = $0 }, opened: opened)
                        .sidePanel(
                            isPresented: panelGroup(in: groups) != nil, widthKey: "routinePanelWidth",
                            idealWidth: ProfilePanel.width, widthRange: ProfilePanel.width...520,
                            closeTitle: "Close Routine"
                        ) {
                            opened = nil
                        } panel: {
                            panel(groups)
                        }
                        .onExitCommand(perform: opened == nil ? nil : { opened = nil })
                } else {
                    ContentUnavailableView(
                        "Not signed in", systemImage: "clock",
                        description: Text("Sign in to a gateway in the main window to see its routines."))
                }
            }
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

        /// The Bot whose routine is open, while it's still there.
        private func panelGroup(in groups: [RoutineGroup]) -> RoutineGroup? {
            guard let opened else { return nil }
            return groups.first { $0.id == opened.contactID }
        }

        @ViewBuilder private func panel(_ groups: [RoutineGroup]) -> some View {
            if let opened, let group = panelGroup(in: groups) {
                RoutinePage(sheet: opened.page, list: group.list, agentName: group.contact.name) { self.opened = nil }
                    .environment(\.routinePanel, RoutinePanel { self.opened = nil })
                    .environment(\.mediaProfile, group.list.profile)
                    // Another routine starts on its own first page.
                    .id(opened)
            }
        }
    }
#endif

/// iPhone's Routines, from the chat list: every Bot's routines, each opening as a sheet, as on a
/// Bot's own Routines page.
struct RoutinesSheet: View {
    let groups: [RoutineGroup]
    let done: () -> Void

    @State private var opened: OpenRoutine?

    var body: some View {
        NavigationStack {
            AllRoutinesView(groups: groups) { opened = $0 }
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
            }
        }
    }
}
