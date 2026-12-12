import Foundation
import Testing

@testable import HermesKit

/// Hermes 0.23.6's `plugin.card` and `message.reaction`: shown as they arrive, and from history.
struct PluginCardTests {
    private static let line = "[pr-watch posted a card 3f9a2c41d07be85e]"
    private static let card = PluginCard(plugin: "pr-watch", text: "Checks passed.")

    private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    @Test func aStoredCardShowsItsWordsNotTheModelsLine() throws {
        // The shape `session.resume` sends.
        let wire: JSONValue = [
            [
                "role": "user", "text": .string(Self.line), "display_kind": "plugin_card", "row_id": 12,
                "display_metadata": [
                    "display_text": "Checks passed.",
                    "plugin_card": [
                        "plugin_id": "pr-watch", "card_id": "pr-214",
                        "directive": ["name": "pr-status", "attrs": ["pr": "214"]],
                    ],
                ],
            ]
        ]
        let state = ThreadState(history: try wire.decode([HistoryMessage].self), running: false)
        #expect(state.items.map(\.content) == [.pluginCard(Self.card)])
    }

    @Test func aCardWithoutWordsSaysACardCame() {
        let row = HistoryMessage(role: "user", text: Self.line, displayKind: "plugin_card")
        #expect(ThreadState(history: [row], running: false).items.map(\.content) == [.notice("pr-watch posted a card")])
    }

    @Test func aLiveCardIsAddedAndItsDirectiveIgnored() {
        var state = ThreadState(history: [HistoryMessage(role: "assistant", text: "Done.")], running: false)
        state.apply(
            event(
                "plugin.card",
                [
                    "plugin_id": "platforms/pr-watch", "card_id": "pr-214", "text": "Checks passed.",
                    "directive": ["name": "pr-status", "attrs": ["pr": "214"]], "unknown": true,
                ]))
        #expect(
            state.items.last?.content == .pluginCard(PluginCard(plugin: "platforms/pr-watch", text: "Checks passed.")))
        #expect(PluginCard(plugin: "platforms/pr-watch", text: "").pluginName == "pr-watch")
        #expect(!state.isRunning)

        // Nothing to show: nothing added.
        state.apply(event("plugin.card", ["plugin_id": "pr-watch", "card_id": "x", "text": "  "]))
        #expect(state.items.count == 2)
    }

    @Test func theSidebarNamesThePlugin() {
        #expect(GatewayTurn.preview(of: Self.line) == "pr-watch posted a card")
        // The roster's preview is cut at 80 characters.
        #expect(GatewayTurn.preview(of: "[pr-watch posted a card 3f9a") == "pr-watch posted a card")
        #expect(GatewayTurn.preview(of: "[two words posted a card x]") == nil)
    }

    @Test func aCardClosesAnotherBotsExchange() {
        let items = ThreadState(
            history: [
                HistoryMessage(
                    role: "user", text: "Message from 🤖 Atlas (@atlas): Start the trial.",
                    displayKind: "internal_notification"),
                HistoryMessage(role: "assistant", text: "Started."),
                HistoryMessage(
                    role: "user", text: Self.line, displayKind: "plugin_card", displayText: "Checks passed."),
            ], running: false
        ).items
        #expect(BotExchange.all(in: items).map(\.items) == [0..<2])
    }

    @Test func theBotsReactionLandsOnItsRow() throws {
        let wire: JSONValue = [
            ["role": "user", "text": "Ship it", "row_id": 41], ["role": "assistant", "text": "Shipped.", "row_id": 42],
        ]
        var state = ThreadState(history: try wire.decode([HistoryMessage].self), running: false)
        state.apply(
            event(
                "message.reaction",
                [
                    "row_id": 41, "role": "user",
                    "reactions": [["emoji": "👍", "author": "agent", "at": 1, "seen": true]],
                ]
            ))
        #expect(state.items[0].reactions == [Reaction(emoji: "👍", byAgent: true)])

        // Taken back: the event carries the row's whole list.
        state.apply(event("message.reaction", ["row_id": 41, "role": "user", "reactions": []]))
        #expect(state.items[0].reactions.isEmpty)
    }

    @Test func aMessageSentHereTakesTheReactionsRow() throws {
        var state = ThreadState(history: [HistoryMessage(role: "assistant", text: "Hi", rowId: 7)], running: false)
        state.sendLocally("Ship it")
        state.apply(
            event("message.reaction", ["row_id": 8, "role": "user", "reactions": [["emoji": "👀", "author": "agent"]]]))
        let sent = try #require(state.items.last)
        #expect(sent.rowID == 8)
        #expect(sent.reactions == [Reaction(emoji: "👀", byAgent: true)])

        // A row nothing here matches waits for the chat's next load.
        state.apply(
            event("message.reaction", ["row_id": 3, "role": "user", "reactions": [["emoji": "❤️", "author": "agent"]]]))
        #expect(state.items.last?.reactions == [Reaction(emoji: "👀", byAgent: true)])
    }

    @Test func twoMessagesWithoutRowsLeaveTheReactionForTheNextLoad() {
        // `messages_back: 1` aims at A; B mustn't take A's row, or Edit on B would cut from A.
        var state = ThreadState(history: [HistoryMessage(role: "assistant", text: "Hi", rowId: 7)], running: false)
        state.sendLocally("A")
        state.sendLocally("B")
        state.apply(
            event("message.reaction", ["row_id": 8, "role": "user", "reactions": [["emoji": "😂", "author": "agent"]]]))
        #expect(state.items.allSatisfy { $0.reactions.isEmpty })
        #expect(state.items.suffix(2).allSatisfy { $0.rowID == nil })
    }

    @Test func aCardAfterYourMessageIsTheGatewaysNewestUserRow() {
        var state = ThreadState(history: [HistoryMessage(role: "assistant", text: "Hi", rowId: 7)], running: false)
        state.sendLocally("A")
        #expect(state.newestIndex(of: "user") == 1)
        state.apply(event("plugin.card", ["plugin_id": "pr-watch", "card_id": "c", "text": "Checks passed."]))
        // Reacting to A by `newest_role` would land on the card's row, so A can't.
        #expect(state.newestIndex(of: "user") == nil)
        #expect(state.newestIndex(of: "assistant") == 0)
        // The Bot's default reaction is on the card's row too: A stays as it was.
        state.apply(
            event("message.reaction", ["row_id": 9, "role": "user", "reactions": [["emoji": "👍", "author": "agent"]]]))
        #expect(state.items[1].rowID == nil)
        #expect(state.items[1].reactions.isEmpty)
    }
}

@MainActor
struct PluginCardQuietTests {
    @Test func neitherACardNorAReactionCountsAsNews() {
        let thread = ChatThread.sample(
            "atlas",
            state: ThreadState(history: [HistoryMessage(role: "user", text: "Ship it", rowId: 1)], running: false))
        var announced = 0
        thread.alert = { _ in announced += 1 }
        thread.apply(
            GatewayEvent(
                type: "message.reaction", sessionID: "sample", seq: nil,
                payload: ["row_id": 1, "role": "user", "reactions": [["emoji": "👍", "author": "agent"]]]))
        thread.apply(
            GatewayEvent(
                type: "plugin.card", sessionID: "sample", seq: nil,
                payload: ["plugin_id": "pr-watch", "card_id": "c", "text": "Checks passed."]))
        #expect(thread.unreadCount == 0)
        #expect(announced == 0)
        #expect(thread.state.items[0].reactions == [Reaction(emoji: "👍", byAgent: true)])
    }
}
