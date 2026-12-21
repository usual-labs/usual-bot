#if os(macOS)
    import AppKit
    import SwiftUI

    /// The Mac viewers' place in the responder chain (the picture viewer's and the table viewer's). It takes the keyboard while the viewer is up
    /// (left with the message box, Return under the viewer would send a draft you can't see), gives
    /// it back on close, and answers Edit › Copy, so ⌘C copies the picture through the menu as
    /// well as through the viewer's key handler.
    final class PictureResponder: NSView, NSMenuItemValidation {
        var canCopy: () -> Bool = { false }
        var copyPicture: () -> Void = {}
        /// The window the viewer is over, until the keyboard has gone back.
        private weak var home: NSWindow?
        /// What had the keyboard before the viewer opened: for a text field, the field itself,
        /// not the window's field editor, which the field lets go of as the viewer takes over.
        private weak var held: NSResponder?
        /// Where the cursor was in that text, so the draft isn't all selected on the way back.
        private var selection: [NSValue]?
        /// Something other than the window had the keyboard.
        private var hadOwner = false

        /// Posted with the window when what had the keyboard is gone (the chat changed under the
        /// viewer): the window's message box takes it, as when a chat opens.
        static let keyboardUnclaimed = Notification.Name("PictureResponder.keyboardUnclaimed")

        override var acceptsFirstResponder: Bool { true }

        @objc func copy(_ sender: Any?) {
            if canCopy() { copyPicture() }
        }

        func validateMenuItem(_ item: NSMenuItem) -> Bool {
            item.action == #selector(copy(_:)) ? canCopy() : false
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window else {
                // Taken out of the window, however the viewer closed.
                giveBack()
                return
            }
            guard home == nil else { return }
            home = window
            let responder = window.firstResponder
            if let editor = responder as? NSTextView, editor.isFieldEditor {
                held = editor.delegate as? NSResponder
                selection = editor.selectedRanges
            } else {
                held = responder === window ? nil : responder
                selection = (responder as? NSTextView)?.selectedRanges
            }
            hadOwner = held != nil
            window.makeFirstResponder(self)
        }

        /// Gives the keyboard back to what had it, once, unless something else has taken it
        /// since. When that's gone from the window, nothing has it, and the message box is told.
        func giveBack() {
            guard let home else { return }
            self.home = nil
            guard home.firstResponder === self || home.firstResponder === home else { return }
            if let view = held as? NSView, view.window === home, home.makeFirstResponder(view) {
                restoreSelection(in: home)
                return
            }
            home.makeFirstResponder(nil)
            if hadOwner { NotificationCenter.default.post(name: Self.keyboardUnclaimed, object: home) }
        }

        /// Making a text field first responder selects all its text: put the cursor back.
        private func restoreSelection(in window: NSWindow) {
            guard let selection, let text = window.firstResponder as? NSTextView else { return }
            let length = (text.string as NSString).length
            let fits = selection.allSatisfy { NSMaxRange($0.rangeValue) <= length }
            if fits, !selection.isEmpty { text.selectedRanges = selection }
        }
    }

    struct PictureResponding: NSViewRepresentable {
        let canCopy: () -> Bool
        let copy: () -> Void

        func makeNSView(context: Context) -> PictureResponder {
            let view = PictureResponder()
            updateNSView(view, context: context)
            return view
        }

        func updateNSView(_ view: PictureResponder, context: Context) {
            view.canCopy = canCopy
            view.copyPicture = copy
        }

        static func dismantleNSView(_ view: PictureResponder, coordinator: ()) { view.giveBack() }
    }

    /// The bar's Share button's picker, shown by the viewer so it knows while it's up: the click
    /// that dismisses it lands on the viewer's backdrop and must not close the viewer too. (It
    /// isn't a menu, so `NSMenu`'s notifications don't tell.)
    @MainActor @Observable final class SharePicker: NSObject, NSSharingServicePickerDelegate {
        private(set) var isShowing = false
        @ObservationIgnored weak var anchor: NSView?
        /// Called when the picker goes, chosen or dismissed.
        @ObservationIgnored var ended: () -> Void = {}

        func show(_ file: URL) {
            guard let anchor, !isShowing else { return }
            let picker = NSSharingServicePicker(items: [file])
            picker.delegate = self
            isShowing = true
            picker.show(relativeTo: anchor.bounds, of: anchor, preferredEdge: .minY)
        }

        /// `service` is `nil` when the picker was dismissed.
        nonisolated func sharingServicePicker(_ picker: NSSharingServicePicker, didChoose service: NSSharingService?) {
            MainActor.assumeIsolated {
                isShowing = false
                ended()
            }
        }
    }

    /// The view the share picker points at.
    struct SharePickerAnchor: NSViewRepresentable {
        let picker: SharePicker

        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            picker.anchor = view
            return view
        }

        func updateNSView(_ view: NSView, context: Context) { picker.anchor = view }
    }
#endif
