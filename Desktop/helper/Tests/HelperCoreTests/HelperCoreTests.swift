import Foundation
import Testing

@testable import HelperCore

@Suite struct HeldKeyTests {
    @Test func hearsOneKeyAndNotItsTwin() {
        var key = HeldKey(.rightOption)
        // Left ⌥ sets the shared ⌥ bit and its own, under its own code.
        #expect(key.modifier(keyCode: 58, flags: 0x80020) == nil)
        #expect(key.modifier(keyCode: 61, flags: 0x80040) == .down)
        #expect(key.modifier(keyCode: 61, flags: 0x80040) == nil)
        #expect(key.modifier(keyCode: 61, flags: 0) == .up)
    }

    @Test func letsGoWhileTheOtherSideIsStillDown() {
        var key = HeldKey(.rightOption)
        _ = key.modifier(keyCode: 61, flags: 0x80060)
        #expect(key.modifier(keyCode: 61, flags: 0x80020) == .up)
    }

    @Test func fnHasABitOfItsOwn() {
        var key = HeldKey(.fn)
        #expect(key.modifier(keyCode: 63, flags: 0x800000) == .down)
        #expect(key.modifier(keyCode: 63, flags: 0) == .up)
    }

    @Test func anotherKeyCountsOnlyWhileItsDown() {
        var key = HeldKey(.rightCommand)
        #expect(key.pressed() == nil)
        _ = key.modifier(keyCode: 54, flags: 0x100010)
        #expect(key.pressed() == .other)
    }

    @Test func stoppingLetsGo() {
        var key = HeldKey(.rightControl)
        #expect(key.stop() == nil)
        _ = key.modifier(keyCode: 62, flags: 0x42000)
        #expect(key.stop() == .up)
        #expect(!key.isDown)
    }
}

@Suite struct LineTests {
    @Test func readsARequestAndLeavesOthersAlone() {
        #expect(Request.parse(#"{"id":3,"do":"watchKey","key":"fn"}"#)?.key == "fn")
        #expect(Request.parse(#"{"id":4,"do":"memory","pids":[1,20]}"#)?.pids == [1, 20])
        #expect(Request.parse("not JSON") == nil)
        #expect(Request.parse(#"{"id":3}"#) == nil)
    }

    @Test func cutsLinesWhereverTheReadEnded() {
        var buffer = LineBuffer()
        #expect(buffer.add(Data("{\"a\"".utf8)).isEmpty)
        #expect(buffer.add(Data(":1}\n\n{\"b\":2}\n{".utf8)) == ["{\"a\":1}", "{\"b\":2}"])
    }

    @Test func anAnswerIsOneLineWithWhatItHas() throws {
        var reply = Reply(id: 4, ok: true)
        reply.text = "first\nsecond"
        #expect(!reply.line.contains("\n"))
        #expect(!reply.line.contains("why"))
        #expect(try JSONDecoder().decode(Reply.self, from: Data(reply.line.utf8)) == reply)
    }
}

@Suite struct FrontWindowTests {
    private func listed(_ pid: Int32, _ window: UInt32, layer: Int = 0, width: Double = 800) -> FrontWindow.Listed {
        .init(pid: pid, window: window, app: "App \(pid)", layer: layer, width: width, height: 600)
    }

    @Test func skipsTheAppItselfAndWhatIsntAWindow() {
        let list = [listed(1, 10, layer: 25), listed(7, 11), listed(2, 12, width: 1), listed(3, 13), listed(4, 14)]
        #expect(FrontWindow.first(in: list, excluding: 7) == FrontWindow(pid: 3, window: 13, app: "App 3"))
        #expect(FrontWindow.first(in: [listed(7, 11)], excluding: 7) == nil)
    }
}
