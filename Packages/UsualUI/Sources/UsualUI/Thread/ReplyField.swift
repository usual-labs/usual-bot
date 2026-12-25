import SwiftUI

/// Your answer to one quote, typed beside it: Reply on selected words, and a waiting quote's chip
/// to change what you said. It grows to a few lines as you type. Its keys are the message box's: on
/// the Mac Return keeps it (⌘Return if that's how you send) and Shift-Return starts a line; on
/// iPhone Return starts a line and the button keeps it. Left empty, the quote goes on its own.
struct ReplyField: View {
    let excerpt: String
    @Binding var note: String
    /// The width on the Mac, where it's a popover; `nil` fills the space it's given.
    var width: CGFloat? = 320
    let submit: () -> Void
    /// A way out where Escape isn't one (iPhone); `nil` hides it.
    var cancel: (() -> Void)?
    @FocusState private var focused: Bool
    #if os(macOS)
        @AppStorage(AppPreferences.commandReturnKey) private var commandReturn = false
        @Environment(\.dismiss) private var dismiss
    #endif

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(excerpt)
                .scaledFont(size: 13)
                #if os(macOS)
                    // Its own spacing, not the message's it opened from: no wider apart than the reply's.
                    .lineSpacing(Theme.typedLineSpacing)
                #endif
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(2)
                .padding(.leading, 9)
                .overlay(alignment: .leading) { Capsule().fill(Theme.secondaryInk.opacity(0.5)).frame(width: 2) }
                .accessibilityLabel(Text("Replying to \(excerpt)"))
            HStack(alignment: .bottom, spacing: 8) {
                field
                    .focused($focused)
                    #if os(iOS)
                        // Centred on the buttons' 24 pt while it's one line, then growing upward.
                        .padding(.vertical, 3)
                    #endif
                if let cancel {
                    Button(action: cancel) { icon("xmark") }
                        .buttonStyle(.clickable(.borderless))
                        .foregroundStyle(.secondary)
                        .accessibilityLabel(Text("Cancel"))
                }
                Button(action: submit) { icon("return") }
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(.secondary)
                    .tip("Add Reply", hint: false)
                    .accessibilityLabel(Text("Add Reply"))
            }
        }
        .padding(12)
        .frame(width: width)
        // Its full height whatever it's offered: a popover offers the height it opened at, and the
        // field would scroll inside one line instead of growing.
        .fixedSize(horizontal: false, vertical: true)
        #if os(macOS)
            // A popover doesn't take its window's zoom on its own.
            .keepsWindowZoom()
        #endif
        .onAppear { focused = true }
    }

    #if os(macOS)
        /// 15 pt lines 21 pt apart, as a dictated paragraph reads easily (`GrowingTextEditor`). One
        /// line is 18 pt with 3 pt above and below: centred on the buttons' 24 pt, then growing upward.
        private var field: some View {
            GrowingTextEditor(
                placeholder: "Reply", text: $note, fontSize: Theme.messageSize, lineSpacing: Theme.typedLineSpacing,
                maxLines: 10
            )
            .onKeyPress(.return, phases: .down) { press in
                // Return finishes text being composed (Japanese, Chinese) first.
                guard !TypingFocus.isComposing else { return .ignored }
                if !press.modifiers.contains(.shift), !commandReturn || press.modifiers.contains(.command) {
                    submit()
                    return .handled
                }
                // The editor starts the line itself.
                return .ignored
            }
            // A text field's Tab: on to the buttons, not a tab in the text.
            .onKeyPress(keys: [.tab, KeyEquivalent("\u{19}")], phases: .down) { press in
                guard !TypingFocus.isComposing else { return .ignored }
                let window = NSApp.keyWindow
                if press.modifiers.contains(.shift) || press.key == KeyEquivalent("\u{19}") {
                    window?.selectPreviousKeyView(nil)
                } else {
                    window?.selectNextKeyView(nil)
                }
                return .handled
            }
            // A text view takes Escape for completions; here it closes, as a text field's did.
            .onKeyPress(.escape) {
                guard !TypingFocus.isComposing else { return .ignored }
                dismiss()
                return .handled
            }
        }
    #else
        private var field: some View {
            TextField(
                "Reply", text: $note, prompt: Text("Reply").foregroundStyle(Theme.placeholderInk), axis: .vertical
            )
            .textFieldStyle(.plain)
            .textInputTint()
            .scaledFont(size: 14)
            .lineLimit(1...6)
            .onSubmit(submit)
        }
    #endif

    private func icon(_ name: String) -> some View {
        Image(systemName: name)
            .zoomedFont(size: 12, weight: .semibold)
            .zoomedFrame(width: 24, height: 24)
            .contentShape(Rectangle())
            .touchTarget(width: 24, height: 24)
    }

    /// Selected words on one line, as the field shows them.
    static func excerpt(of words: String) -> String {
        QuotedMessage(author: "", selection: words).excerpt
    }
}

