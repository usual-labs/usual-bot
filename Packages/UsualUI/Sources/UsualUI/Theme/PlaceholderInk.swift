import SwiftUI

/// Draws a field's placeholder in `Theme.placeholderInk` where SwiftUI ignores a prompt's colour.
/// The field is given no system placeholder, so only this one is drawn, in the field's own font
/// at the field's text origin. Hidden from hits and from VoiceOver; the field keeps the words.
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

    /// What VoiceOver hears from the field: the prompt while it shows, otherwise the words.
    static func spoken(prompt: String, text: String, composing: Bool, hidden: Bool) -> String {
        let showing = shows(text: text, composing: composing, hidden: hidden) && !prompt.isEmpty
        if showing || text.isEmpty { return prompt.isEmpty ? text : prompt }
        return text
    }

    func body(content: Content) -> some View {
        let showing = Self.shows(text: text, composing: composing, hidden: hidden) && !prompt.isEmpty
        content
            .overlay(alignment: alignment) {
                if showing {
                    Text(prompt)
                        .font(font)
                        .foregroundStyle(Theme.placeholderInk)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            // Empty, VoiceOver hears the prompt; otherwise the words in the field.
            .accessibilityLabel(Text(Self.spoken(prompt: prompt, text: text, composing: composing, hidden: hidden)))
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
