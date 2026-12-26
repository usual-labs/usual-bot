import HermesKit
import SwiftUI

extension EnvironmentValues {
    /// Opens a file in the viewer beside the chat or room (`fileViewer`). `nil` where there's no
    /// viewer: an image opens in the picture viewer there, and other files are only shared.
    @Entry var openFile: FileOpener?
}

/// Opens a file, and compares by where it opens it: its closure is new on every update, and the
/// files in every kept chat would draw again each time if it were compared.
struct FileOpener: Equatable {
    /// Where files open, such as the viewer beside the conversation.
    let place: String
    let open: (ViewedFile) -> Void

    func callAsFunction(_ file: ViewedFile) { open(file) }

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.place == rhs.place }
}

extension View {
    /// Opens the PDFs and Markdown files a chat or room names in the file viewer: beside the
    /// conversation on the Mac, pushed on iPhone. Images go to the window's picture viewer
    /// (`pictureViewer`), or here where there's none. One panel shows at a time, so opening a file
    /// closes `otherPanel` (the profile or room details) and opening that closes the file. Leaving
    /// the chat closes it too. `requested` is a file the ⌥Space panel asked for.
    func fileViewer(
        in chatID: Contact.ID, otherPanel: Binding<Bool>, requested: FileRequest? = nil,
        openedRequested: @escaping () -> Void = {}
    ) -> some View {
        modifier(
            FileViewing(chatID: chatID, otherPanel: otherPanel, requested: requested, openedRequested: openedRequested))
    }
}

private struct FileViewing: ViewModifier {
    let chatID: Contact.ID
    @Binding var otherPanel: Bool
    let requested: FileRequest?
    let openedRequested: () -> Void

    @State private var file: ViewedFile?
    @Environment(\.pictureViewing) private var pictureViewing

    func body(content: Content) -> some View {
        content
            // The same for every chat: opening shows the file beside whichever is open.
            .environment(\.openFile, FileOpener(place: "viewer", open: open))
            .environment(
                \.openPicture,
                pictureViewing.map { viewing in PictureOpener(chatID: chatID) { viewing.open(chatID, $0) } }
            )
            .environment(
                \.openPile,
                pictureViewing.map { viewing in
                    PicturePileOpener(chatID: chatID) { viewing.openPile(chatID, $0, $1) }
                }
            )
            // A request can come with the chat it's for, and the order of these two isn't fixed.
            .onChange(of: chatID) {
                file = nil
                openRequested()
            }
            .onChange(of: requested, initial: true) { openRequested() }
            .onChange(of: otherPanel) { _, shown in
                if shown { file = nil }
            }
            #if os(macOS)
                .sidePanel(
                    isPresented: file != nil, widthKey: "fileViewerWidth", idealWidth: FileViewer.width,
                    widthRange: 320...640, closeTitle: "Close File"
                ) {
                    file = nil
                } panel: {
                    if let file { FileViewer(file: file) }
                }
            #else
                .navigationDestination(item: $file) { FileViewer(file: $0) }
            #endif
    }

    private func open(_ wanted: ViewedFile) {
        // A picture opens over the window, among the chat's others; the profile stays.
        if wanted.kind == .image, let pictureViewing {
            pictureViewing.open(
                chatID,
                PictureRequest(source: wanted.source, name: wanted.name, profile: wanted.profile, data: wanted.data))
            return
        }
        otherPanel = false
        file = wanted
    }

    private func openRequested() {
        guard let requested, requested.contactID == chatID else { return }
        openedRequested()
        if let wanted = ViewedFile(requested, for: chatID) { open(wanted) }
    }
}
