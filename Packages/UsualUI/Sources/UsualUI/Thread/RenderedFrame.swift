import SwiftUI
import WebKit

/// A diagram or formula's page (`RenderedPage`) in WebKit. Like a widget's frame it never
/// navigates, opens no windows and asks for no camera, and a tapped link opens in the browser.
/// Unlike a widget its page is the app's own, so it shares one store that keeps WebKit's cache:
/// the renderer is fetched once, and a block draws offline after that.
@MainActor struct RenderedFrame {
    let html: String
    let onReport: (RenderedPage.Report) -> Void

    @Environment(\.openURL) private var openURL

    /// A store of its own, apart from sign-in pages, holding nothing but the renderers' cache.
    private static let store = WKWebsiteDataStore(
        forIdentifier: UUID(uuidString: "5B0C3E52-1F7A-4C5E-9E8B-2A9D61F0C7A4")!)

    func makeCoordinator() -> Coordinator { Coordinator() }

    @MainActor func make(_ coordinator: Coordinator) -> WKWebView {
        coordinator.parent = self
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = Self.store
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        #if os(iOS)
            configuration.dataDetectorTypes = []
        #endif
        configuration.userContentController.add(WeakReport(coordinator), name: RenderedPage.channel)
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = coordinator
        view.uiDelegate = coordinator
        view.allowsLinkPreview = false
        #if os(macOS)
            view.setValue(false, forKey: "drawsBackground")
        #else
            view.isOpaque = false
            view.backgroundColor = .clear
            view.scrollView.backgroundColor = .clear
            view.scrollView.bounces = false
            view.scrollView.isScrollEnabled = false
            view.scrollView.contentInsetAdjustmentBehavior = .never
        #endif
        coordinator.load(html, in: view)
        return view
    }

    @MainActor private func update(_ view: WKWebView, _ coordinator: Coordinator) {
        coordinator.parent = self
        // A new appearance or text size: drawn again in it.
        if coordinator.html != html { coordinator.load(html, in: view) }
    }

    @MainActor private static func dismantle(_ view: WKWebView) {
        view.stopLoading()
        view.configuration.userContentController.removeAllScriptMessageHandlers()
        view.navigationDelegate = nil
        view.uiDelegate = nil
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        var parent: RenderedFrame?
        private(set) var html: String?
        private var loaded = false

        func load(_ html: String, in view: WKWebView) {
            self.html = html
            loaded = false
            view.loadHTMLString(html, baseURL: nil)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == RenderedPage.channel, message.frameInfo.isMainFrame,
                let report = RenderedPage.report(from: message.body)
            else { return }
            parent?.onReport(report)
        }

        func webView(
            _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
        ) {
            if !loaded, action.request.url?.absoluteString == "about:blank" {
                loaded = true
                decisionHandler(.allow)
                return
            }
            if action.navigationType == .linkActivated { openOutside(action.request.url) }
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
            for action: WKNavigationAction, windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if action.navigationType == .linkActivated { openOutside(action.request.url) }
            return nil
        }

        func webView(
            _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
            decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
        ) {
            decisionHandler(.deny)
        }

        /// WebKit's page process ended (memory pressure, a crash): the block shows as written.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            parent?.onReport(.failed)
        }

        private func openOutside(_ url: URL?) {
            guard let url, ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return }
            parent?.openURL(url)
        }
    }

    /// The content controller keeps its handlers; this keeps it from keeping the coordinator.
    private final class WeakReport: NSObject, WKScriptMessageHandler {
        weak var target: (any WKScriptMessageHandler)?

        init(_ target: any WKScriptMessageHandler) { self.target = target }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.userContentController(controller, didReceive: message)
        }
    }
}

#if os(macOS)
    extension RenderedFrame: NSViewRepresentable {
        func makeNSView(context: Context) -> WKWebView { make(context.coordinator) }
        func updateNSView(_ view: WKWebView, context: Context) { update(view, context.coordinator) }
        static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) { dismantle(view) }
    }
#else
    extension RenderedFrame: UIViewRepresentable {
        func makeUIView(context: Context) -> WKWebView { make(context.coordinator) }
        func updateUIView(_ view: WKWebView, context: Context) { update(view, context.coordinator) }
        static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) { dismantle(view) }
    }
#endif
