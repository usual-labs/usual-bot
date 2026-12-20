#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The ⌥Space panel and push-to-talk's pill hold their SwiftUI this way. The window is never
    /// ordered in.
    @MainActor struct HostedContentTests {
        @Test func theHostingViewIsNeverTheContentView() throws {
            let panel = NSPanel(
                contentRect: NSRect(x: -20000, y: -20000, width: 10, height: 10),
                styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: true)
            let host = NSHostingController(rootView: Text("Hello"))
            host.sizingOptions = []
            panel.holdHostingView(host.view, size: NSSize(width: 480, height: 120))
            let content = try #require(panel.contentView)
            #expect(!(content is NSHostingView<Text>))
            #expect(String(describing: type(of: content)) == "NSView")
            #expect(host.view.superview === content)
            #expect(content.frame.size == NSSize(width: 480, height: 120))
            #expect(host.view.frame == content.bounds)

            panel.resizeHostedContent(to: NSSize(width: 720, height: 680))
            #expect(content.frame.size == NSSize(width: 720, height: 680))
            #expect(host.view.frame == content.bounds)
            // Autoresizing alone keeps it there too.
            panel.setContentSize(NSSize(width: 600, height: 500))
            #expect(host.view.frame == content.bounds)
        }
    }
#endif
