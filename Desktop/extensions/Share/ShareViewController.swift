import AppKit
import SwiftUI

/// Hosts `ShareView` in the Share menu's window.
final class ShareViewController: NSViewController {
    override func loadView() {
        let context = extensionContext
        let items = (context?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }
        let host = NSHostingView(
            rootView: ShareView(
                items: items, done: { context?.completeRequest(returningItems: nil) },
                cancel: { context?.cancelRequest(withError: CocoaError(.userCancelled)) }))
        host.frame = NSRect(x: 0, y: 0, width: 400, height: 520)
        view = host
        preferredContentSize = host.frame.size
    }
}
