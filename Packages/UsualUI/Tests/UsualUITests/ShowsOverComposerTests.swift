import HermesKit
import Testing

@testable import UsualUI

struct ShowsOverComposerTests {
    typealias Bars = ShowsOverComposer.Value

    @Test func barsComingAndGoingInAChatMoveTheBoxSmoothly() {
        #expect(
            ShowsOverComposer.animates(from: Bars(shows: false, chat: "forge"), to: Bars(shows: true, chat: "forge")))
        #expect(
            ShowsOverComposer.animates(from: Bars(shows: true, chat: "forge"), to: Bars(shows: false, chat: "forge")))
    }

    @Test func anotherChatsBoxComesAsItIs() {
        #expect(
            !ShowsOverComposer.animates(from: Bars(shows: true, chat: "forge"), to: Bars(shows: false, chat: "finch")))
        #expect(
            !ShowsOverComposer.animates(from: Bars(shows: false, chat: "forge"), to: Bars(shows: true, chat: "finch")))
    }

    @Test func theFirstBoxComesAsItIs() {
        #expect(!ShowsOverComposer.animates(from: nil, to: Bars(shows: true, chat: "forge")))
    }

    @Test func anyBarCountsAndTheBoxsChatIsKept() {
        var value = Bars()
        ShowsOverComposer.reduce(value: &value) { Bars(shows: true) }
        ShowsOverComposer.reduce(value: &value) { Bars(shows: false, chat: "forge") }
        #expect(value == Bars(shows: true, chat: "forge"))
    }
}
