import SwiftUI
import Testing

@testable import UsualUI

/// The drawn placeholder is up only while the field is empty and nothing else occupies it, and
/// VoiceOver still hears the prompt from the field.
@MainActor struct PlaceholderInkTests {
    @Test func showsOnlyWhenEmptyAndIdle() {
        #expect(DrawnPlaceholder.shows(text: "", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "a", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: true, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: false, hidden: true))
        #expect(!DrawnPlaceholder.shows(text: "grey words", composing: false, hidden: true))
    }

    @Test func theFieldKeepsThePromptAndTheDrawingIsSilent() {
        let drawn = DrawnPlaceholder(prompt: "Ask Atlas", text: "")
        #expect(drawn.prompt == "Ask Atlas")
        #expect(DrawnPlaceholder.shows(text: drawn.text, composing: drawn.composing, hidden: drawn.hidden))
        #expect(DrawnPlaceholder.spoken(prompt: "Ask Atlas", text: "", composing: false, hidden: false) == "Ask Atlas")
        #expect(DrawnPlaceholder.spoken(prompt: "Ask Atlas", text: "Hello", composing: false, hidden: false) == "Hello")
    }

    @Test func dictationHidesThePlaceholderBesideTheGreyWords() {
        #expect(!DrawnPlaceholder.shows(text: "", composing: false, hidden: true))
        #expect(!DrawnPlaceholder.shows(text: "grey words", composing: false, hidden: true))
        #expect(DrawnPlaceholder.spoken(prompt: "", text: "grey words", composing: false, hidden: true) == "grey words")
    }
}
