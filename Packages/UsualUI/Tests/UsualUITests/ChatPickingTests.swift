import HermesKit
import SwiftUI
import Testing

@testable import UsualUI

@MainActor
struct ChatPickingTests {
    private final class Box {
        var selection: Contact.ID?
        var reopened: [Contact.ID] = []
    }

    private func picking(_ box: Box) -> Binding<Contact.ID?> {
        ChatPicking.binding(
            Binding(get: { box.selection }, set: { box.selection = $0 }), reopen: { box.reopened.append($0) })
    }

    @Test func pickingTheChatAlreadyOpenOpensItAgain() {
        let box = Box()
        box.selection = "forge"
        picking(box).wrappedValue = "forge"
        #expect(box.reopened == ["forge"])
        #expect(box.selection == "forge")
    }

    @Test func pickingAnotherChatOpensIt() {
        let box = Box()
        box.selection = "forge"
        picking(box).wrappedValue = "atlas"
        #expect(box.selection == "atlas")
        #expect(box.reopened.isEmpty)

        picking(box).wrappedValue = nil
        #expect(box.selection == nil)
        #expect(box.reopened.isEmpty)
    }
}
