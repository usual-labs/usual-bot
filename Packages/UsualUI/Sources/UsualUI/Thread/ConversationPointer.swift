#if os(macOS)
    import AppKit
    import SwiftUI

    /// Which messages the pointer is over in a conversation, worked out from where SwiftUI laid
    /// them out. One per conversation, kept by its scroll view (`TranscriptScroller`), which says
    /// where the pointer is.
    ///
    /// In place of a tracking view behind every message: AppKit goes through every view inside
    /// a scroll view on every frame of a scroll, so those cost more the longer the chat was. It
    /// also holds still while a scroll is under way (`holds`), when the messages passing under
    /// a still pointer each showed their bar for a moment.
    @MainActor final class ConversationPointer {
        /// The conversation's content, which the regions' frames are in.
        nonisolated static let space = "conversationPointer"

        private let regions = NSHashTable<PointerRegion>.weakObjects()
        private var settlesSoon = false
        /// Where the pointer is in the content, or `nil` while it's elsewhere.
        var location: CGPoint? {
            didSet { if location != oldValue { settle() } }
        }
        /// A scroll is under way: the message that had the pointer keeps it, and no other gets
        /// it, until the scroll ends, as a web page leaves what's hovered alone while it scrolls.
        /// Taking the bar away as a scroll began was work in the scroll's first frames, which
        /// came late.
        var holds = false {
            didSet { if holds != oldValue { settle() } }
        }

        /// A region was laid out, here or somewhere new. Told a moment later: SwiftUI says so
        /// in the middle of its update, when the region's own state can't change.
        func placed(_ region: PointerRegion, at frame: CGRect) {
            region.frame = frame
            regions.add(region)
            guard !settlesSoon else { return }
            settlesSoon = true
            DispatchQueue.main.async { [weak self] in
                self?.settlesSoon = false
                self?.settle()
            }
        }

        func removed(_ region: PointerRegion) {
            regions.remove(region)
            region.isInside = false
        }

        private func settle() {
            guard !holds else { return }
            for region in regions.allObjects {
                let inside = location.map { region.frame?.contains($0) ?? false } ?? false
                guard inside != region.isInside else { continue }
                region.isInside = inside
                region.changed(inside)
            }
        }
    }

    /// Somewhere in a conversation that hears when the pointer comes over it.
    @MainActor final class PointerRegion {
        fileprivate var frame: CGRect?
        fileprivate var isInside = false
        var changed: (Bool) -> Void = { _ in }
    }

    extension EnvironmentValues {
        /// The conversation these views are in, when AppKit scrolls it.
        @Entry var conversationPointer: ConversationPointer? = nil
    }

    extension View {
        /// Says when the pointer comes over this and when it leaves, as `onHover` does. Inside
        /// a conversation the conversation works it out (`ConversationPointer`); anywhere else
        /// a tracking view does (`PointerTracking`). Not `onHover`: one in a conversation slows
        /// every frame of a scroll, as one `help` does (`tip`).
        func onPointer(_ changed: @escaping (Bool) -> Void) -> some View {
            modifier(OnPointer(changed: changed))
        }
    }

    private struct OnPointer: ViewModifier {
        let changed: (Bool) -> Void
        @Environment(\.conversationPointer) private var pointer
        @State private var region = PointerRegion()

        func body(content: Content) -> some View {
            if let pointer {
                let _ = region.changed = changed
                content
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(ConversationPointer.space))
                    } action: { frame in
                        pointer.placed(region, at: frame)
                    }
                    .onAppear { if let frame = region.frame { pointer.placed(region, at: frame) } }
                    .onDisappear { pointer.removed(region) }
            } else {
                content.background(PointerTracking(changed: changed))
            }
        }
    }
#endif
