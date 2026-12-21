import SwiftUI

/// A round glass button over the picture.
struct PictureViewerButton: View {
    let title: String.LocalizationValue
    let systemImage: String
    var shortcut: TipShortcut?
    /// Off while the button is see-through, as Previous is on the first picture.
    var tipShown = true
    let action: () -> Void

    var body: some View {
        Button(action: action) { Self.icon(systemImage) }
            .buttonStyle(.clickable)
            .tip(tipShown ? String(localized: title) : "", shortcut: shortcut)
            .accessibilityLabel(Text(String(localized: title)))
    }

    static func icon(_ systemImage: String) -> some View {
        Image(systemName: systemImage)
            .zoomedFont(size: 15, weight: .semibold)
            .foregroundStyle(.white)
            .zoomedFrame(width: 38, height: 38)
            .glassEffect(.regular, in: Circle())
            #if os(macOS)
                // Under the glass, so the white glyph still reads over a bright picture zoomed in
                // beneath the bar.
                .background(Theme.pictureButtonBacking, in: Circle())
            #endif
            .contentShape(Circle())
    }
}
