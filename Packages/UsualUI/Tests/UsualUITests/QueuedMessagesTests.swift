import SwiftUI
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor struct QueuedMessagesTests {
    #if DEBUG
        @Test func sendNowSaysWhyItIsOff() throws {
            let model = AppModel.demo()
            // Ops's reply runs with two queued: text steers it, a file can't.
            let ops = model.thread(for: try #require(model.contacts.first { $0.id == "ops" }))
            let text = try #require(ops.queue.first { $0.files.isEmpty })
            let file = try #require(ops.queue.first { !$0.files.isEmpty })
            #expect(ops.canSendNow(text))
            #expect(QueuedMessages.sendNowOff(ops, text) == nil)
            #expect(!ops.canSendNow(file))
            #expect(
                QueuedMessages.sendNowOff(ops, file).map { String(localized: $0) }
                    == "Sends when the reply ends. A running reply can't take files.")
            // Scout's two wait for Resume, after a Stop.
            let scout = model.thread(for: try #require(model.contacts.first { $0.id == "scout" }))
            let held = try #require(scout.queue.first)
            #expect(!scout.canSendNow(held))
            #expect(
                QueuedMessages.sendNowOff(scout, held).map { String(localized: $0) }
                    == "Resume or your next message sends them, in order.")
        }
    #endif

    #if os(macOS)
        /// The reason is a tooltip on a disabled button, so the tooltip has to outlive `disabled`.
        @Test func aDisabledButtonKeepsItsTooltip() throws {
            let host = NSHostingView(rootView: Button("Send Now") {}.disabled(true).tip("Why it's off"))
            let window = NSWindow(
                contentRect: CGRect(x: 0, y: 0, width: 200, height: 100), styleMask: [.borderless],
                backing: .buffered, defer: true)
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            func anchors(in view: NSView) -> [TooltipAnchorView] {
                (view as? TooltipAnchorView).map { [$0] } ?? view.subviews.flatMap(anchors)
            }
            let anchor = try #require(anchors(in: host).first)
            #expect(anchor.content.text == "Why it's off")
            #expect(!anchor.trackingAreas.isEmpty)
        }
    #endif
}
