#if os(macOS)
    import AppKit
    import SwiftUI
    import os

    /// The app's one tooltip on the Mac. Each `tip` puts a `TooltipAnchorView` behind its control;
    /// the anchor tells this when the pointer comes and goes, and this shows the label in a panel
    /// of its own, a child of the control's window. Being its own window, nothing the control sits
    /// in can clip it: not the message box, a hover bar, a sheet or the ⌥Space panel. The panel
    /// ignores the mouse and can't become key, so it never takes a click or the focus.
    @MainActor final class TooltipCenter {
        static let shared = TooltipCenter()

        private var machine: TooltipMachine<TooltipAnchorView>!
        private var monitor: Any?
        fileprivate lazy var panel = TooltipPanel()
        /// Set while a tooltip that's up shows new words, for `TooltipPanel`'s record.
        private var showingChange = false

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
                            anchor.content, at: frame, clearing: anchor.clearing, over: window,
                            fading: fading, changed: showingChange)
                    },
                    dismiss: { [unowned self] in panel.hide() },
                    monitor: { [unowned self] in setMonitoring($0) },
                    pointerStillOn: { anchor in
                        anchor.window != nil && anchor.screenFrame?.contains(NSEvent.mouseLocation) == true
                    },
                    pointer: { NSEvent.mouseLocation }))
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
            #if DEBUG
                showNamed()
            #endif
        }

        func entered(_ view: TooltipAnchorView) { machine.entered(view) }
        func holdStill(at pointer: CGPoint, until: Date) { machine.holdStill(at: pointer, until: until) }
        func exited(_ view: TooltipAnchorView) { machine.exited(view) }
        func changed(_ view: TooltipAnchorView) {
            showingChange = true
            machine.changed(view)
            showingChange = false
        }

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

    #if DEBUG
        extension TooltipCenter {
            /// `USUALBOT_SHOW_TOOLTIP=<words>`: shows the tooltip with those words once a control
            /// with them is on screen, without the pointer, for stills taken from outside the app
            /// (`screencapture -l`). It stays until the pointer brings another.
            fileprivate func showNamed(tries: Int = 60) {
                guard let words = ProcessInfo.processInfo.environment["USUALBOT_SHOW_TOOLTIP"], tries > 0 else {
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                    MainActor.assumeIsolated {
                        guard let self else { return }
                        func find(_ view: NSView) -> TooltipAnchorView? {
                            if let anchor = view as? TooltipAnchorView, anchor.content.text == words,
                                !anchor.isHiddenOrHasHiddenAncestor
                            {
                                return anchor
                            }
                            return view.subviews.lazy.compactMap(find).first
                        }
                        let anchor = NSApp.windows.lazy.filter(\.isVisible).compactMap { $0.contentView.flatMap(find) }
                            .first
                        guard let anchor, let window = anchor.window, let frame = anchor.screenFrame else {
                            return self.showNamed(tries: tries - 1)
                        }
                        self.panel.show(
                            anchor.content, at: frame, clearing: anchor.clearing, over: window, fading: false)
                    }
                }
            }
        }
    #endif

    /// The window a tooltip is drawn in.
    final class TooltipPanel: NSPanel {
        /// Room around the label for its shadow.
        static let inset: CGFloat = 12
        /// The widest a label grows before it wraps, at actual size.
        static let maxWidth: CGFloat = 280
        private static let log = Logger(subsystem: "UsualBot", category: "tooltip")

        /// What's up now, to check once it's drawn.
        private struct Shown {
            let host: NSHostingController<TooltipLabel>
            let content: TooltipContent
            let anchor: CGRect
            let clearing: [TooltipPlacement.Clearing]
            let bounds: CGRect
            let changed: Bool
        }

        private var shown: Shown?
        /// Tests order the panel behind everything, so nothing comes to the front.
        var ordersFront = true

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
            // Not read out: VoiceOver has the same words as the control's hint.
            setAccessibilityElement(false)
            // The label's view goes inside a plain one, never as the content view itself: SwiftUI
            // sizes a window whose content view is its own hosting view to what it thinks the
            // label needs, which at a zoom other than 100% came out a few points narrow and broke
            // a word across lines, and it did so again after `settle` set it right (December
            // 2026, seen in the app only, never in tests).
            contentView = NSView(frame: .zero)
            contentView?.autoresizesSubviews = true
        }

        override var canBecomeKey: Bool { false }
        override var canBecomeMain: Bool { false }

        /// Each tooltip gets a hosting view of its own, measured with nothing but its own words.
        /// `changed`: new words on a tooltip that was up. `scale`: the pixels per point it's laid
        /// out for, the window's by default.
        func show(
            _ content: TooltipContent, at anchor: CGRect, clearing: [TooltipPlacement.Clearing], over window: NSWindow,
            fading: Bool, changed: Bool = false, scale: CGFloat? = nil
        ) {
            let host = NSHostingController(
                rootView: TooltipLabel(content: content, scale: scale ?? window.backingScaleFactor))
            host.sizingOptions = []
            appearance = window.effectiveAppearance
            self.shown?.host.view.removeFromSuperview()
            let bounds = TooltipPlacement.bounds(
                window: window.frame, parent: window.parent?.frame, screen: window.screen?.frame)
            let shown = Shown(
                host: host, content: content, anchor: anchor, clearing: clearing, bounds: bounds, changed: changed)
            self.shown = shown
            place(shown, size: Self.measure(host, content))
            if let container = contentView {
                host.view.autoresizingMask = [.width, .height]
                container.addSubview(host.view)
            }
            if parent !== window {
                parent?.removeChildWindow(self)
                level = window.level
                window.addChildWindow(self, ordered: .above)
            }
            alphaValue = fading ? 0 : 1
            if ordersFront { orderFront(nil) } else { orderBack(nil) }
            if fading {
                NSAnimationContext.runAnimationGroup { context in
                    context.duration = 0.12
                    animator().alphaValue = 1
                }
            }
            DispatchQueue.main.async { [weak self] in self?.settle(host) }
        }

        func hide() {
            // The label's view goes with its controller, not left in the panel until the next one.
            shown?.host.view.removeFromSuperview()
            shown = nil
            parent?.removeChildWindow(self)
            orderOut(nil)
        }

        /// Once it's up: the label measured again in the view it's drawn in. A frame more than a
        /// point off is set again, and recorded with sizes and counts, never the words. Nothing
        /// when the tooltip went or another took its place. Returns the size it set, if any.
        @discardableResult func settle(_ host: NSViewController) -> CGSize? {
            guard let shown, shown.host === host else { return nil }
            let needed = Self.measure(shown.host, shown.content)
            let inset = Self.inset
            let drawn = shown.host.view.frame.size
            let had = CGSize(width: drawn.width - inset * 2, height: drawn.height - inset * 2)
            // Any point short breaks the words; a point spare is only room.
            let short = needed.width > had.width || needed.height > had.height
            guard short || abs(needed.width - had.width) > 1 || abs(needed.height - had.height) > 1 else { return nil }
            place(shown, size: needed)
            Self.log.notice(
                """
                Tooltip resized after showing: \(Int(had.width), privacy: .public)×\(Int(had.height), privacy: .public) \
                to \(Int(needed.width), privacy: .public)×\(Int(needed.height), privacy: .public), \
                zoom \(Double(shown.content.zoom), privacy: .public), \
                \(shown.content.text.count + (shown.content.shortcut?.count ?? 0), privacy: .public) characters, \
                \(shown.changed ? "new words" : "hover", privacy: .public)
                """)
            return needed
        }

        /// The current tooltip's host, for tests.
        var shownHost: NSViewController? { shown?.host }

        private func place(_ shown: Shown, size: CGSize) {
            let label = TooltipPlacement.frame(
                size: size, anchor: shown.anchor, clearing: shown.clearing, zoom: shown.content.zoom,
                within: shown.bounds)
            let room = label.insetBy(dx: -Self.inset, dy: -Self.inset)
            let window = TooltipPlacement.window(label: label, inset: Self.inset, anchor: shown.anchor)
            setFrame(window, display: true)
            // The label's view keeps all its room; the window cuts off what's over the control.
            shown.host.view.frame = room.offsetBy(dx: -window.minX, dy: -window.minY)
        }

        /// The label's size, without its shadow's room, offered `width` (its widest by default).
        private static func measure(
            _ host: NSHostingController<TooltipLabel>, _ content: TooltipContent, width: CGFloat? = nil
        ) -> CGSize {
            let fitted = host.sizeThatFits(
                in: CGSize(width: (width ?? maxWidth * content.zoom) + inset * 2, height: .greatestFiniteMagnitude))
            return CGSize(width: ceil(fitted.width) - inset * 2, height: ceil(fitted.height) - inset * 2)
        }

        /// The label's size in a hosting view of its own at `scale`, for tests.
        static func measure(_ content: TooltipContent, scale: CGFloat, width: CGFloat? = nil) -> CGSize {
            measure(NSHostingController(rootView: TooltipLabel(content: content, scale: scale)), content, width: width)
        }
    }

    /// A small solid label, legible over anything: `floating` with a hairline and a soft shadow.
    private struct TooltipLabel: View {
        let content: TooltipContent
        /// Text lays out to whole pixels, so a label is a point narrower or wider at 2x than at 1x.
        /// Set rather than inherited: a hosting view outside a window and one inside it can
        /// otherwise disagree, and the label measured before it's shown wouldn't fit once drawn.
        let scale: CGFloat

        var body: some View {
            HStack(alignment: .firstTextBaseline, spacing: 6 * content.zoom) {
                Text(verbatim: content.text)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    // However little room it's offered, a word stays whole.
                    .frame(minWidth: TooltipLabel.longestWord(content), alignment: .leading)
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
            .environment(\.displayScale, scale)
        }

        /// The widest word's width at the label's size, rounded up, and no wider than a label
        /// grows: a longer word, such as a link, wraps where it must.
        static func longestWord(_ content: TooltipContent) -> CGFloat {
            let font = NSFont.systemFont(ofSize: 12 * content.zoom)
            let widest =
                content.text.split(whereSeparator: \.isWhitespace).map {
                    (String($0) as NSString).size(withAttributes: [.font: font]).width
                }.max() ?? 0
            return min(ceil(widest), TooltipPanel.maxWidth * content.zoom)
        }
    }
#endif
