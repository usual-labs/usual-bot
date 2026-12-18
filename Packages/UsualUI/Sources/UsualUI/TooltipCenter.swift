#if os(macOS)
    import AppKit
    import SwiftUI

    /// The app's one tooltip on the Mac. Each `tip` puts a `TooltipAnchorView` behind its control;
    /// the anchor tells this when the pointer comes and goes, and this shows the label in a panel
    /// of its own, a child of the control's window. Being its own window, nothing the control sits
    /// in can clip it: not the message box, a hover bar, a sheet or the ⌥Space panel. The panel
    /// ignores the mouse and can't become key, so it never takes a click or the focus.
    @MainActor final class TooltipCenter {
        static let shared = TooltipCenter()

        private var machine: TooltipMachine<TooltipAnchorView>!
        private var monitor: Any?
        private lazy var panel = TooltipPanel()

        private init() {
            machine = TooltipMachine(
                hooks: .init(
                    now: { .now },
                    after: { delay, action in
                        let work = DispatchWorkItem { MainActor.assumeIsolated(action) }
                        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
                        return { work.cancel() }
                    },
                    canShow: Self.canShow,
                    present: { [unowned self] anchor, fading in
                        guard let window = anchor.window, let frame = anchor.screenFrame else { return }
                        panel.show(
                            anchor.content, at: frame, clearing: anchor.clearance?.screenFrame, over: window,
                            fading: fading)
                    },
                    dismiss: { [unowned self] in panel.hide() },
                    monitor: { [unowned self] in setMonitoring($0) }))
            let center = NotificationCenter.default
            for name in [NSWindow.didResignKeyNotification, NSWindow.willCloseNotification] {
                center.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
                    let window = note.object as? NSWindow
                    MainActor.assumeIsolated {
                        guard let self, let window, let shownIn = self.machine.anchor?.window,
                            shownIn === window || shownIn.parent === window
                        else { return }
                        self.machine.quiet()
                    }
                }
            }
        }

        func entered(_ view: TooltipAnchorView) { machine.entered(view) }
        func exited(_ view: TooltipAnchorView) { machine.exited(view) }
        func changed(_ view: TooltipAnchorView) { machine.changed(view) }

        /// Words to show, in the key window or a popover over it (the reactions picker isn't key),
        /// and the pointer still on the control.
        private static func canShow(_ anchor: TooltipAnchorView) -> Bool {
            guard !anchor.content.text.isEmpty, let window = anchor.window, !anchor.isHiddenOrHasHiddenAncestor,
                window.isKeyWindow || (NSApp.isActive && window.parent?.isKeyWindow == true),
                let frame = anchor.screenFrame
            else { return false }
            return frame.contains(NSEvent.mouseLocation)
        }

        private func setMonitoring(_ on: Bool) {
            if on {
                monitor = NSEvent.addLocalMonitorForEvents(
                    matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .keyDown]
                ) { [weak self] event in
                    MainActor.assumeIsolated { self?.machine.quiet() }
                    return event
                }
            } else if let monitor {
                NSEvent.removeMonitor(monitor)
                self.monitor = nil
            }
        }
    }

    /// The window a tooltip is drawn in.
    private final class TooltipPanel: NSPanel {
        /// Room around the label for its shadow.
        static let inset: CGFloat = 12
        /// The widest a label grows before it wraps, at actual size.
        static let maxWidth: CGFloat = 280

        private let host = NSHostingController(rootView: TooltipLabel(content: .init(text: "", shortcut: nil, zoom: 1)))

        init() {
            super.init(
                contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
            isOpaque = false
            backgroundColor = .clear
            hasShadow = false
            ignoresMouseEvents = true
            isReleasedWhenClosed = false
            hidesOnDeactivate = false
            animationBehavior = .none
            collectionBehavior = [.transient, .ignoresCycle, .fullScreenAuxiliary]
            host.sizingOptions = []
            contentView = host.view
            // Not read out: VoiceOver has the same words as the control's hint.
            setAccessibilityElement(false)
        }

        override var canBecomeKey: Bool { false }
        override var canBecomeMain: Bool { false }

        func show(_ content: TooltipContent, at anchor: CGRect, clearing: CGRect?, over window: NSWindow, fading: Bool)
        {
            host.rootView = TooltipLabel(content: content)
            appearance = window.effectiveAppearance
            let inset = Self.inset
            let fitted = host.sizeThatFits(
                in: CGSize(width: Self.maxWidth * content.zoom + inset * 2, height: .greatestFiniteMagnitude))
            let size = CGSize(width: ceil(fitted.width) - inset * 2, height: ceil(fitted.height) - inset * 2)
            let bounds = TooltipPlacement.bounds(
                window: window.frame, parent: window.parent?.frame, screen: window.screen?.frame)
            let label = TooltipPlacement.frame(size: size, anchor: anchor, clearing: clearing, within: bounds)
            setFrame(label.insetBy(dx: -inset, dy: -inset), display: true)
            if parent !== window {
                parent?.removeChildWindow(self)
                level = window.level
                window.addChildWindow(self, ordered: .above)
            }
            guard fading else {
                alphaValue = 1
                orderFront(nil)
                return
            }
            alphaValue = 0
            orderFront(nil)
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.12
                animator().alphaValue = 1
            }
        }

        func hide() {
            parent?.removeChildWindow(self)
            orderOut(nil)
        }
    }

    /// A small solid label, legible over anything: `floating` with a hairline and a soft shadow.
    private struct TooltipLabel: View {
        let content: TooltipContent

        var body: some View {
            HStack(alignment: .firstTextBaseline, spacing: 6 * content.zoom) {
                Text(verbatim: content.text)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let shortcut = content.shortcut {
                    Text(verbatim: shortcut)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize()
                }
            }
            .font(.system(size: 12 * content.zoom))
            .multilineTextAlignment(.leading)
            .padding(.vertical, 4 * content.zoom)
            .padding(.horizontal, 8 * content.zoom)
            .background {
                RoundedRectangle(cornerRadius: 7 * content.zoom, style: .continuous)
                    .fill(Theme.floating)
                    .overlay {
                        RoundedRectangle(cornerRadius: 7 * content.zoom, style: .continuous)
                            .strokeBorder(Theme.border, lineWidth: 1)
                    }
                    .shadow(color: .black.opacity(0.16), radius: 6, y: 2)
            }
            .padding(TooltipPanel.inset)
            .accessibilityHidden(true)
        }
    }
#endif
