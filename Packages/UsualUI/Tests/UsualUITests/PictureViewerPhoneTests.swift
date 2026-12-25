#if os(iOS)
    import SwiftUI
    import Testing
    import UIKit

    @testable import HermesKit
    @testable import UsualUI

    /// iPhone: a picture in a Routines sheet opens the viewer over that sheet, not the root's.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct PictureViewerPhoneTests {
        @Test func anInboxPictureOpensOverTheResultSheet() async throws {
            let suite = "UsualUITests.PictureViewerPhone.\(UUID().uuidString)"
            let defaults = UserDefaults(suiteName: suite)!
            defaults.set(AllRoutinesView.Mode.inbox.rawValue, forKey: AllRoutinesView.Mode.key)
            defer { defaults.removePersistentDomain(forName: suite) }

            // The phone's root, which makes the Routines sheet itself, with the arguments it passes.
            let host = show(
                RootView(model: AppModel.demo(), presenter: NoSignIn()).defaultAppStorage(defaults))
            defer { host.close() }

            try await press("Routines, 1 needs you", in: host)
            try await press(containing: "Inbox", in: host)
            try await press(containing: "Verify last night's backups, from Ops", in: host)
            try await poll("the chart to appear") { labelled("Image cpu-overnight.png", in: host) != nil }
            try await press("Image cpu-overnight.png", in: host)

            try await poll("the picture to open over the result") { labelled("Close", in: host) != nil }
            #expect(labelled("Close", in: host) != nil, "the picture viewer didn't open over the result")
            let result = try #require(
                presented(containing: "Verify last night's backups", in: host), "the result sheet closed")
            let viewer = topPresenter(of: host.root)
            #expect(viewer !== result, "the result sheet stayed on top, so the viewer didn't present")
            #expect(
                viewer.presentingViewController === result,
                "the viewer wasn't presented by the result sheet")

            // The sheet goes with the viewer still open. The root must not be left showing it.
            result.dismiss(animated: false)
            try await poll("the result sheet to go") {
                presented(containing: "Verify last night's backups", in: host) == nil
            }
            if let routines = presented(containing: "Routines", in: host) { routines.dismiss(animated: false) }
            try await poll("the chat list to come back") { labelled("Routines, 1 needs you", in: host) != nil }
            #expect(labelled("Close", in: host) == nil, "the root's viewer was left open")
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
            // crashes while SwiftUI lays the picture viewer out.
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

        private func press(_ label: String, in host: Host) async throws {
            try await press(containing: label, in: host, exact: label)
        }

        private func press(containing text: String, in host: Host, exact: String? = nil) async throws {
            var target: NSObject?
            try await poll("\(text) to appear") {
                host.root.view.layoutIfNeeded()
                target = exact.map { labelled($0, in: host) } ?? labelled(containing: text, in: host)
                return target != nil
            }
            let pressed = try #require(target)
            #expect(pressed.accessibilityActivate(), "\(text) didn't take the tap")
        }

        private func labelled(_ label: String, in host: Host) -> NSObject? {
            find(in: host) { $0 == label }
        }

        private func labelled(containing text: String, in host: Host) -> NSObject? {
            find(in: host) { $0.contains(text) }
        }

        private func find(in host: Host, match: (String) -> Bool) -> NSObject? {
            var seen = Set<ObjectIdentifier>()
            for controller in controllers(from: host.root) {
                if let view = controller.view, let found = element(in: view, match: match, seen: &seen) {
                    return found
                }
            }
            return nil
        }

        private func element(in root: Any, match: (String) -> Bool, seen: inout Set<ObjectIdentifier>) -> NSObject? {
            guard let object = root as? NSObject, seen.insert(ObjectIdentifier(object)).inserted else { return nil }
            if let name = object.accessibilityLabel, match(name) { return object }
            let count = object.accessibilityElementCount()
            if count != NSNotFound && count > 0 {
                for index in 0..<count {
                    if let child = object.accessibilityElement(at: index),
                        let found = element(in: child, match: match, seen: &seen)
                    {
                        return found
                    }
                }
            }
            if let view = object as? UIView {
                for child in view.subviews {
                    if let found = element(in: child, match: match, seen: &seen) { return found }
                }
            }
            return nil
        }

        private func controllers(from root: UIViewController) -> [UIViewController] {
            var found = [root]
            var index = 0
            while index < found.count {
                let current = found[index]
                index += 1
                found.append(contentsOf: current.children)
                if let presented = current.presentedViewController { found.append(presented) }
            }
            return found
        }

        private func topPresenter(of root: UIViewController) -> UIViewController {
            var top = root
            while let presented = top.presentedViewController { top = presented }
            return top
        }

        private func presented(containing title: String, in host: Host) -> UIViewController? {
            controllers(from: host.root).first { controller in
                controller.presentingViewController != nil
                    && labelled(containing: title, in: Host(window: host.window, root: controller)) != nil
            }
        }
    }
#endif
