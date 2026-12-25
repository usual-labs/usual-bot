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
            // A hosting view starts a new environment, so the chat's own is handed on.
            host.want(shown, content: AnyView(content().environment(\.self, context.environment)))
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

            func want(_ shown: Bool, content: AnyView) {
                self.shown = shown
                pending = content
                show(shown, content: content)
            }

            func show(_ shown: Bool, content: AnyView) {
                guard shown, let window else {
                    if !shown { hide() }
                    return
                }
                let hosted = content
                if let panel, let box = panel.contentView as? Cover {
                    box.host.rootView = hosted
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
                let box = Cover(frame: NSRect(origin: .zero, size: window.frame.size))
                box.host.rootView = hosted
                panel.contentView = box
                panel.setFrame(window.frame, display: true)
                window.addChildWindow(panel, ordered: .above)
                panel.alphaValue = 0
                panel.makeKeyAndOrderFront(nil)
                NSAnimationContext.runAnimationGroup { context in
                    context.duration = 0.18
                    panel.animator().alphaValue = 1
                }
                self.panel = panel
            }

            func hide() {
                guard let panel else { return }
                let parent = panel.parent
                parent?.removeChildWindow(panel)
                parent?.makeKey()
                panel.orderOut(nil)
                self.panel = nil
            }
        }

        /// The dim behind the card. SwiftUI's colour did not paint in this clear panel, so the
        /// same scrim is an AppKit view: `CommandPalette`'s overlay, `Color.black.opacity(0.4)`.
        final class Cover: NSView {
            let host = NSHostingView(rootView: AnyView(EmptyView()))
            private let scrim = NSView()

            override init(frame frameRect: NSRect) {
                super.init(frame: frameRect)
                scrim.wantsLayer = true
                scrim.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.4).cgColor
                scrim.autoresizingMask = [.width, .height]
                scrim.frame = bounds
                host.autoresizingMask = [.width, .height]
                host.frame = bounds
                addSubview(scrim)
                addSubview(host)
            }

            required init?(coder: NSCoder) { nil }
        }
    }
#endif
