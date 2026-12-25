#if os(macOS)
    import AppKit
    import SwiftUI

    extension View {
        /// Mac: colours this field's own placeholder `Theme.macPlaceholderInk`. AppKit draws that
        /// placeholder only while the field is empty and no input method is composing, so a
        /// half-typed accent never sits on the grey words. `placeholderString` stays the words.
        func macPlaceholderInk() -> some View {
            background(MacPlaceholderAnchor().accessibilityHidden(true))
        }
    }

    /// Behind the field, as large as it: finds the AppKit field and colours its placeholder.
    private struct MacPlaceholderAnchor: NSViewRepresentable {
        func makeNSView(context: Context) -> AnchorView { AnchorView() }

        func updateNSView(_ view: AnchorView, context: Context) {
            view.apply()
        }

        final class AnchorView: NSView {
            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                apply()
            }

            override func viewDidChangeEffectiveAppearance() {
                super.viewDidChangeEffectiveAppearance()
                apply()
            }

            override func setFrameSize(_ size: NSSize) {
                super.setFrameSize(size)
                apply()
            }

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            func apply() {
                guard let field = MacTextField.field(over: self) else { return }
                // AppKit keeps only one of the two: colouring the attributed placeholder clears
                // `placeholderString`. The words are in whichever is set.
                let words = field.placeholderString ?? field.placeholderAttributedString?.string ?? ""
                guard !words.isEmpty else { return }
                let font = field.font ?? NSFont.systemFont(ofSize: NSFont.systemFontSize)
                let colour = NSColor(Theme.macPlaceholderInk)
                if let current = field.placeholderAttributedString, current.string == words,
                    current.length > 0,
                    same(current.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, colour),
                    (current.attribute(.font, at: 0, effectiveRange: nil) as? NSFont) == font
                {
                    return
                }
                field.placeholderAttributedString = NSAttributedString(
                    string: words, attributes: [.font: font, .foregroundColor: colour])
            }

            private func same(_ a: NSColor?, _ b: NSColor) -> Bool {
                guard let a = a?.usingColorSpace(.sRGB), let b = b.usingColorSpace(.sRGB) else { return false }
                return abs(a.redComponent - b.redComponent) < 0.01
                    && abs(a.greenComponent - b.greenComponent) < 0.01
                    && abs(a.blueComponent - b.blueComponent) < 0.01
            }
        }
    }
#endif
