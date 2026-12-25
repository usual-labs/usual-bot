#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Mac Find and ⌘K keep the system's field, coloured so the placeholder reads at 4.5:1.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6)), .focusTurn)
    struct MacPlaceholderInkTests {
        private struct Pane: View {
            let finder: ChatFinder
            @State private var message = "a draft"

            var body: some View {
                VStack {
                    Color.clear.frame(height: 300)
                    TextField("Message", text: $message)
                }
                .chatFinding(
                    finder, chat: "forge", isRoom: false, items: { [TranscriptItem(id: 0, content: .user("hello"))] },
                    hasAll: { true })
            }
        }

        private let findWindow = FocusWindow.make(width: 500, height: 400)
        private let searchWindow = FocusWindow.make(width: 700, height: 500)
        private let finder = ChatFinder()

        /// Runs the window until `done`, however long a busy runner takes. The suite's time limit
        /// ends a hang.
        private func settle(_ window: NSWindow, until done: () -> Bool) {
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.02))
            } while !done() && !Task.isCancelled
        }

        private func field(_ placeholder: String, in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.placeholderString == placeholder { return field }
            return view.subviews.lazy.compactMap { field(placeholder, in: $0) }.first
        }

        private func srgb(_ color: NSColor?, in appearance: NSAppearance) -> NSColor? {
            var converted: NSColor?
            appearance.performAsCurrentDrawingAppearance {
                converted = color?.usingColorSpace(.sRGB)
            }
            return converted
        }

        private func token(in appearance: NSAppearance) -> NSColor {
            srgb(NSColor(Theme.macPlaceholderInk), in: appearance)!
        }

        private func placeholderColour(of field: NSTextField, in appearance: NSAppearance) -> NSColor? {
            guard let attributed = field.placeholderAttributedString, attributed.length > 0 else { return nil }
            return srgb(attributed.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, in: appearance)
        }

        private func same(_ a: NSColor?, _ b: NSColor) -> Bool {
            guard let a else { return false }
            return abs(a.redComponent - b.redComponent) < 0.01
                && abs(a.greenComponent - b.greenComponent) < 0.01
                && abs(a.blueComponent - b.blueComponent) < 0.01
        }

        private func showFind(appearance: NSAppearance.Name) throws -> NSTextField {
            findWindow.appearance = NSAppearance(named: appearance)
            if findWindow.contentView.flatMap({ field("Find in this chat", in: $0) }) == nil {
                findWindow.contentView = NSHostingView(rootView: Pane(finder: finder))
                settle(findWindow) { finder.chat == "forge" }
                settle(findWindow) { true }
                finder.open()
            }
            settle(findWindow) {
                findWindow.contentView.flatMap { field("Find in this chat", in: $0) } != nil
            }
            return try #require(findWindow.contentView.flatMap { field("Find in this chat", in: $0) })
        }

        private func showSearch(appearance: NSAppearance.Name) throws -> NSTextField {
            searchWindow.appearance = NSAppearance(named: appearance)
            if searchWindow.contentView.flatMap({ field("Search chats, messages and actions", in: $0) }) == nil {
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
                    close: {})
                searchWindow.contentView = NSHostingView(rootView: palette)
            }
            settle(searchWindow) {
                searchWindow.contentView.flatMap { field("Search chats, messages and actions", in: $0) } != nil
            }
            return try #require(
                searchWindow.contentView.flatMap { field("Search chats, messages and actions", in: $0) })
        }

        private func expectPlaceholder(_ field: NSTextField, words: String, appearance: NSAppearance) {
            #expect(field.placeholderString == words)
            #expect(field.placeholderAttributedString?.string == words)
            let colour = placeholderColour(of: field, in: appearance)
            #expect(
                same(colour, token(in: appearance)),
                "placeholder \(String(describing: colour)) is not macPlaceholderInk \(token(in: appearance))")
        }

        @Test func findPlaceholderIsMacPlaceholderInkInLightAndDark() throws {
            for name: NSAppearance.Name in [.aqua, .darkAqua] {
                let appearance = NSAppearance(named: name)!
                let field = try showFind(appearance: name)
                expectPlaceholder(field, words: "Find in this chat", appearance: appearance)
            }
        }

        @Test func searchPlaceholderIsMacPlaceholderInkInLightAndDark() throws {
            for name: NSAppearance.Name in [.aqua, .darkAqua] {
                let appearance = NSAppearance(named: name)!
                let field = try showSearch(appearance: name)
                expectPlaceholder(field, words: "Search chats, messages and actions", appearance: appearance)
            }
        }
    }

    /// `Theme.macPlaceholderInk` against the fills measured on Mac demo stills, 25 December.
    struct MacPlaceholderContrastTests {
        /// Find light `#FDFDFD`, Find dark `#202020`, ⌘K light `#E7E7E7`, ⌘K dark `#1D1D1D`.
        private let fills: [(String, RGB)] = [
            ("Find light", RGB(0xFDFDFD)),
            ("Find dark", RGB(0x202020)),
            ("Search light", RGB(0xE7E7E7)),
            ("Search dark", RGB(0x1D1D1D)),
        ]

        private func contrast(_ a: RGB, _ b: RGB) -> Double {
            func linear(_ channel: Double) -> Double {
                channel <= 0.03928 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
            }
            func luminance(_ rgb: RGB) -> Double {
                0.2126 * linear(rgb.red) + 0.7152 * linear(rgb.green) + 0.0722 * linear(rgb.blue)
            }
            let first = luminance(a)
            let second = luminance(b)
            return (max(first, second) + 0.05) / (min(first, second) + 0.05)
        }

        @Test func macPlaceholderInkReadsOnTheFindAndSearchFills() {
            let light = RGB(0x4E4E4E)
            let dark = RGB(0x9E9E9E)
            for (name, fill) in fills {
                let ink = name.contains("dark") ? dark : light
                let ratio = contrast(ink, fill)
                #expect(ratio >= 4.5, "\(name): \(ratio)")
            }
        }
    }
#endif
