import HermesKit
import SwiftUI

extension View {
    /// The window's picture viewer: a picture opened in a chat or room shows over the window on
    /// the Mac and full screen on iPhone, among that chat's pictures from the Library. Without a
    /// Library, pictures open as they did before. `isShown` follows it, for keys the window
    /// shouldn't take meanwhile; `showInChat` scrolls a chat to a message.
    func pictureViewer(
        library: LibraryReading?, chatName: @escaping (Contact.ID) -> String, isShown: Binding<Bool>,
        showInChat: @escaping (Contact.ID, Int) -> Void
    ) -> some View {
        modifier(
            PictureViewerPresenting(library: library, chatName: chatName, isShown: isShown, showInChat: showInChat))
    }
}

private struct PictureViewerPresenting: ViewModifier {
    let library: LibraryReading?
    let chatName: (Contact.ID) -> String
    @Binding var isShown: Bool
    let showInChat: (Contact.ID, Int) -> Void

    @State private var showing: PictureShowing?

    func body(content: Content) -> some View {
        content
            .environment(\.pictureViewing, library.map { _ in PictureViewing { open($0, $1) } })
            .onChange(of: showing?.id) { isShown = showing != nil }
            #if os(macOS)
                .coversTooltips(showing != nil)
                .overlay {
                    ZStack {
                        // A new viewer for each opening: another picture opened over this one
                        // mustn't keep its place and zoom.
                        if let showing { viewer(showing).id(showing.id).transition(.opacity) }
                    }
                    .animation(.easeOut(duration: 0.15), value: showing?.id)
                }
            #else
                .fullScreenCover(item: $showing) { viewer($0) }
            #endif
    }

    private func viewer(_ showing: PictureShowing) -> some View {
        PictureViewer(
            showing: showing,
            readRoomFile: { item in
                guard let library else { throw GatewayError.disconnected }
                return try await library.roomFile(item)
            },
            showInChat: { picture in
                self.showing = nil
                if let itemID = picture.itemID { showInChat(showing.contactID, itemID) }
            },
            close: { self.showing = nil })
    }

    /// The chat's pictures as this device holds them now, opened at the one asked for; that one
    /// alone when the Library doesn't have it.
    private func open(_ contactID: Contact.ID, _ request: PictureRequest) {
        let pictures = (library?.pictures(contactID) ?? []).map(ChatPicture.init)
        let name = chatName(contactID)
        if let start = request.index(in: pictures) {
            showing = PictureShowing(
                contactID: contactID, chatName: name, pictures: pictures, start: start, data: request.data)
        } else {
            showing = PictureShowing(
                contactID: contactID, chatName: name, pictures: [ChatPicture(request)], start: 0, data: request.data)
        }
    }
}
