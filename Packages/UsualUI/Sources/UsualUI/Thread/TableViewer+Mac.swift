import Foundation
import SwiftUI

/// What a click on the Mac table viewer's scrim does: one that stays put closes it, on its
/// release, unless it lands in the band around the Close button (a near miss), it was a drag, or
/// something else took it (the window coming forward, a menu closing: `quietSince`).
enum TableClick {
    /// Further than this between press and release, it was a drag.
    static let slop: CGFloat = 4
    /// Around a control, a click is a near miss on it, not on the scrim.
    static let band: CGFloat = 8

    static func closes(
        at point: CGPoint, moved: CGSize, keep: [CGRect], pressedAt: TimeInterval?, quietSince: TimeInterval
    ) -> Bool {
        guard let pressedAt, pressedAt > quietSince else { return false }
        guard abs(moved.width) <= slop, abs(moved.height) <= slop else { return false }
        return !keep.contains { $0.insetBy(dx: -band, dy: -band).contains(point) }
    }
}

#if os(macOS)
    import AppKit
    import OSLog

    extension TableViewer {
        nonisolated static let space = "tableViewer"

        var macBody: some View {
            ZStack(alignment: .topTrailing) {
                Color.black.opacity(0.9)
                    .contentShape(Rectangle())
                    .gesture(scrimClick)
                rows(bottom: Self.pillHeight + 32)
                    .padding(.top, Self.tableTop)
                    .overlay(alignment: .bottom) { pill.padding(.bottom, Self.pillGap) }
                    .background(Theme.bubble)
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    // A click on the sheet's empty room isn't the scrim's.
                    .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .contextMenu { menu }
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .global)
                    } action: {
                        sheetFrame = $0
                    }
                    .padding(Self.sheetMargin)
                closeButton
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(Self.space))
                    } action: {
                        closeFrame = $0
                    }
                    .padding(.top, 8)
                    .padding(.trailing, Self.sheetMargin.trailing)
            }
            .coordinateSpace(.named(Self.space))
            .ignoresSafeArea()
            // VoiceOver stays in the viewer, not the chat behind it.
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.escape, close)
            .onKeyEvents(.keyDown) { key($0) }
            .onKeyEvents(.scrollWheel) { scroll($0) }
            .watchesForTakenClicks($quietSince)
            .background {
                TableResponding(copy: copy).frame(width: 0, height: 0).accessibilityHidden(true)
            }
            .focusedSceneValue(\.tableZoom, TableZoomCommand(zoom: $zoom))
            #if DEBUG
                .onAppear { logOpened() }
                .onChange(of: zoom) { logOpened() }
            #endif
        }

        /// A press that stays put closes the viewer when it lets go (`TableClick`).
        private var scrimClick: some Gesture {
            DragGesture(minimumDistance: 0, coordinateSpace: .named(Self.space))
                .onChanged { _ in
                    // Taken afresh at every mouse-down, so a press whose gesture was cancelled
                    // can't stand for the next.
                    let event = NSApp.currentEvent
                    if event?.type == .leftMouseDown || press == nil {
                        press = event?.timestamp ?? ProcessInfo.processInfo.systemUptime
                    }
                }
                .onEnded { value in
                    let began = press
                    press = nil
                    if TableClick.closes(
                        at: value.startLocation, moved: value.translation, keep: [closeFrame], pressedAt: began,
                        quietSince: quietSince)
                    {
                        close()
                    }
                }
        }

        /// Esc closes; ⌘+ (or ⌘=), ⌘− and ⌘0 zoom. Taken before the window's own keys, so the
        /// chat behind doesn't scroll or zoom. Every other key without ⌘ stops here, so nothing
        /// under the viewer is typed into; ⌘C and the other ⌘ keys go on to the menus, and Edit ›
        /// Copy reaches the viewer (`TableResponder`).
        private func key(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard modifiers.contains(.command) else {
                if modifiers.isEmpty, event.keyCode == 53 { close() }
                return true
            }
            guard modifiers.subtracting(.shift) == .command else { return false }
            switch event.charactersIgnoringModifiers {
            case "=", "+": zoom.zoomIn()
            case "-": zoom.zoomOut()
            case "0": zoom.reset()
            default: return false
            }
            return true
        }

        /// Over the sheet the rows scroll; anywhere else the scroll stops here, so the chat
        /// behind never moves while the viewer is open.
        private func scroll(_ event: NSEvent) -> Bool {
            guard let content = event.window?.contentView else { return true }
            let point = content.convert(event.locationInWindow, from: nil)
            let flipped = content.isFlipped ? point : CGPoint(x: point.x, y: content.bounds.height - point.y)
            return !sheetFrame.contains(flipped)
        }

        #if DEBUG
            /// Numbers only: where the sheet sits and how far it's zoomed, for stills.
            private func logOpened() {
                Self.log.notice(
                    """
                    Table viewer: sheet x \(Int(sheetFrame.minX)) y \(Int(sheetFrame.minY)) \
                    w \(Int(sheetFrame.width)) h \(Int(sheetFrame.height)); level \(zoom.level) of \
                    \(TableZoom.factors.count), \(shown.alignments.count) columns, \(shown.rows.count) rows
                    """)
            }

            private static let log = Logger(subsystem: "UsualBot", category: "table")
        #endif
    }

    extension View {
        /// Keeps `quietSince` at the last moment a click could have been taken by something other
        /// than the viewer: the app or a window coming forward, or a menu closing.
        fileprivate func watchesForTakenClicks(_ quietSince: Binding<TimeInterval>) -> some View {
            let now = { quietSince.wrappedValue = ProcessInfo.processInfo.systemUptime }
            return
                self
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) {
                    _ in now()
                }
                .onReceive(NotificationCenter.default.publisher(for: NSWindow.didBecomeKeyNotification)) { _ in now() }
                .onReceive(NotificationCenter.default.publisher(for: NSMenu.didEndTrackingNotification)) { _ in now() }
        }
    }

    /// The open table's zoom, for View › Zoom In, Zoom Out and Actual Size while it shows.
    struct TableZoomCommand {
        let zoom: Binding<TableZoom>
    }

    extension FocusedValues {
        @Entry var tableZoom: TableZoomCommand?
    }

    /// The table viewer's place in the responder chain. It takes the keyboard while the viewer is
    /// up (left with the message box, Return would send a draft you can't see), gives it back on
    /// close, and answers Edit › Copy, so ⌘C copies the table through the menu.
    final class TableResponder: NSView, NSMenuItemValidation {
        var copyTable: () -> Void = {}
        /// What had the keyboard before the viewer opened, and where.
        private weak var held: NSResponder?
        private weak var home: NSWindow?

        override var acceptsFirstResponder: Bool { true }

        @objc func copy(_ sender: Any?) { copyTable() }

        func validateMenuItem(_ item: NSMenuItem) -> Bool { item.action == #selector(copy(_:)) }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window, home == nil else { return }
            home = window
            held = Self.owner(of: window.firstResponder)
            window.makeFirstResponder(self)
        }

        /// A text field being typed in has the window's shared field editor as the first
        /// responder, which belongs to no field once the field lets go of it: the field is what
        /// gets the keyboard back.
        static func owner(of responder: NSResponder?) -> NSResponder? {
            if let editor = responder as? NSTextView, editor.isFieldEditor, let field = editor.delegate as? NSResponder
            {
                return field
            }
            return responder
        }

        /// Gives the keyboard back to what had it, unless something else has taken it since.
        func giveBack() {
            guard let home, home.firstResponder === self || home.firstResponder === home else { return }
            home.makeFirstResponder(held)
        }
    }

    struct TableResponding: NSViewRepresentable {
        let copy: () -> Void

        func makeNSView(context: Context) -> TableResponder {
            let view = TableResponder()
            view.copyTable = copy
            return view
        }

        func updateNSView(_ view: TableResponder, context: Context) { view.copyTable = copy }

        static func dismantleNSView(_ view: TableResponder, coordinator: ()) { view.giveBack() }
    }
#endif
