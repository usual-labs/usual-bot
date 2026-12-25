import SwiftUI

/// Draws a field's placeholder in `Theme.placeholderInk` where SwiftUI ignores a prompt's colour:
/// the Mac message box (which knows when an input method is composing) and iPhone Find. The field
/// is given no system placeholder, so only this one is drawn, in the field's own font at its text
/// origin. Hidden from hits and from VoiceOver; the field's name stays the prompt.
struct DrawnPlaceholder: ViewModifier {
    let prompt: String
    let text: String
    /// Unfinished input-method composition: the field already shows marked text.
    var composing = false
    /// Dictation and the like: the field is showing other words, or none should show.
    var hidden = false
    @Environment(\.font) private var font

    /// iPhone fields centre a single line; the Mac's text starts at the top.
    private var alignment: Alignment {
        #if os(iOS)
            .leading
        #else
            .topLeading
        #endif
    }

    /// Shown only while the field is empty and nothing else occupies it.
    static func shows(text: String, composing: Bool, hidden: Bool) -> Bool {
        text.isEmpty && !composing && !hidden
    }

    func body(content: Content) -> some View {
        let showing = Self.shows(text: text, composing: composing, hidden: hidden) && !prompt.isEmpty
        content
            .overlay(alignment: alignment) {
                // Kept in the tree and cut by opacity: an `if` lets the box's empty-state
                // animation fade the words out under the first letter.
                Text(prompt)
                    .font(font)
                    .foregroundStyle(Theme.placeholderInk)
                    .opacity(showing ? 1 : 0)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .transaction {
                        $0.animation = nil
                        $0.disablesAnimations = true
                    }
            }
            // The name stays the prompt; the typed words are the field's value.
            .accessibilityLabel(Text(prompt))
    }
}

extension View {
    /// A placeholder SwiftUI will not colour: no system prompt, ours in its place.
    func drawnPlaceholder(
        _ prompt: String, text: String, composing: Bool = false, hidden: Bool = false
    ) -> some View {
        modifier(DrawnPlaceholder(prompt: prompt, text: text, composing: composing, hidden: hidden))
    }
}
