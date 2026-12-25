#if os(iOS)
    import SwiftUI
    import Testing
    import UIKit

    @testable import HermesKit
    @testable import UsualUI

    /// iPhone: the Chats bar no longer opens Routines or the Library, and a routine result opens the Bot.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct PictureViewerPhoneTests {
        @Test func theChatsBarHasNeitherLibraryNorRoutines() async throws {
            let host = show(RootView(model: AppModel.demo(), presenter: NoSignIn()))
            defer { host.close() }

            try await poll("the Chats bar to appear") {
                host.root.view.layoutIfNeeded()
                return buttonSymbols(in: host.root.view).contains(where: { $0.contains("plus") })
            }
            let symbols = buttonSymbols(in: host.root.view)
            #expect(
                !symbols.contains(where: { $0.contains("photo.on.rectangle.angled") }),
                "the Chats bar still has a Library button")
            #expect(!symbols.contains(where: { $0.contains("clock") }), "the Chats bar still has a Routines button")
            #expect(
                symbols.contains(where: { $0.contains("line.3.horizontal.decrease.circle") }),
                "the unread menu left the bar")
            #expect(symbols.contains(where: { $0.contains("plus") }), "the new-chat button left the bar")
        }

        @Test func aRoutineResultNotificationOpensTheBotsChat() {
            let model = AppModel.demo()
            model.openRoutineResultNotification(from: "atlas")
            #expect(model.requestedContactID == "atlas")
            #expect(!model.requestedInbox)
        }

        private final class NoSignIn: SignInPresenter {
            func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {}
            func dismiss() {}
        }

        @MainActor private final class Host {
            let window: UIWindow
            let root: UIViewController
            init(window: UIWindow, root: UIViewController) {
                self.window = window
                self.root = root
            }
            func close() {
                window.isHidden = true
                window.rootViewController = nil
            }
        }

        private func show(_ view: some View) -> Host {
            let root = UIHostingController(rootView: view.environment(\.accessibilityEnabled, true))
            // The test process gets a scene once the run loop has turned. A window without one
            // leaves toolbar buttons unnamed.
            var scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            let until = Date().addingTimeInterval(2)
            while scene == nil, Date() < until {
                RunLoop.main.run(until: Date().addingTimeInterval(0.05))
                scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            }
            let window: UIWindow
            if let scene {
                window = UIWindow(windowScene: scene)
            } else {
                window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
            }
            window.rootViewController = root
            window.makeKeyAndVisible()
            root.view.layoutIfNeeded()
            return Host(window: window, root: root)
        }

        /// Toolbar buttons here carry their symbol even when VoiceOver's labels aren't built.
        private func buttonSymbols(in view: UIView) -> [String] {
            var found: [String] = []
            if let button = view as? UIButton {
                if let image = button.currentImage ?? button.configuration?.image {
                    found.append(String(describing: image))
                }
                if let label = button.accessibilityLabel { found.append(label) }
            }
            for child in view.subviews { found.append(contentsOf: buttonSymbols(in: child)) }
            return found
        }
    }
#endif
