#if os(macOS)
    import AppKit
    import SwiftUI

    /// Draws `content` over the window, so the editor panel can sit over the chat and the header
    /// rather than inside the message box.
    struct DraftEditorPortal<Content: View>: NSViewRepresentable {
        var shown: Bool
        @ViewBuilder var content: () -> Content

        func makeNSView(context: Context) -> Host {
            Host()
        }

        func updateNSView(_ host: Host, context: Context) {
            host.want(shown, content: content())
        }

        final class Host: NSView {
            private var panel: NSPanel?
            private var shown = false
            private var pending: AnyView?

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if let pending { show(shown, content: pending) }
            }

            func want(_ shown: Bool, content: some View) {
                self.shown = shown
                pending = AnyView(content)
                show(shown, content: content)
            }

            func show(_ shown: Bool, content: some View) {
                guard shown, let window else {
                    if !shown { hide() }
                    return
                }
                let hosted = AnyView(content)
                if let panel, let host = panel.contentView as? NSHostingView<AnyView> {
                    host.rootView = hosted
                    panel.setFrame(window.frame, display: true)
                    return
                }
                let panel = NSPanel(
                    contentRect: window.frame, styleMask: [.borderless],
                    backing: .buffered, defer: false)
                panel.isOpaque = false
                panel.backgroundColor = .clear
                panel.hasShadow = false
                panel.isFloatingPanel = true
                panel.level = .floating
                panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
                let host = NSHostingView(rootView: hosted)
                host.frame = NSRect(origin: .zero, size: window.frame.size)
                panel.contentView = host
                panel.setFrame(window.frame, display: true)
                window.addChildWindow(panel, ordered: .above)
                panel.makeKeyAndOrderFront(nil)
                self.panel = panel
            }

            func hide() {
                if let panel {
                    panel.parent?.removeChildWindow(panel)
                    panel.orderOut(nil)
                }
                panel = nil
            }
        }
    }
#endif
