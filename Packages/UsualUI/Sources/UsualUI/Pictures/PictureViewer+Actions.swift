import SwiftUI

extension PictureViewer {
    /// What a bar button, a menu item, VoiceOver's action or ⌘C asks for: one place for each.
    func run(_ item: PictureMenu.Item) {
        switch item {
        case .copy:
            guard let shown else { return }
            PictureActions.copy(shown.data, name: current.name)
            tell(String(localized: "Copied"))
        case .saveAs:
            #if os(macOS)
                saving = shown != nil
            #else
                if let shown { save(shown.data) }
            #endif
        case .share:
            // A `ShareLink`, which shows its own picker.
            break
        case .openInPreview:
            #if os(macOS)
                if let file = shown?.file { PictureActions.openInPreview(file) }
            #endif
        case .showInChat:
            showInChat(current)
        }
    }

    /// The picture's right-click menu, on the Mac. iPhone has none: no long-press menu there.
    @ViewBuilder func withMenu(_ picture: some View) -> some View {
        #if os(macOS)
            picture.contextMenu { menuItems }
        #else
            picture
        #endif
    }
}
