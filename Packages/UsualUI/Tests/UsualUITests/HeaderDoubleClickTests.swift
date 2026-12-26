#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The chat's solid header bar, in a window shaped like the main one: a double-click on its
    /// empty part is the title bar's (`TitleBarDoubleClick`), and one on the name block is the
    /// name's. At 0.13.4 the solid bar took the whole strip, so a double-click there did nothing.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct HeaderDoubleClickTests {
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private let model = AppModel.demo()
        private let frames = Frames()

        /// No title bar of its own, the content up to the top, as `RootView`'s window has it.
        private func window(_ pane: some View) -> (NSWindow, NSHostingView<AnyView>) {
            let window = NSWindow(
                contentRect: NSRect(x: -10_000, y: -10_000, width: 900, height: 600),
                styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.titlebarAppearsTransparent = true
            window.titleVisibility = .hidden
            let host = NSHostingView(rootView: AnyView(pane))
            window.contentView = host
            window.orderFrontRegardless()
            return (window, host)
        }

        private func chat(_ named: String) throws -> some View {
            let contact = try #require(model.contacts.first { $0.name == named })
            let frames = frames
            if let room = model.room(for: contact) {
                let byID = Dictionary(uniqueKeysWithValues: model.contacts.map { ($0.id, $0) })
                return AnyView(
                    RoomPane(
                        contact: contact, members: ContactList.members(of: contact, in: byID), room: room,
                        agents: byID
                    )
                    .environment(\.drafts, model.drafts)
                    .environment(\.testFrames) { name, frame in frames.each[name] = frame })
            }
            return AnyView(
                ThreadPane(contact: contact, members: [], thread: model.thread(for: contact), toggleProfile: {})
                    .environment(\.screens, model)
                    .environment(\.drafts, model.drafts)
                    .environment(\.testFrames) { name, frame in frames.each[name] = frame })
        }

        /// A point `y` points down from the window's top, in the window's coordinates.
        private func point(x: CGFloat, fromTop y: CGFloat, in window: NSWindow) -> NSPoint {
            NSPoint(x: x, y: window.frame.height - y)
        }

        @Test(arguments: ["Atlas", "Launch crew"]) func theBarsEmptyPartIsTheTitleBars(chat name: String) async throws {
            let (window, host) = window(try chat(name))
            defer { window.close() }
            try await poll("the header", step: { host.layoutSubtreeIfNeeded() }) {
                frames.each["header"] != nil && frames.each["name"] != nil
            }
            let name = try #require(frames.each["name"])
            // The strip the window's title bar takes, under the window's top edge.
            let strip = (window.frame.height - window.contentLayoutRect.maxY) / 2
            #expect(strip > 0)
            for x: CGFloat in [name.maxX + 40, 450, 860] {
                let at = point(x: x, fromTop: strip, in: window)
                #expect(
                    TitleBarDoubleClick.isEmptyTitleBar(at, in: window),
                    "x \(x): \(window.contentView?.superview?.hitTest(at).map { "\(type(of: $0))" } ?? "nothing")")
                // And it still drags the window, as a title bar does.
                #expect(window.contentView?.superview?.hitTest(at)?.mouseDownCanMoveWindow == true, "x \(x)")
            }
            // The name block keeps its clicks: one opens the profile, two aren't the window's.
            let onName = point(x: name.midX, fromTop: strip, in: window)
            #expect(name.minY < strip && strip < name.maxY, "name \(name), strip at \(strip)")
            #expect(!TitleBarDoubleClick.isEmptyTitleBar(onName, in: window))
        }
    }
#endif
