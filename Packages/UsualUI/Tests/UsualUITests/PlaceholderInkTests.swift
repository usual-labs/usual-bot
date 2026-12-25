import Testing

@testable import UsualUI

/// The drawn placeholder is up only while the field is empty and nothing else occupies it: not
/// under typed words, an input method's marked text, or dictation's grey words.
@MainActor struct PlaceholderInkTests {
    @Test func showsOnlyWhenEmptyAndIdle() {
        #expect(DrawnPlaceholder.shows(text: "", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "a", composing: false, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: true, hidden: false))
        #expect(!DrawnPlaceholder.shows(text: "", composing: false, hidden: true))
    }
}
