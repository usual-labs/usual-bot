import SwiftUI

extension View {
    /// A tooltip with all of `text`, only while this one-line text is cut short: a name that fits
    /// says it on screen already. The Mac only; VoiceOver reads the whole text anyway.
    func tipWhenCut(_ text: String) -> some View {
        #if os(macOS)
            modifier(CutShortTip(text: text))
        #else
            self
        #endif
    }

    /// Sets `isCut` while this one-line text is narrower than all of it, for a tooltip that goes
    /// on something around it, such as a menu's whole label.
    func readsCutShort(_ isCut: Binding<Bool>) -> some View {
        #if os(macOS)
            modifier(CutShortReader(isCut: isCut))
        #else
            self
        #endif
    }
}

#if os(macOS)
    private struct CutShortTip: ViewModifier {
        let text: String
        @State private var isCut = false

        func body(content: Content) -> some View {
            content
                .readsCutShort($isCut)
                .tip(isCut ? text : "", hint: false)
        }
    }

    /// Compares the width the text is given with the width all of it takes: the same view, at its
    /// own size and hidden, behind it, so it has the same font and words.
    private struct CutShortReader: ViewModifier {
        @Binding var isCut: Bool
        @State private var shown: CGFloat = 0
        @State private var whole: CGFloat = 0

        func body(content: Content) -> some View {
            content
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { shown = $0 }
                .background(alignment: .leading) {
                    content
                        .fixedSize()
                        .hidden()
                        .accessibilityHidden(true)
                        .onGeometryChange(for: CGFloat.self, of: \.size.width) { whole = $0 }
                }
                .onChange(of: CutShort.isCut(shown: shown, whole: whole), initial: true) { isCut = $1 }
        }
    }
#endif

enum CutShort {
    /// Whether text given `shown` points needs `whole`. Half a point of slack for rounding.
    static func isCut(shown: CGFloat, whole: CGFloat) -> Bool { shown > 0 && whole > shown + 0.5 }
}
