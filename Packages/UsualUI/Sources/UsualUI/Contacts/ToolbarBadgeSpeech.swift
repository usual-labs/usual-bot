#if os(iOS)
    import SwiftUI
    import UIKit

    /// The bar badge is read as "1 item", and SwiftUI's accessibility value doesn't replace it.
    /// This view sits behind the chat list, draws nothing and takes no taps, and writes the
    /// spoken count onto the Routines bar button. That button is the one showing a clock.
    struct ToolbarBadgeSpeech: UIViewRepresentable {
        var value: String

        func makeUIView(context: Context) -> SpeechView {
            let view = SpeechView()
            view.isUserInteractionEnabled = false
            view.isAccessibilityElement = false
            view.backgroundColor = .clear
            return view
        }

        func updateUIView(_ view: SpeechView, context: Context) {
            view.value = value
            view.apply()
        }

        final class SpeechView: UIView {
            var value = ""

            deinit { NotificationCenter.default.removeObserver(self) }

            override func didMoveToWindow() {
                super.didMoveToWindow()
                apply()
                NotificationCenter.default.addObserver(
                    self, selector: #selector(apply),
                    name: UIAccessibility.voiceOverStatusDidChangeNotification, object: nil)
            }

            override func layoutSubviews() {
                super.layoutSubviews()
                apply()
            }

            @objc func apply() {
                guard window != nil else { return }
                // The bar writes the badge's "1 item" after this layout, so write again next turn.
                write()
                DispatchQueue.main.async { [weak self] in self?.write() }
            }

            private func write() {
                guard let root = window else { return }
                Self.visit(root) { view in
                    guard let button = view as? UIButton,
                        String(describing: type(of: button)).contains("BarButton"),
                        String(describing: button.currentImage).contains("system: clock")
                    else { return }
                    // The bar button and the image button inside it both speak. The badge's
                    // "1 item" is the value; replace it and leave the label and the badge.
                    Self.speak(button, value: value)
                    if let bar = button.superview { Self.speak(bar, value: value) }
                }
            }

            private static func speak(_ view: UIView, value: String) {
                if view.accessibilityValue != value { view.accessibilityValue = value }
            }

            private static func visit(_ view: UIView, _ body: (UIView) -> Void) {
                body(view)
                for child in view.subviews { visit(child, body) }
            }
        }
    }
#endif
