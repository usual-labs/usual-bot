import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import HermesKit

@MainActor
struct ComputerAskTests {
    private let ask = "I opened the booking page. It wants you to sign in before it saves anything. Then tell me."

    private func state(_ tools: [String], reply: String, running: Bool = false) -> ThreadState {
        let steps = tools.map { HistoryMessage(role: "tool", name: $0, context: "x") }
        return ThreadState(
            history: [HistoryMessage(role: "user", text: "Book it")] + steps
                + [HistoryMessage(role: "assistant", text: reply)],
            running: running)
    }

    @Test func aReplyAfterUsingTheScreenThatAsksForASignInIsAnAsk() throws {
        let found = try #require(ComputerAsk(state(["computer_use"], reply: ask)))
        #expect(found.why == "It wants you to sign in before it saves anything.")
        #expect(ComputerAsk(state(["browser_click"], reply: ask)) != nil)
    }

    @Test func noAskWithoutTheScreenOrWithoutTheWordsOrWhileRunning() {
        #expect(ComputerAsk(state(["terminal"], reply: ask)) == nil)
        #expect(ComputerAsk(state(["computer_use"], reply: "Booked for Thursday at 19:00.")) == nil)
        #expect(ComputerAsk(state(["computer_use"], reply: ask, running: true)) == nil)
    }

    @Test func wordsInsideOtherWordsAndReportsAreNoAsk() {
        for reply in [
            "I finished designing the header.", "I'm assigning the tasks now.", "Pushed e2fa31c to the branch.",
            "Your login worked.", "The payment is due on Friday.", "I used your login to finish the checkout.",
            "You're signed in now, and the order is placed.",
        ] {
            #expect(ComputerAsk.sentence(in: reply) == nil, "\(reply)")
        }
        #expect(ComputerAsk.sentence(in: "Could you confirm the payment on my screen?") != nil)
        #expect(ComputerAsk.sentence(in: "Please log in, then I'll carry on.") != nil)
    }

    @Test func skippingHoldsWhenTheReplyIsReloadedWithAnotherDate() {
        let live = state(["computer_use"], reply: ask)
        let reloaded = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "Book it", timestamp: 1000),
                HistoryMessage(role: "tool", name: "computer_use", context: "x"),
                HistoryMessage(role: "assistant", text: ask, timestamp: 2000),
            ], running: false)
        #expect(ComputerAsk(live)?.id == ComputerAsk(reloaded)?.id)
    }

    @Test func anEarlierTurnsScreenDoesntCount() {
        let state = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "Look"),
                HistoryMessage(role: "tool", name: "computer_use", context: "x"),
                HistoryMessage(role: "assistant", text: "Done."),
                HistoryMessage(role: "user", text: "Now what?"),
                HistoryMessage(role: "assistant", text: ask),
            ], running: false)
        #expect(ComputerAsk(state) == nil)
    }

    @Test func theCardWaitsForTheComputerAndGoesWhenSkipped() {
        let thread = ChatThread.sample("tutor", state: state(["computer_use"], reply: ask))
        #expect(thread.computerAsk == nil)
        #expect(thread.activity == .idle)
        thread.computerReady = true
        #expect(thread.computerAsk != nil)
        #expect(thread.activity == .needsYou)
        thread.skipComputerAsk()
        #expect(thread.computerAsk == nil)
        #expect(thread.activity == .idle)
    }

    @Test func theHomeDemosErrandsAsksForItsComputer() throws {
        let model = AppModel.demo()
        model.showHomeDemo(now: .now)
        let errands = try #require(model.sidebarContacts.first { $0.id == "errands" })
        #expect(errands.activity == .needsYou)
        #expect(model.thread(for: errands).computerAsk?.why == DemoHome.errandsAsk)
        #expect(model.screen(for: errands).still != nil)
    }

    @Test func aStillIsReadFromItsDataURL() throws {
        let context = try #require(
            CGContext(
                data: nil, width: 2, height: 2, bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        let image = try #require(context.makeImage())
        let data = NSMutableData()
        let destination = try #require(
            CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, image, nil)
        #expect(CGImageDestinationFinalize(destination))
        let url = "data:image/png;base64," + (data as Data).base64EncodedString()
        #expect(BotScreen.image(fromDataURL: url)?.width == 2)
        #expect(BotScreen.image(fromDataURL: "data:image/png,notbase64") == nil)
    }
}
