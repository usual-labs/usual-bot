import SwiftUI
import Testing

@testable import UsualUI

/// The drawn placeholder is up only while the field is empty and nothing else occupies it, and
/// the field's name stays the prompt whether the field is empty or not.
@MainActor struct PlaceholderInkTests {
    @Test func showsOnlyWhenEmptyAndIdle() {
        #expect(DrawnPlaceholder.shows(text: "", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "a", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: true, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: false, hidden: true))
        #expect(!DrawnPlaceholder.shows(text: "grey words", composing: false, hidden: true))
    }

    @Test func theFieldNameStaysThePrompt() {
        #expect(DrawnPlaceholder.name(prompt: "Ask Atlas") == "Ask Atlas")
        let empty = DrawnPlaceholder(prompt: "Ask Atlas", text: "")
        #expect(DrawnPlaceholder.name(prompt: empty.prompt) == "Ask Atlas")
        #expect(DrawnPlaceholder.shows(text: empty.text, composing: empty.composing, hidden: empty.hidden))
        let typed = DrawnPlaceholder(prompt: "Ask Atlas", text: "Hello")
        #expect(DrawnPlaceholder.name(prompt: typed.prompt) == "Ask Atlas")
        #expect(!DrawnPlaceholder.shows(text: typed.text, composing: typed.composing, hidden: typed.hidden))
    }

    @Test func dictationHidesThePlaceholderBesideTheGreyWords() {
        #expect(!DrawnPlaceholder.shows(text: "", composing: false, hidden: true))
        #expect(!DrawnPlaceholder.shows(text: "grey words", composing: false, hidden: true))
        #expect(DrawnPlaceholder.name(prompt: "") == "")
    }
}
