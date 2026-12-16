import CoreGraphics
import HermesKit
import Testing

@testable import UsualUI

/// The kept chats share one message box, and each keeps the room its own box last needed. On
/// `main` (8b11f5ad) the box's chat and its height were written one after the other, and a chat
/// could take the height in between, which was the last chat's.
struct ComposerRoomsTests {
    private static let forge: CGFloat = 154
    private static let atlas: CGFloat = 188

    /// What a switch from Atlas to Forge measures: first with Atlas's room above the box, then
    /// with Forge's own.
    private static let atlasToForge = [
        ComposerMeasure(chat: "forge", height: 174, settled: false),
        ComposerMeasure(chat: "forge", height: forge, settled: true),
    ]

    @Test func aChatTakesOnlyHeightsMeasuredForIt() {
        var rooms = ComposerRooms()
        _ = rooms.take(ComposerMeasure(chat: "atlas", height: Self.atlas, settled: true))
        for measure in Self.atlasToForge { _ = rooms.take(measure) }
        #expect(rooms.room(for: "forge") == Self.forge)
        #expect(rooms.room(for: "atlas") == Self.atlas)
    }

    /// In whatever order a switch's measures land, and whichever chat's come first, a chat only
    /// ever has nothing or a height measured, settled, for it.
    @Test func noOrderOfMeasuresGivesAChatAnotherChatsHeight() {
        let measures =
            Self.atlasToForge + [
                ComposerMeasure(chat: "atlas", height: 208, settled: false),
                ComposerMeasure(chat: "atlas", height: Self.atlas, settled: true),
            ]
        for order in permutations(measures) {
            var rooms = ComposerRooms()
            for measure in order {
                _ = rooms.take(measure)
                #expect([nil, Self.forge].contains(rooms.room(for: "forge")), "\(order)")
                #expect([nil, Self.atlas].contains(rooms.room(for: "atlas")), "\(order)")
            }
        }
    }

    /// Going back to a chat whose box hasn't changed changes nothing, so the pane isn't updated
    /// and no kept chat is laid out again.
    @Test func measuringTheSameHeightAgainChangesNothing() {
        var rooms = ComposerRooms()
        let first = rooms.take(ComposerMeasure(chat: "forge", height: Self.forge, settled: true))
        let again = rooms.take(ComposerMeasure(chat: "forge", height: Self.forge, settled: true))
        let unsettled = rooms.take(ComposerMeasure(chat: "forge", height: 174, settled: false))
        #expect(first)
        #expect(!again)
        #expect(!unsettled)
        #expect(rooms.room(for: "forge") == Self.forge)
    }

    private func permutations<T>(_ items: [T]) -> [[T]] {
        guard items.count > 1 else { return [items] }
        return items.indices.flatMap { index in
            var rest = items
            let first = rest.remove(at: index)
            return permutations(rest).map { [first] + $0 }
        }
    }
}
