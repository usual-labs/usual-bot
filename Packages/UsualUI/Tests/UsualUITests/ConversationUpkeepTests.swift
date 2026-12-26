import Foundation
import Testing

/// One `help` or `onHover` among a conversation's messages makes every frame of a scroll on the
/// Mac check every message for what's under the pointer (see `TranscriptScroller` and the known
/// issues): scrolling the demo's chats took 81% of a core with them and 21% without. Messages
/// use `tip` and `onPointer` instead. Nothing fails to build or looks wrong with the SwiftUI
/// ones, so this counts them.
struct ConversationUpkeepTests {
    /// The same for `onHover`: the sidebar's rows, other scroll views' knobs, the slash menu, the
    /// buttons at the top of a Bot's profile.
    private static let hoverOutsideMessages = [
        "Bubbles.swift": 1, "ChatActions.swift": 1, "ScrollKnob.swift": 1, "SlashMenu.swift": 1,
    ]

    /// The system's tooltip, only where `tip` can't attach: the window toolbar's Search, New (a menu,
    /// or New Room alone) and sidebar toggle, which SwiftUI makes native toolbar items.
    private static let systemTips = ["RootView.swift": 4]

    /// `tip` draws the app's own tooltip on the Mac; a `help` would add the system's beside it.
    @Test func everyTooltipIsATip() throws {
        #expect(
            try Self.uses(of: ".systemTip(", in: nil) == Self.systemTips,
            "systemTip is for the window toolbar only; use tip(_:shortcut:).")
        #expect(try Self.uses(of: ".help(", in: nil) == [:], "Use tip(_:shortcut:), the app's own tooltip.")
    }

    @Test func messagesUseOnPointerNotOnHover() throws {
        #expect(
            try Self.uses(of: ".onHover", in: ["Thread", "Room"]) == Self.hoverOutsideMessages,
            "Inside a message, use onPointer(_:). For an onHover outside the messages, count it in hoverOutsideMessages."
        )
    }

    /// While a text field has the keyboard, SwiftUI tells every reader of a focused value again on
    /// each frame of a scroll, changed or not, and a view that reads one builds its body each time:
    /// read in the message box, that was most of a scroll's frames. So only the menu commands and a
    /// view that draws nothing (`ShellFocusWatch`) read them.
    @Test func focusedValuesAreReadOnlyWhereABodyCostsNothing() throws {
        #expect(
            Set(try Self.uses(of: "@FocusedValue(", in: nil).keys) == ["AppCommands.swift", "TerminalDrawer.swift"],
            "Read a focused value in a view that draws nothing, as ShellFocusWatch does, and pass on what changed.")
    }

    /// How often each file in `folders` uses `modifier`; every file in the package with `nil`.
    private static func uses(of modifier: String, in folders: [String]?) throws -> [String: Int] {
        let sources = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appending(path: "Sources/UsualUI")
        var uses: [String: Int] = [:]
        let files: [URL]
        if let folders {
            files = try folders.flatMap {
                try FileManager.default.contentsOfDirectory(
                    at: sources.appending(path: $0), includingPropertiesForKeys: nil)
            }
        } else {
            files =
                FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil)?
                .compactMap { $0 as? URL } ?? []
        }
        for file in files where file.pathExtension == "swift" {
            let count = try String(contentsOf: file, encoding: .utf8).components(separatedBy: modifier).count - 1
            if count > 0 { uses[file.lastPathComponent] = count }
        }
        return uses
    }
}
