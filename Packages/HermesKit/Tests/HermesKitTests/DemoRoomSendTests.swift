import Foundation
import Testing

@testable import HermesKit

@MainActor
struct DemoRoomSendTests {
    /// A demo chat with a card waiting still answers. The launch room should too, and the card stays.
    @Test func theLaunchRoomRepliesWhileItsApprovalCardWaits() async throws {
        let model = AppModel.demo()
        let forge = try #require(model.threads["forge"])
        forge.demoReplyPace = 0
        #expect(!forge.approvals.isEmpty)
        let forgeBefore = forge.state.items.count
        forge.send("Can we talk about the launch?")
        try await waitUntilOnMain {
            let added = forge.state.items.dropFirst(forgeBefore)
            return added.contains { if case .assistant(let text) = $0.content { !text.isEmpty } else { false } }
                && !forge.state.isRunning
        }
        #expect(!forge.approvals.isEmpty)

        let roomContact = try #require(model.sidebarContacts.first { $0.kind != .agent })
        let room = try #require(model.room(for: roomContact))
        #expect(!room.approvals.isEmpty)
        let before = room.state.items.count
        room.send("Can we talk about the launch?")
        try await waitUntilOnMain(seen: { "items \(room.state.items.count)" }) {
            room.state.items.dropFirst(before).contains {
                if case .member = $0.content { true } else { false }
            }
        }
        let added = room.state.items.dropFirst(before)
        #expect(added.contains { if case .user(let text) = $0.content { text.contains("launch") } else { false } })
        #expect(
            added.filter { if case .member = $0.content { true } else { false } }.count == 1,
            "added \(added.map(\.content))")
        #expect(!room.approvals.isEmpty)
    }
}
