import HermesKit
import Testing

@testable import UsualUI

struct ChatOrderTests {
    private let forge = Contact(id: "forge", name: "Forge")
    private let atlas = Contact(id: "atlas", name: "Atlas")
    private let ops = Contact(id: "ops", name: "Ops")
    private let crew = Contact(id: "room:crew", name: "Launch crew", kind: .room(memberIDs: ["forge", "atlas"]))

    private var blocks: [SidebarBlock] {
        [
            SidebarBlock(section: ContactSection(id: "product", name: "Product"), contacts: [forge, atlas]),
            SidebarBlock(section: ContactSection(id: "back", name: "Back office"), contacts: [ops]),
            SidebarBlock(section: nil, contacts: [crew]),
        ]
    }

    @Test func nextAndPreviousFollowTheSidebarAndWrap() {
        let ids = ChatOrder.shown(blocks, isFolded: { _ in false }).map(\.id)
        #expect(ids == ["forge", "atlas", "ops", "room:crew"])
        #expect(ChatOrder.step(from: "atlas", by: 1, in: ids) == "ops")
        #expect(ChatOrder.step(from: "room:crew", by: 1, in: ids) == "forge")
        #expect(ChatOrder.step(from: "forge", by: -1, in: ids) == "room:crew")
    }

    @Test func foldedSectionsAreSkipped() {
        let ids = ChatOrder.shown(blocks, isFolded: { $0 == "back" }).map(\.id)
        #expect(ids == ["forge", "atlas", "room:crew"])
        #expect(ChatOrder.step(from: "atlas", by: 1, in: ids) == "room:crew")
    }

    @Test func pinnedChatsComeFirstEvenFromAFoldedSection() {
        var pinned = ops
        pinned.isPinned = true
        pinned.sectionID = "back"
        let sections = [ContactSection(id: "back", name: "Back office")]
        let blocks = SidebarBlock.blocks(for: [forge, pinned], in: sections)
        #expect(ChatOrder.shown(blocks, isFolded: { $0 == "back" }).map(\.id) == ["ops", "forge"])
    }

    @Test func withNoChatOpenNextIsTheFirstAndPreviousTheLast() {
        let ids = ["forge", "atlas", "ops"]
        #expect(ChatOrder.step(from: nil, by: 1, in: ids) == "forge")
        #expect(ChatOrder.step(from: nil, by: -1, in: ids) == "ops")
        // A chat in a folded section counts as none open.
        #expect(ChatOrder.step(from: "hidden", by: 1, in: ids) == "forge")
        #expect(ChatOrder.step(from: nil, by: 1, in: []) == nil)
    }

    @Test func aChatThatGoesIsFollowedByTheOneBelowElseAbove() {
        let ids = ["forge", "atlas", "ops"]
        #expect(ChatOrder.neighbour(of: "forge", in: ids) == "atlas")
        #expect(ChatOrder.neighbour(of: "atlas", in: ids) == "ops")
        // The last opens the one above; the only one leaves nothing open.
        #expect(ChatOrder.neighbour(of: "ops", in: ids) == "atlas")
        #expect(ChatOrder.neighbour(of: "ops", in: ["ops"]) == nil)
        // Not shown, as in a folded section: nothing to go by.
        #expect(ChatOrder.neighbour(of: "hidden", in: ids) == nil)
    }

    @Test func hidingTheOpenChatOpensTheNextEvenOnceTheListHasLetGo() throws {
        let ids = ["forge", "ledger", "room:crew"]
        let departure = try #require(ChatOrder.Departure("ledger", open: "ledger", in: ids))
        #expect(departure.settle("ledger") == "room:crew")
        // The list lets go of a row that's gone before the hiding finishes.
        #expect(departure.settle(nil) == "room:crew")
        // A chat picked while it went stays open.
        #expect(departure.settle("forge") == "forge")
        #expect(ChatOrder.Departure("ledger", open: "forge", in: ids) == nil)
    }

    @Test func commandAndANumberOpenTheFirstNineShownChats() {
        let ids = ChatOrder.shown(blocks, isFolded: { $0 == "back" }).map(\.id)
        #expect(ChatOrder.numbered(ids) == ["forge": 1, "atlas": 2, "room:crew": 3])
        let many = (1...12).map { "bot\($0)" }
        let numbers = ChatOrder.numbered(many)
        #expect(numbers.count == 9)
        #expect(numbers["bot9"] == 9)
        #expect(numbers["bot10"] == nil)
        #expect(ChatOrder.numbered([]).isEmpty)
    }
}