/// Mac: how wide the Reply popover is, and where its arrow points, so it stays inside the window.
/// A popover keeps only to the screen, and at the narrowest window a 400 pt one would hang past
/// its edges.
struct ReplyPopoverPlacement: Equatable {
    /// The popover's content at actual size.
    static let width: CGFloat = 400
    /// The popover's own edge and shadow on each side of its content, and a little room to the
    /// window's edge after it.
    static let chrome: CGFloat = 13
    static let margin: CGFloat = 8

    var width: CGFloat
    var anchor: CGRect

    /// `anchor`, what it points at, and `room`, the window's left and right edges, both in the
    /// same view's coordinates. Without a window it's the full width, under the anchor.
    init(anchor: CGRect, room: ClosedRange<CGFloat>?, width preferred: CGFloat = Self.width) {
        guard let room else {
            self.width = preferred
            self.anchor = anchor
            return
        }
        let side = Self.chrome + Self.margin
        let width = max(min(preferred, room.upperBound - room.lowerBound - 2 * side), 0)
        let lowest = room.lowerBound + side + width / 2
        let highest = room.upperBound - side - width / 2
        let mid = min(max(anchor.midX, lowest), max(highest, lowest))
        self.width = width
        self.anchor =
            mid == anchor.midX ? anchor : CGRect(x: mid - 0.5, y: anchor.minY, width: 1, height: anchor.height)
    }
}

#if os(macOS)
    import AppKit

    extension NSView {
        /// The window's left and right edges in this view's coordinates.
        var windowEdges: ClosedRange<CGFloat>? {
            guard let window else { return nil }
            let width = window.contentView?.bounds.width ?? window.frame.width
            // Flipped or not, x runs the same way.
            let left = convert(NSPoint.zero, from: nil).x
            return left...(left + width)
        }
    }

    /// The window's edges around a view. A Reply popover that stays open reads them again when
    /// the window or the view resizes, so its width and arrow follow `ReplyPopoverPlacement`.
    @MainActor @Observable final class WindowEdges {
        fileprivate weak var view: NSView?
        private(set) var room: ClosedRange<CGFloat>?

        /// The edges as Reply opens, before the reader is in the window: the popover's first
        /// placement uses them, and the reader then follows later resizes.
        func hold(_ next: ClosedRange<CGFloat>?) {
            if next != room { room = next }
        }

        fileprivate func refresh() {
            // Before the reader is in a window, `windowEdges` is nil: keep the edges Reply held.
            guard let next = view?.windowEdges else { return }
            if next != room { room = next }
        }
    }

    struct WindowEdgesReader: NSViewRepresentable {
        let room: WindowEdges

        func makeNSView(context: Context) -> NSView {
            let view = PassThroughView()
            view.edges = room
            room.view = view
            room.refresh()
            return view
        }

        func updateNSView(_ view: NSView, context: Context) {
            (view as? PassThroughView)?.edges = room
            room.view = view
            room.refresh()
        }

        final class PassThroughView: NSView {
            weak var edges: WindowEdges?
            private var resized: NSObjectProtocol?

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            isolated deinit {
                if let resized { NotificationCenter.default.removeObserver(resized) }
            }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if let resized { NotificationCenter.default.removeObserver(resized) }
                resized = nil
                if let window {
                    resized = NotificationCenter.default.addObserver(
                        forName: NSWindow.didResizeNotification, object: window, queue: .main
                    ) { [weak self] _ in
                        MainActor.assumeIsolated { self?.edges?.refresh() }
                    }
                }
                edges?.refresh()
            }

            override func setFrameSize(_ newSize: NSSize) {
                super.setFrameSize(newSize)
                edges?.refresh()
            }

            override func layout() {
                super.layout()
                edges?.refresh()
            }
        }
    }
#endif
