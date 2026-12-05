import SwiftUI

extension View {
    /// Says when any of this scrolls into sight and when the last of it scrolls out, as
    /// `onScrollVisibilityChange` does. In a conversation that AppKit scrolls, the conversation
    /// works it out (`ConversationInSight`): SwiftUI's own looks for a SwiftUI scroll view,
    /// finds the messages' hosting view instead, which is as tall as the conversation, and says
    /// once that everything in it is in sight.
    func onInSight(_ changed: @escaping (Bool) -> Void) -> some View {
        #if os(macOS)
            modifier(OnInSight(changed: changed))
        #else
            onScrollVisibilityChange(threshold: 0.01, changed)
        #endif
    }
}

#if os(macOS)
    /// Which of a conversation's views its scroll view shows, worked out from where SwiftUI
    /// laid them out, as the pointer's place is (`ConversationPointer`). One per conversation,
    /// kept by its scroll view (`TranscriptScroller`), which says what it shows.
    @MainActor final class ConversationInSight {
        private let regions = NSHashTable<SightRegion>.weakObjects()
        private var settlesSoon = false
        /// The part of the content the scroll view shows; `nil` until it has said. It changes
        /// on every frame of a scroll, which costs nothing while no view asks.
        var shown: CGRect? {
            didSet { if shown != oldValue, regions.anyObject != nil { settleSoon() } }
        }

        /// A region was laid out, here or somewhere new.
        func placed(_ region: SightRegion, at frame: CGRect) {
            region.frame = frame
            regions.add(region)
            settleSoon()
        }

        func removed(_ region: SightRegion) {
            regions.remove(region)
            region.isInSight = false
        }

        /// Told a moment later: the scroll view moves, and SwiftUI says where a region is, in
        /// the middle of an update, when the region's own state can't change.
        private func settleSoon() {
            guard !settlesSoon else { return }
            settlesSoon = true
            DispatchQueue.main.async { [weak self] in
                self?.settlesSoon = false
                self?.settle()
            }
        }

        private func settle() {
            guard let shown else { return }
            for region in regions.allObjects {
                let inSight = region.frame.map { !$0.isEmpty && $0.intersects(shown) } ?? false
                guard inSight != region.isInSight else { continue }
                region.isInSight = inSight
                region.changed(inSight)
            }
        }
    }

    /// Somewhere in a conversation that hears when it scrolls into sight and out of it.
    @MainActor final class SightRegion {
        fileprivate var frame: CGRect?
        fileprivate var isInSight = false
        var changed: (Bool) -> Void = { _ in }
    }

    extension EnvironmentValues {
        /// The conversation these views are in, when AppKit scrolls it.
        @Entry var conversationInSight: ConversationInSight? = nil
    }

    private struct OnInSight: ViewModifier {
        let changed: (Bool) -> Void
        @Environment(\.conversationInSight) private var conversation
        @State private var region = SightRegion()

        func body(content: Content) -> some View {
            if let conversation {
                let _ = region.changed = changed
                content
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(ConversationPointer.space))
                    } action: { frame in
                        conversation.placed(region, at: frame)
                    }
                    .onAppear { if let frame = region.frame { conversation.placed(region, at: frame) } }
                    .onDisappear { conversation.removed(region) }
            } else {
                content.onScrollVisibilityChange(threshold: 0.01, changed)
            }
        }
    }
#endif
