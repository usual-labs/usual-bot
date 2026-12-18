#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    @MainActor struct TitleBarDoubleClickTests {
        @Test(
            arguments: [
                (nil, TitleBarDoubleClick.Action.zoom), ("Maximize", .zoom), ("Fill", .zoom),
                ("Minimize", .minimize), ("None", .nothing), ("Something new", .zoom),
            ] as [(String?, TitleBarDoubleClick.Action)])
        func theSystemSettingPicksTheAction(setting: String?, action: TitleBarDoubleClick.Action) {
            #expect(TitleBarDoubleClick.Action(setting: setting) == action)
        }

        /// A window like the main one: no title bar, the content up to the top.
        private func window(transparent: Bool = true) -> (NSWindow, button: NSButton, strip: CGFloat) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400),
                styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.titlebarAppearsTransparent = transparent
            let content = NSView(frame: NSRect(x: 0, y: 0, width: 600, height: 400))
            window.contentView = content
            let space = TitleBarSpaceView(frame: content.bounds)
            content.addSubview(space)
            let strip = (window.contentLayoutRect.maxY + window.frame.height) / 2
            let button = NSButton(frame: NSRect(x: 400, y: strip - 10, width: 80, height: 20))
            content.addSubview(button)
            return (window, button, strip)
        }

        @Test func emptySpaceInTheStripCounts() {
            let (window, _, strip) = window()
            #expect(window.contentLayoutRect.maxY < window.frame.height)
            #expect(TitleBarDoubleClick.isEmptyTitleBar(NSPoint(x: 200, y: strip), in: window))
        }

        @Test func aButtonInTheStripKeepsItsClick() {
            let (window, button, strip) = window()
            #expect(!TitleBarDoubleClick.isEmptyTitleBar(NSPoint(x: button.frame.midX, y: strip), in: window))
        }

        @Test func belowTheStripIsLeftAlone() {
            let (window, _, _) = window()
            let below = window.contentLayoutRect.maxY - 5
            #expect(!TitleBarDoubleClick.isEmptyTitleBar(NSPoint(x: 200, y: below), in: window))
        }

        @Test func aWindowWithItsTitleBarShownIsLeftToAppKit() {
            let (window, _, strip) = window(transparent: false)
            #expect(!TitleBarDoubleClick.isEmptyTitleBar(NSPoint(x: 200, y: strip), in: window))
        }

        /// Its own area, above the messages: the messages under it are a view of their own.
        @Test func theConversationsOwnAreaCounts() {
            let (window, _, strip) = window()
            let scroll = TranscriptScrollView()
            scroll.frame = NSRect(x: 0, y: 0, width: 300, height: 400)
            window.contentView?.addSubview(scroll)
            // The chat's header covers the top, so the messages start below the strip.
            scroll.setInsets(top: 60, bottom: 0)
            #expect(TitleBarDoubleClick.isEmptyTitleBar(NSPoint(x: 100, y: strip), in: window))
            scroll.removeFromSuperview()
            scroll.close()
        }
    }
#endif
