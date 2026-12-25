import HermesKit
import SwiftUI

#if os(iOS)
    import UIKit
#endif

extension EnvironmentValues {
    /// The state of pull requests and issues replies link to; set by the signed-in window.
    @Entry var trackedLinks: TrackedLinkStore?
}

/// A GitHub pull request or Linear issue a reply links to, as a chip with its live state: "PR #128
/// Merged", "DOC-42 In Progress". Hermes 1.0 looks it up with the Bot's own GitHub or Linear access.
/// Asks only once it's in sight. Where the state can't be told (offline, an older Hermes, no access)
/// there's no chip: the link shows only in the reply's words, as other links do.
struct TrackedLinkChip: View {
    let url: URL
    let link: TrackedLink

    @Environment(\.trackedLinks) private var store
    /// The Bot that wrote the reply: the chat's, or in a room, the member's.
    @Environment(\.mediaProfile) private var profile
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.openURL) private var openURL
    @State private var status: TrackedLinkStatus?
    @State private var failed = false
    @State private var inSight = false

    var body: some View {
        Group {
            if failed || store == nil || profile == nil {
                EmptyView()
            } else {
                chip(status ?? profile.flatMap { store?.kept(link, profile: $0) })
            }
        }
        .onInSight { inSight = $0 }
        // Asked again when the connection comes back, as a post on X is.
        .task(id: TaskKey(link: link, profile: profile, isOnline: isOnline, inSight: inSight)) {
            guard inSight, status == nil, let store, let profile else { return }
            if let known = store.kept(link, profile: profile) {
                status = known
                return
            }
            let answer = await store.status(of: link, profile: profile)
            status = answer
            // Offline it stays a chip without a state, so it's asked again when the connection
            // comes back: nothing in its place would never ask.
            failed = answer == nil && isOnline
        }
    }

    private func chip(_ status: TrackedLinkStatus?) -> some View {
        Button {
            openURL(url)
        } label: {
            HStack(spacing: 5) {
                Image(systemName: Self.symbol(for: status?.state, link: link))
                    .scaledFont(size: 11.5, weight: .semibold)
                    .foregroundStyle(Self.color(for: status?.state))
                Text(verbatim: link.label)
                    .scaledFont(size: 12.5, weight: .medium)
                    .foregroundStyle(Theme.ink)
                if let status {
                    Text(verbatim: status.name)
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
            .lineLimit(1)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(Theme.codeFill, in: Capsule())
            .overlay(Capsule().strokeBorder(Theme.border))
            .contentShape(Capsule())
        }
        .buttonStyle(.clickable(.plain))
        .tip(status.map(\.title).flatMap { $0.isEmpty ? nil : $0 } ?? url.absoluteString, hint: false)
        #if os(iOS)
            .contextMenu {
                Section(status.map(\.title).flatMap { $0.isEmpty ? nil : $0 } ?? link.label) {
                    Button("Open Link", systemImage: "safari") { openURL(url) }
                    Button("Copy Link", systemImage: "doc.on.doc") { UIPasteboard.general.url = url }
                }
            }
        #endif
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: Self.spoken(link, status)))
        .accessibilityHint(Text("Opens the link"))
        .accessibilityAddTraits(.isLink)
    }

    /// "Pull request 128, Merged: Add hybrid search to the docs"
    nonisolated static func spoken(_ link: TrackedLink, _ status: TrackedLinkStatus?) -> String {
        let name =
            switch link {
            case .pullRequest(_, _, let number): String(localized: "Pull request \(number)")
            case .linearIssue(_, let identifier): identifier
            }
        guard let status else { return name }
        return status.title.isEmpty ? "\(name), \(status.name)" : "\(name), \(status.name): \(status.title)"
    }

    nonisolated static func symbol(for state: TrackedLinkStatus.State?, link: TrackedLink) -> String {
        switch state {
        case nil:
            if case .pullRequest = link { "arrow.triangle.pull" } else { "circle" }
        case .open, .draft, .closed: "arrow.triangle.pull"
        case .merged: "arrow.triangle.merge"
        case .triage, .unstarted: "circle"
        case .backlog: "circle.dashed"
        case .started: "circle.lefthalf.filled"
        case .completed: "checkmark.circle.fill"
        case .canceled: "xmark.circle.fill"
        }
    }

    /// As GitHub and Linear colour them, in the app's own shades.
    nonisolated static func color(for state: TrackedLinkStatus.State?) -> Color {
        switch state {
        case .open: Theme.online
        case .merged, .completed: Color(light: 0x8250DF, dark: 0xA371F7)
        case .closed: Theme.danger
        case .started: Theme.updateDot
        case nil, .draft, .triage, .backlog, .unstarted, .canceled: Theme.secondaryInk
        }
    }

    private struct TaskKey: Equatable {
        let link: TrackedLink
        let profile: String?
        let isOnline: Bool
        let inSight: Bool
    }
}
