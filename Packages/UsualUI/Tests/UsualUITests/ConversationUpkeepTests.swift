import Foundation
import Testing

/// One `help` or `onHover` among a conversation's messages makes every frame of a scroll on the
/// Mac check every message for what's under the pointer (see `TranscriptScroller` and the known
/// issues): scrolling the demo's chats took 81% of a core with them and 21% without. Messages
/// use `tip` and `onPointer` instead. Nothing fails to build or looks wrong with the SwiftUI
/// ones, so this counts them.
struct ConversationUpkeepTests {
    /// `help`s in `Thread` and `Room` that sit outside the messages: the header, the message box and what's
    /// pinned around it, the way back to the newest message, the picture viewer.
    private static let helpOutsideMessages = [
        "Attachments.swift": 1, "ContextGauge.swift": 4, "ConversationScroll.swift": 1, "Dictation.swift": 1,
        "DictationControls.swift": 2, "GoalBar.swift": 1, "Media.swift": 1, "MessageBox.swift": 1,
        "ModelPicker.swift": 2, "ProcessesBar.swift": 1, "QueuedMessages.swift": 1, "SideCards.swift": 2,
        "ThreadPane.swift": 4, "RoomPane.swift": 1,
    ]
    /// The same for `onHover`: the sidebar's rows, other scroll views' knobs, the slash menu.
    private static let hoverOutsideMessages = ["Bubbles.swift": 1, "ScrollKnob.swift": 1, "SlashMenu.swift": 1]

    @Test func messagesUseTipNotHelp() throws {
        #expect(
            try Self.uses(of: ".help(") == Self.helpOutsideMessages,
            "Inside a message, use tip(_:). For a help outside the messages, count it in helpOutsideMessages.")
    }

    @Test func messagesUseOnPointerNotOnHover() throws {
        #expect(
            try Self.uses(of: ".onHover") == Self.hoverOutsideMessages,
            "Inside a message, use onPointer(_:). For an onHover outside the messages, count it in hoverOutsideMessages."
        )
    }

    /// How often each file a chat or a room is drawn from uses `modifier`.
    private static func uses(of modifier: String) throws -> [String: Int] {
        let sources = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appending(path: "Sources/UsualUI")
        var uses: [String: Int] = [:]
        for folder in ["Thread", "Room"] {
            let files = try FileManager.default.contentsOfDirectory(
                at: sources.appending(path: folder), includingPropertiesForKeys: nil)
            for file in files where file.pathExtension == "swift" {
                let count = try String(contentsOf: file, encoding: .utf8).components(separatedBy: modifier).count - 1
                if count > 0 { uses[file.lastPathComponent] = count }
            }
        }
        return uses
    }
}
