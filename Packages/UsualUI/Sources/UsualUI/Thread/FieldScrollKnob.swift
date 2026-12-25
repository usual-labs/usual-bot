#if os(macOS)
    import AppKit
    import SwiftUI

    extension View {
        /// Mac: the app's thin knob on a text field that grows to a line limit and scrolls past it,
        /// so you can see there's more text above or below. Only while you type in the field: out
        /// of focus a field shows its first lines and doesn't scroll.
        func fieldScrollKnob() -> some View {
            modifier(FieldScrollKnob())
        }
    }

    private struct FieldScrollKnob: ViewModifier {
        @State private var scroll = FieldScroll()
        @State private var style = KnobReveal.systemStyle
        @State private var scrolling = false
        @State private var flashing = false
        @State private var idle = true
        @State private var overflowed = false
        @State private var hideTask: Task<Void, Never>?

        func body(content: Content) -> some View {
            let overflowing = scroll.knob.geometry.maxOffset > 1
            let shown = KnobReveal.shows(
                style: style, overflowing: overflowing, focused: scroll.fieldFocused, scrolling: scrolling,
                flashing: flashing, idle: idle)
            content
                .background(FieldScrollAnchor(scroll: scroll).accessibilityHidden(true))
                .overlay {
                    ScrollKnob(
                        model: scroll.knob, idleOpacity: FieldKnobStyle.idleOpacity,
                        restWidth: FieldKnobStyle.restWidth, activeWidth: FieldKnobStyle.activeWidth,
                        activeOpacity: FieldKnobStyle.activeOpacity, fill: Theme.secondaryInk,
                        trailingInset: FieldKnobStyle.trailingInset, trackMargin: 0, visible: shown,
                        scroll: scroll.scroll(to:)
                    ) { dragging in
                        if dragging { noteScroll() }
                    }
                    // The field sits in from the box; the knob's trailing edge is 3 pt inside the box.
                    .padding(.trailing, -FieldKnobStyle.boxOutset)
                }
                .onChange(of: scroll.knob.geometry) { old, new in
                    if new.maxOffset > 1, old.maxOffset <= 1, !overflowed {
                        overflowed = true
                        flash()
                    }
                    if new.maxOffset <= 1 { overflowed = false }
                    if new.offset != old.offset || new.contentHeight != old.contentHeight { noteScroll() }
                }
                .onReceive(
                    NotificationCenter.default.publisher(for: NSScroller.preferredScrollerStyleDidChangeNotification)
                ) { _ in
                    style = KnobReveal.systemStyle
                }
        }

        private func noteScroll() {
            guard style == .overlay else { return }
            scrolling = true
            idle = false
            hideTask?.cancel()
            hideTask = Task { @MainActor in
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                scrolling = false
                idle = true
            }
        }

        private func flash() {
            flashing = true
            idle = false
            hideTask?.cancel()
            hideTask = Task { @MainActor in
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                flashing = false
                scrolling = false
                idle = true
            }
        }
    }

    /// Where a text field is scrolled to, read from AppKit: SwiftUI doesn't report it. A field has
    /// no scroll view. While you type in it, the window's field editor sits in a clip view over the
    /// field and scrolls there.
    @MainActor final class FieldScroll: NSObject {
        let knob = ScrollKnobModel()
        /// The field editor's clip is this field's: only then is the box focused.
        var fieldFocused: Bool { clip != nil }
        private weak var anchor: NSView?
        private weak var clip: NSClipView?
        private var responder: NSKeyValueObservation?

        /// `anchor` is a view behind the field, as large as it.
        func follow(_ anchor: NSView) {
            self.anchor = anchor
            responder = anchor.window?.observe(\.firstResponder) { [weak self] _, _ in
                // The editor is over the field only once focus has finished moving.
                Task { @MainActor in self?.update() }
            }
            update()
        }

        func update() {
            let editor = anchor?.window?.firstResponder as? NSTextView
            var clip = editor?.superview as? NSClipView
            // A window has one editor for all its fields. It's this field's while it's over the anchor.
            if let found = clip, let anchor,
                !found.convert(found.bounds, to: nil).intersects(anchor.convert(anchor.bounds, to: nil))
            {
                clip = nil
            }
            if clip !== self.clip {
                self.clip = clip
                // Unregistered again when this object goes.
                NotificationCenter.default.removeObserver(self)
                if let clip, let editor {
                    clip.postsBoundsChangedNotifications = true
                    clip.postsFrameChangedNotifications = true
                    editor.postsFrameChangedNotifications = true
                    for (name, view) in [
                        (NSView.boundsDidChangeNotification, clip), (NSView.frameDidChangeNotification, clip),
                        (NSView.frameDidChangeNotification, editor),
                    ] {
                        NotificationCenter.default.addObserver(
                            self, selector: #selector(viewChanged), name: name, object: view)
                    }
                }
            }
            var geometry = ScrollKnobGeometry()
            if let clip, let editor {
                geometry.contentHeight = editor.frame.height
                geometry.visibleHeight = clip.bounds.height
                geometry.offset = clip.bounds.minY
            }
            if knob.geometry != geometry { knob.geometry = geometry }
        }

        /// Scrolls to an offset from the top of the text.
        func scroll(to y: CGFloat) {
            guard let clip else { return }
            clip.scroll(to: NSPoint(x: clip.bounds.minX, y: y))
        }

        @objc private func viewChanged(_ notification: Notification) {
            update()
        }
    }

    struct FieldScrollAnchor: NSViewRepresentable {
        let scroll: FieldScroll

        func makeNSView(context: Context) -> AnchorView {
            let view = AnchorView()
            view.scroll = scroll
            return view
        }

        func updateNSView(_ view: AnchorView, context: Context) {}

        final class AnchorView: NSView {
            var scroll: FieldScroll?

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                scroll?.follow(self)
            }

            // In case AppKit puts a new clip view over the resized field: nothing else would say so.
            override func setFrameSize(_ size: NSSize) {
                super.setFrameSize(size)
                scroll?.update()
            }

            /// Clicks are the field's.
            override func hitTest(_ point: NSPoint) -> NSView? { nil }
        }
    }
#endif
