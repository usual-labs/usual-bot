import HermesKit
import SwiftUI
import UsualUI

/// Usual Bot in the system share sheet (iPhone) and Share menu (Mac): you pick a Bot or room and it
/// sends, from here on iPhone and through the app on the Mac. All of it is `ShareView`; this only
/// hosts it, passes the Bot a suggestion picked, and hands items to the app.
#if os(iOS)
    import Intents
    import UIKit

    final class ShareViewController: UIViewController {
        override func viewDidLoad() {
            super.viewDidLoad()
            let host = UIHostingController(
                rootView: shareView(for: extensionContext) { [weak self] inFront in
                    // Not in front only in the demo, whose app sends it when it's next open.
                    guard inFront else { return true }
                    return await self?.openApp() ?? false
                })
            addChild(host)
            host.view.frame = view.bounds
            host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(host.view)
            host.didMove(toParent: self)
        }

        /// iOS gives a share extension no supported way to open its app (`NSExtensionContext.open`
        /// answers no here), but the app's `UIApplication` is in this controller's responder chain.
        /// Its `open(_:options:completionHandler:)` is marked unavailable to extensions, so it's
        /// called through the runtime. Other apps' share extensions, such as T3 Code's, do the same.
        /// Only the demo leaves an item without opening the app; the app sends it when next in front.
        private func openApp() async -> Bool {
            guard let url = appURL else { return false }
            var responder: UIResponder? = self
            while let current = responder, !(current is UIApplication) { responder = current.next }
            let selector = NSSelectorFromString("openURL:options:completionHandler:")
            guard let application = responder, let method = class_getInstanceMethod(type(of: application), selector)
            else { return false }
            typealias Open =
                @convention(c) (
                    AnyObject, Selector, NSURL, NSDictionary, (@convention(block) (Bool) -> Void)?
                ) -> Void
            let open = unsafeBitCast(method_getImplementation(method), to: Open.self)
            return await withCheckedContinuation { continuation in
                open(application, selector, url as NSURL, NSDictionary()) { continuation.resume(returning: $0) }
            }
        }
    }
#else
    import AppKit

    final class ShareViewController: NSViewController {
        override func loadView() {
            let host = NSHostingView(rootView: shareView(for: extensionContext) { await Self.handOff(inFront: $0) })
            host.frame = NSRect(x: 0, y: 0, width: 400, height: 520)
            view = host
            preferredContentSize = host.frame.size
        }

        /// In front: opens the app, which asks which chat it goes to. Otherwise the app sends it
        /// without coming forward: a running app hears the signal, and one that isn't running is
        /// launched in the background and finds it as it starts.
        private static func handOff(inFront: Bool) async -> Bool {
            guard let url = appURL else { return false }
            if !inFront, isAppRunning {
                ShareSignal.post()
                return true
            }
            let configuration = NSWorkspace.OpenConfiguration()
            configuration.activates = inFront
            return await withCheckedContinuation { continuation in
                NSWorkspace.shared.open(url, configuration: configuration) { _, error in
                    continuation.resume(returning: error == nil)
                }
            }
        }

        /// The app's bundle ID is the extension's without `.Share`.
        private static var isAppRunning: Bool {
            guard let own = Bundle.main.bundleIdentifier, own.hasSuffix(".Share") else { return false }
            return !NSRunningApplication.runningApplications(withBundleIdentifier: String(own.dropLast(6))).isEmpty
        }
    }
#endif

/// The app's `share` link, under the scheme only this build's app answers to.
private var appURL: URL? {
    let scheme = Bundle.main.object(forInfoDictionaryKey: "UsualAppScheme") as? String
    return URL(string: "\(scheme ?? "usualbot")://share")
}

@MainActor
private func shareView(for context: NSExtensionContext?, handOff: @escaping (Bool) async -> Bool) -> ShareView {
    let items = context?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    // A Bot the system suggested in the share sheet's top row (`App/ShareSuggestions.swift`).
    // macOS doesn't hand a share extension the suggestion picked.
    #if os(iOS)
        let suggested = (context?.intent as? INSendMessageIntent)?.conversationIdentifier
    #else
        let suggested: String? = nil
    #endif
    return ShareView(
        providers: items.flatMap { $0.attachments ?? [] }, container: ShareContainer.appGroup(),
        glance: GlanceStore.appGroup(),
        suggested: suggested, handOff: handOff,
        done: { context?.completeRequest(returningItems: nil) },
        cancel: { context?.cancelRequest(withError: CocoaError(.userCancelled)) })
}
