import SwiftUI

#if os(iOS)
    /// Draws a field's placeholder in `Theme.placeholderInk` where SwiftUI ignores a prompt's colour
    /// (iPhone Find). The field is given no system placeholder, so only this one is drawn, in the
    /// field's own font at its text origin. Marked text is in the binding on iPhone, so the words go
    /// as composing starts. Hidden from hits and from VoiceOver; the field's name stays the prompt.
    struct DrawnPlaceholder: ViewModifier {
        let prompt: String
        let text: String
        @Environment(\.font) private var font

        func body(content: Content) -> some View {
            content
                .overlay(alignment: .leading) {
                    // Kept in the tree and cut by opacity, with no animation: the words go in one frame.
                    Text(prompt)
                        .font(font)
                        .foregroundStyle(Theme.placeholderInk)
                        .opacity(text.isEmpty ? 1 : 0)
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
        func drawnPlaceholder(_ prompt: String, text: String) -> some View {
            modifier(DrawnPlaceholder(prompt: prompt, text: text))
        }
    }
#endif
