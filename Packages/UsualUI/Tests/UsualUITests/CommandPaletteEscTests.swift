#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Esc in Search closes it, as Find's field does.
    @MainActor @Suite(.timeLimit(.minutes(6)))
    struct CommandPaletteEscTests {
        @Observable final class Flag {
            var closed = false
        }

        private let window = FocusWindow.make(width: 700, height: 500)
        private let flag = Flag()

        @Test func escapeClosesSearch() throws {
            let palette = CommandPalette(
                contacts: [Contact(id: "forge", name: "Forge")],
                members: { _ in [] },
                canCreateRoom: false,
                unreadOnly: .constant(false),
                markAllRead: nil,
                search: MessageSearching(),
                open: { _ in },
                openMessage: { _ in },
                newRoom: {},
                newBot: nil,
                settings: {},
                close: { flag.closed = true })
            _ = try KeyWindow.focusField(in: window, showing: palette)
            try pressEscape()
            #expect(flag.closed)
        }

        private func pressEscape() throws {
            let event = try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, characters: "\u{1B}",
                    charactersIgnoringModifiers: "\u{1B}", isARepeat: false, keyCode: 53))
            window.sendEvent(event)
            window.contentView?.layoutSubtreeIfNeeded()
        }
    }
#endif
