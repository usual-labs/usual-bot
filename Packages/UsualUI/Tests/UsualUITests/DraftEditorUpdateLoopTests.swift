#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// An open portal must leave the panel alone when nothing it shows has changed.
    /// On main, each `want` assigned the root view and called `setFrame`. Six minutes, as the other
    /// hosted-window suites: a whole run's first burst waits about a minute for the main actor.
    @MainActor @Suite(.timeLimit(.minutes(6))) struct DraftEditorUpdateLoopTests {
        @Test func anUnchangedPortalUpdateDoesNotSetTheFrameOrTheRootView() async throws {
            let window = FocusWindow.make(width: 700, height: 520)
            let host = DraftEditorPortal<Text>.Host()
            window.contentView = host
            window.setFrameOrigin(NSPoint(x: 40, y: 40))
            window.makeKeyAndOrderFront(nil)
            defer {
                host.want(false, stamp: DraftEditorStamp(text: ""), content: AnyView(EmptyView()))
                for child in window.childWindows ?? [] {
                    window.removeChildWindow(child)
                    child.orderOut(nil)
                }
            }
            let stamp = DraftEditorStamp(text: "Line one")
            let content = AnyView(Text("Line one"))
            DraftEditorPortalShow.roots = 0
            DraftEditorPortalShow.frames = 0
            host.want(true, stamp: stamp, content: content)
            try await poll("the panel") { !(window.childWindows ?? []).isEmpty }
            // sleep-ok: counts updates that must not come; no event says none is still on its way.
            try await Task.sleep(for: .milliseconds(50))
            let roots = DraftEditorPortalShow.roots
            let frames = DraftEditorPortalShow.frames
            #expect(roots == 1, "root view assignments after open: \(roots)")
            for _ in 0..<8 {
                host.want(true, stamp: stamp, content: AnyView(Text("Line one")))
            }
            // sleep-ok: as above, time for a replaced root or frame to show up if one were coming.
            try await Task.sleep(for: .milliseconds(50))
            #expect(DraftEditorPortalShow.roots == roots, "root view replaced with the same content")
            #expect(DraftEditorPortalShow.frames == frames, "frame set again with the window unchanged")
            window.setFrame(NSRect(x: 80, y: 60, width: 640, height: 480), display: true)
            try await poll("the panel on the window") {
                (window.childWindows ?? []).first?.frame == window.frame
            }
        }
    }
#endif
