import SwiftUI

/// When the message box offers the larger editor: from five laid-out lines, wrapping counted,
/// and never while a take or a call has the box.
enum DraftExpand {
    static let afterLines = 4

    /// `lines` is how many lines the field has laid out.
    static func shows(lines: Int, taking: Bool) -> Bool {
        !taking && lines > afterLines
    }

    /// Lines from the field's laid-out height, so a wrapped line counts as its own.
    static func lines(fieldHeight: CGFloat, lineHeight: CGFloat) -> Int {
        guard lineHeight > 0, fieldHeight > 0 else { return 1 }
        return max(1, Int((fieldHeight / lineHeight).rounded()))
    }
}

/// The expand control in the message box: a bare glyph, no fill.
struct DraftExpandButton: View {
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    #if os(iOS)
        private static let glyph: CGFloat = 15
        static let target: CGFloat = 44
        /// Glyph centre, from the box's right edge and from its top.
        static let fromTrailing: CGFloat = 23
        static let fromTop: CGFloat = 23
        static let extraTrailing: CGFloat = 32
    #else
        private static let glyph: CGFloat = 13
        static let target: CGFloat = 28
        /// Glyph centre, left of the message box's scroll knob.
        static let fromTrailing: CGFloat = 46
        static let fromTop: CGFloat = 22
        static let extraTrailing: CGFloat = 30
    #endif

    var body: some View {
        Button(action: action) {
            Image(systemName: "arrow.up.left.and.arrow.down.right")
                .font(.system(size: Self.glyph, weight: .semibold))
                .symbolRenderingMode(.monochrome)
                .foregroundStyle(Theme.secondaryInk)
                .frame(width: Self.target, height: Self.target)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Expand Draft"))
        .accessibilityHint(Text("Opens the draft in a larger editor."))
        #if os(macOS)
            .tip("Open in editor (⌥⌘E)", hint: false)
            .clickable()
        #endif
    }
}
