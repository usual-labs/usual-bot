import HermesKit
import SwiftUI

/// Asks the Bot's Hermes for the state of the pull requests and issues a text's links name,
/// as the chip does: only once the text is in sight, never in the background, again when the
/// connection comes back. The Bot is the chat's, or in a room the member's.
struct InlineLinkLookup: ViewModifier {
    let links: [TrackedLink]
    @Binding var states: [TrackedLink: TrackedLinkStatus]
    @Environment(\.trackedLinks) private var store
    @Environment(\.mediaProfile) private var profile
    @Environment(\.gatewayOnline) private var isOnline
    @State private var inSight = false

    func body(content: Content) -> some View {
        if links.isEmpty || store == nil || profile == nil {
            content
        } else {
            content
                .onInSight { inSight = $0 }
                .task(id: Key(links: links, profile: profile, isOnline: isOnline, inSight: inSight)) {
                    guard inSight, let store, let profile else { return }
                    for link in links where states[link] == nil {
                        if let known = store.kept(link, profile: profile) {
                            states[link] = known
                        } else if let answer = await store.status(of: link, profile: profile) {
                            guard !Task.isCancelled else { return }
                            states[link] = answer
                        }
                    }
                }
        }
    }

    private struct Key: Equatable {
        let links: [TrackedLink]
        let profile: String?
        let isOnline: Bool
        let inSight: Bool
    }
}
