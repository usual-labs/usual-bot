#if os(macOS)
    import AppKit

    /// The clip view of a conversation's scroll view (`TranscriptScrollView`): its content starts
    /// at the top.
    final class FlippedClipView: NSClipView {
        override var isFlipped: Bool { true }
    }

    /// The scroll view's document: a plain view around the messages' hosting view.
    final class TranscriptDocument: NSView {
        override var isFlipped: Bool { true }

        /// Counts the whole conversation as drawn. Left to AppKit, only what's near the screen is,
        /// and its scrolling thread stops for the main thread to prepare each stretch beyond
        /// that: a fast scroll showed one frame in twenty late. Nothing is drawn for this:
        /// SwiftUI's layers are there either way, and a message's words are drawn where the
        /// screen may be, whatever counts as prepared (`SelectableTextView.visibleRect`).
        override func prepareContent(in rect: NSRect) {
            super.prepareContent(in: bounds)
        }
    }
#endif
