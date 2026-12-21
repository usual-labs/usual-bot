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
        guard PictureClick.isSettled(pressedAt: pressedAt, quietSince: quietSince) else { return false }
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
            .watchesForStolenClicks($quietSince)
            // Close sits in the toolbar's strip; the rest of the strip is the scrim's. The
            // viewer's space is the window's, as it covers it all.
            .coversToolbar(keep: [closeFrame], click: close)
            .background {
                PictureResponding(canCopy: { true }, copy: copy)
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true)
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

        /// Esc closes; ⌘+ (or ⌘=), ⌘− and ⌘0 zoom; ↑ ↓, Page Up and Down, Space (⇧Space back),
        /// Home and End scroll the rows. Taken before the window's own keys, so the chat behind
        /// doesn't scroll or zoom. Every other key without ⌘ stops here, so nothing under the
        /// viewer is typed into; ⌘C and the other ⌘ keys go on to the menus, and Edit › Copy
        /// reaches the viewer (`PictureResponder`).
        private func key(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard modifiers.contains(.command) else {
                if modifiers.isEmpty, event.keyCode == 53 {
                    close()
                } else if let step = Self.step(keyCode: event.keyCode, shift: modifiers == .shift),
                    modifiers.isSubset(of: .shift)
                {
                    scroll(step)
                }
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

        /// The scroll a key asks for: ↑ ↓ a line, Page Up and Down a screenful, Space a screenful
        /// down (with ⇧, up), Home and End to either end.
        nonisolated static func step(keyCode: UInt16, shift: Bool) -> Scrolled.Step? {
            switch keyCode {
            case 126: .lineUp
            case 125: .lineDown
            case 116: .pageUp
            case 121: .pageDown
            case 49: shift ? .pageUp : .pageDown
            case 115: .top
            case 119: .bottom
            default: nil
            }
        }

        private func scroll(_ step: Scrolled.Step) {
            let line = 40 * TableViewer.lineRatio(textSize: showing.request.textSize, zoom: zoom)
            let y = Scrolled.target(step, from: scrolledTo.place, line: line)
            withAnimation(.smooth(duration: 0.15)) { position.scrollTo(y: y) }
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

    /// The open table's zoom, for View › Zoom In, Zoom Out and Actual Size while it shows.
    struct TableZoomCommand {
        let zoom: Binding<TableZoom>
    }

    extension FocusedValues {
        @Entry var tableZoom: TableZoomCommand?
    }
#endif
