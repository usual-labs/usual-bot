#if os(macOS)
    import AppKit
    import SwiftUI

    /// The Mac viewer's place in the responder chain. It takes the keyboard while the viewer is up
    /// (left with the message box, Return under the viewer would send a draft you can't see), gives
    /// it back on close, and answers Edit › Copy, so ⌘C copies the picture through the menu as
    /// well as through the viewer's key handler.
    final class PictureResponder: NSView, NSMenuItemValidation {
        var canCopy: () -> Bool = { false }
        var copyPicture: () -> Void = {}
        /// What had the keyboard before the viewer opened, and where.
        private weak var held: NSResponder?
        private weak var home: NSWindow?

        override var acceptsFirstResponder: Bool { true }

        @objc func copy(_ sender: Any?) {
            if canCopy() { copyPicture() }
        }

        func validateMenuItem(_ item: NSMenuItem) -> Bool {
            item.action == #selector(copy(_:)) ? canCopy() : false
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window, home == nil else { return }
            home = window
            held = window.firstResponder
            window.makeFirstResponder(self)
        }

        /// Gives the keyboard back to what had it, unless something else has taken it since.
        func giveBack() {
            guard let home, home.firstResponder === self || home.firstResponder === home else { return }
            home.makeFirstResponder(held)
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
