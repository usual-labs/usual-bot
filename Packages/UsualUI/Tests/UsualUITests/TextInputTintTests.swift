#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// A field draws its selection and cursor in the tint, and the app's windows are tinted ink:
    /// in dark mode a grey selection behind white words, and a white cursor.
    @MainActor struct TextInputTintTests {
        private struct Field: View {
            let tinted: Bool
            @State private var text = "staging"

            var body: some View {
                if tinted {
                    TextField("Find", text: $text).textInputTint().tint(Theme.ink)
                } else {
                    TextField("Find", text: $text)
                }
            }
        }

        private struct Colours: Equatable {
            let selection: NSColor?
            let cursor: NSColor?
        }

        /// The colours of a field that has the keyboard, in a dark window.
        private func colours(tinted: Bool) -> Colours? {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 300, height: 60), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.appearance = NSAppearance(named: .darkAqua)
            window.contentView = NSHostingView(rootView: Field(tinted: tinted))
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            guard let field = Self.field(in: window.contentView), window.makeFirstResponder(field),
                let editor = window.firstResponder as? NSTextView
            else { return nil }
            func srgb(_ color: Any?) -> NSColor? { (color as? NSColor)?.usingColorSpace(.sRGB) }
            return Colours(
                selection: srgb(editor.selectedTextAttributes[.backgroundColor]),
                cursor: srgb(editor.insertionPointColor))
        }

        private static func field(in view: NSView?) -> NSTextField? {
            guard let view else { return nil }
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        @Test func aFieldUnderTheInkTintSelectsInTheSystemsColours() throws {
            let system = try #require(colours(tinted: false))
            let field = try #require(colours(tinted: true))
            #expect(field.selection != nil)
            #expect(field == system)
        }
    }
#endif
