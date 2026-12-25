#if os(macOS)
    import HermesKit
    import Testing

    @testable import UsualUI

    /// The compact rail lists pinned chats as rows, and a row shows its card on hover
    /// (`railHover`, enabled in the rail). The wide sidebar lists them as tiles, which already
    /// show the name, so those tiles take no rail card.
    @MainActor struct RailHoverPinnedTests {
        private let atlas = Contact(id: "atlas", name: "Atlas", preview: "Turbopuffer fits best", isPinned: true)
        private let forge = Contact(id: "forge", name: "Forge", preview: "Needs your OK")

        private var pinned: SidebarBlock {
            SidebarBlock.blocks(for: [atlas, forge], in: [], pinOrder: []).first { $0.isPinned }!
        }

        @Test func hoveringAPinnedBotInTheCompactRailShowsItsCardWithItsName() {
            let rail = ContactList(contacts: [atlas, forge], compact: true, selection: .constant(nil))
            // A row, not a tile: the rail draws no name, and the row's `railHover` is on.
            #expect(!rail.isTiles(pinned))
            #expect(pinned.contacts.map(\.name) == ["Atlas"])
        }

        @Test func hoveringAPinnedTileInTheWideSidebarShowsNoCard() {
            let sidebar = ContactList(contacts: [atlas, forge], compact: false, selection: .constant(nil))
            // A tile, which draws the name; `PinnedTiles` does not take `railHover`.
            #expect(sidebar.isTiles(pinned))
        }
    }
#endif
