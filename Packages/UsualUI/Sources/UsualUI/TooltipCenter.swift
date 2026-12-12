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

        /// The control under the pointer, waiting for its tooltip or showing it.
        private weak var anchor: TooltipAnchorView?
        private var isShowing = false
        private var pending: DispatchWorkItem?
        /// When a tooltip last went because the pointer left: the next one shows at once.
        private var warmSince: Date?
        /// Clicked, scrolled or typed on: no tooltip for it until the pointer leaves it.
        private weak var quieted: TooltipAnchorView?
        private var monitor: Any?
        private lazy var panel = TooltipPanel()

        private init() {
            let center = NotificationCenter.default
            for name in [NSWindow.didResignKeyNotification, NSWindow.willCloseNotification] {
                center.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
                    let window = note.object as? NSWindow
                    MainActor.assumeIsolated {
                        guard let self, let window, let shownIn = self.anchor?.window,
                            shownIn === window || shownIn.parent === window
                        else { return }
                        self.quiet()
                    }
                }
            }
        }

        func entered(_ view: TooltipAnchorView) {
            guard view !== quieted, !view.content.text.isEmpty else { return }
            guard anchor !== view else { return }
            // Onto the next control before leaving the last: the tooltip moves over at once.
            let switching = isShowing
            pending?.cancel()
            pending = nil
            anchor = view
            startMonitoring()
            let wait = switching ? 0 : TooltipTiming.wait(now: .now, warmSince: warmSince)
            if wait == 0 {
                show(fading: false)
            } else {
                let work = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.show(fading: true) } }
                pending = work
                DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: work)
            }
        }

        func exited(_ view: TooltipAnchorView) {
            if quieted === view { quieted = nil }
            guard anchor === view else { return }
            if isShowing { warmSince = .now }
            hide()
        }

        /// The control's label changed, such as Play to Pause: a tooltip that's up shows the new one.
        func changed(_ view: TooltipAnchorView) {
            guard anchor === view, isShowing else { return }
            if view.content.text.isEmpty { hide() } else { show(fading: false) }
        }

        private func show(fading: Bool) {
            pending = nil
            guard let anchor, let window = anchor.window, Self.isFront(window), !anchor.isHiddenOrHasHiddenAncestor,
                let frame = anchor.screenFrame, frame.contains(NSEvent.mouseLocation)
            else {
                hide()
                return
            }
            panel.show(
                anchor.content, at: frame, clearing: anchor.clearance?.screenFrame, over: window,
                fading: fading && !isShowing)
            isShowing = true
        }

        /// The key window, or a popover over it, such as the reactions picker, which isn't key.
        private static func isFront(_ window: NSWindow) -> Bool {
            window.isKeyWindow || (NSApp.isActive && window.parent?.isKeyWindow == true)
        }

        private func cancel() {
            pending?.cancel()
            pending = nil
            if isShowing { panel.hide() }
            isShowing = false
        }

        private func hide() {
            cancel()
            anchor = nil
            stopMonitoring()
        }

        /// A click, a scroll, a key or the window going to the back: the tooltip goes, and the next
        /// one waits its full time.
        private func quiet() {
            quieted = anchor
            warmSince = nil
            hide()
        }

        private func startMonitoring() {
            guard monitor == nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .keyDown]
            ) { [weak self] event in
                MainActor.assumeIsolated { self?.quiet() }
                return event
            }
        }

        private func stopMonitoring() {
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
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
            var bounds = window.frame
            if let screen = window.screen { bounds = bounds.intersection(screen.frame) }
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
