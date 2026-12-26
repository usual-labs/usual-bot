#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// What the open editor is showing. A new `AnyView` every pass is not a change.
    struct DraftEditorStamp: Equatable {
        var text: String
        var selection: TextSelection?
        var talking: Bool
        var inCall: Bool
        var dictationBar: Bool
        var isRunning: Bool
        var canSubmit: Bool
        var canQueue: Bool
        var hasAttachments: Bool
        var attachments: [Attachment.ID]

        init(_ editor: DraftEditor) {
            text = editor.text
            selection = editor.selection
            talking = editor.talking
            inCall = editor.inCall
            dictationBar = editor.dictationBar
            isRunning = editor.isRunning
            canSubmit = editor.canSubmit
            canQueue = editor.queue != nil
            hasAttachments = editor.hasAttachments
            attachments = editor.attaching?.attachments.map(\.id) ?? []
        }

        init(text: String) {
            self.text = text
            selection = nil
            talking = false
            inCall = false
            dictationBar = false
            isRunning = false
            canSubmit = true
            canQueue = false
            hasAttachments = false
            attachments = []
        }
    }

    /// Draws `content` over the window, so the editor panel can sit over the chat and the header
    /// rather than inside the message box.
    struct DraftEditorPortal<Content: View>: NSViewRepresentable {
        var shown: Bool
        var stamp: DraftEditorStamp
        @ViewBuilder var content: () -> Content

        func makeNSView(context: Context) -> Host {
            Host()
        }

        func updateNSView(_ host: Host, context: Context) {
            // A hosting view starts a new environment, so the chat's own is handed on.
            host.want(shown, stamp: stamp, content: AnyView(content().environment(\.self, context.environment)))
        }

        final class Host: NSView {
            private var panel: NSPanel?
            private var shown = false
            private var stamp: DraftEditorStamp?
            private var pending: AnyView?
            private var observers: [NSObjectProtocol] = []
            private weak var watched: NSWindow?
            private var followScheduled = false

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if window == nil {
                    stopWatching()
                } else if let pending, let stamp {
                    show(shown, stamp: stamp, content: pending)
                }
            }

            func want(_ shown: Bool, stamp: DraftEditorStamp, content: AnyView) {
                self.shown = shown
                self.stamp = stamp
                pending = content
                show(shown, stamp: stamp, content: content)
            }

            func show(_ shown: Bool, stamp: DraftEditorStamp, content: AnyView) {
                #if DEBUG
                    DraftEditorPortalShow.count += 1
                #endif
                guard shown, let window else {
                    if !shown { hide() }
                    return
                }
                watch(window)
                if let panel, let box = panel.contentView as? Cover {
                    // Replacing the root view rehosts the editor. Do that only when what it
                    // shows has changed. The frame follows the window from its own notifications,
                    // never from this update: `setFrame` lays the parent window out again.
                    if box.stamp != stamp {
                        box.host.rootView = content
                        box.stamp = stamp
                        #if DEBUG
                            DraftEditorPortalShow.roots += 1
                        #endif
                    }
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
                box.host.rootView = content
                box.stamp = stamp
                #if DEBUG
                    DraftEditorPortalShow.roots += 1
                #endif
                panel.contentView = box
                window.addChildWindow(panel, ordered: .above)
                panel.alphaValue = 0
                panel.makeKeyAndOrderFront(nil)
                NSAnimationContext.runAnimationGroup { context in
                    context.duration = 0.18
                    panel.animator().alphaValue = 1
                }
                self.panel = panel
                scheduleFollow()
            }

            func hide() {
                stopWatching()
                guard let panel else { return }
                let parent = panel.parent
                parent?.removeChildWindow(panel)
                parent?.makeKey()
                panel.orderOut(nil)
                self.panel = nil
            }

            /// The panel covers the window. Called when the window moves or resizes, on the next
            /// turn, so a SwiftUI update is not laying the window out again from inside itself.
            private func watch(_ window: NSWindow) {
                guard watched !== window else { return }
                stopWatching()
                watched = window
                let center = NotificationCenter.default
                for name in [NSWindow.didMoveNotification, NSWindow.didResizeNotification] {
                    observers.append(
                        center.addObserver(forName: name, object: window, queue: .main) { [weak self] _ in
                            MainActor.assumeIsolated { self?.scheduleFollow() }
                        })
                }
            }

            private func stopWatching() {
                for observer in observers { NotificationCenter.default.removeObserver(observer) }
                observers = []
                watched = nil
            }

            private func scheduleFollow() {
                guard !followScheduled else { return }
                followScheduled = true
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    self.followScheduled = false
                    self.follow()
                }
            }

            private func follow() {
                guard let panel, let window, panel.frame != window.frame else { return }
                panel.setFrame(window.frame, display: false)
                #if DEBUG
                    DraftEditorPortalShow.frames += 1
                #endif
            }
        }

        /// The dim behind the card. SwiftUI's colour did not paint in this clear panel, so the
        /// same scrim is an AppKit view: `CommandPalette`'s overlay, `Color.black.opacity(0.4)`.
        final class Cover: NSView {
            let host = NSHostingView(rootView: AnyView(EmptyView()))
            var stamp: DraftEditorStamp?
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

    #if DEBUG
        /// `DraftEditorPortal.Host.show` calls, for the test that an open editor settles.
        @MainActor enum DraftEditorPortalShow {
            static var count = 0
            static var roots = 0
            static var frames = 0
        }
    #endif
#endif
