import HermesKit
import SwiftUI

extension View {
    /// The window's picture viewer: a picture opened in a chat or room shows over the window on
    /// the Mac and full screen on iPhone, among that chat's pictures from the Library. Without a
    /// Library, the viewer isn't offered. `isShown` follows it, for keys the window
    /// shouldn't take meanwhile; `showInChat` scrolls a chat to a message.
    func pictureViewer(
        library: LibraryReading?, chatName: @escaping (Contact.ID) -> String, isShown: Binding<Bool>,
        showInChat: @escaping (Contact.ID, Int) -> Void, closesWithWindow: Bool = false
    ) -> some View {
        modifier(
            PictureViewerPresenting(
                library: library, chatName: chatName, isShown: isShown, showInChat: showInChat,
                closesWithWindow: closesWithWindow))
    }

    /// A sheet's picture viewer. The chat's file opener is cleared: it would hand the picture to
    /// the window's viewer, which can't show over the sheet. `library` has no default, so a sheet
    /// can't leave the viewer off by forgetting it.
    func sheetPictureViewer(library: LibraryReading?) -> some View {
        pictureViewer(library: library, chatName: { $0 }, isShown: .constant(false), showInChat: { _, _ in })
            #if os(iOS)
                .environment(\.openFile, nil)
                .environment(\.openPicture, nil)
                .environment(\.openPile, nil)
            #endif
    }
}

private struct PictureViewerPresenting: ViewModifier {
    let library: LibraryReading?
    let chatName: (Contact.ID) -> String
    @Binding var isShown: Bool
    let showInChat: (Contact.ID, Int) -> Void
    /// The Routines window is kept while it's closed, so its viewer would otherwise come back.
    var closesWithWindow = false

    @State private var showing: PictureShowing?
    /// This presenter's viewer, so a sheet's replaces the window's rather than comparing equal to it.
    @State private var viewerID = UUID()
    #if DEBUG && os(macOS)
        @Environment(\.isOwnChatWindow) private var isOwnChatWindow
    #endif

    func body(content: Content) -> some View {
        content
            .environment(
                \.pictureViewing,
                library.map { _ in
                    PictureViewing(
                        id: viewerID, open: { open($0, $1) }, openPile: { openPile($0, $1, $2) }
                    ) { pictures, start, peeks in
                        showing = PictureShowing(
                            contactID: "", chatName: "", pictures: pictures, start: start, data: nil,
                            peeks: peeks && pictures.count > 1)
                    }
                }
            )
            .onChange(of: showing?.id) { isShown = showing != nil }
            #if os(macOS)
                .background {
                    if closesWithWindow {
                        PictureViewerWindowClose { showing = nil }
                    }
                }
            #endif
            #if DEBUG && os(macOS)
                .task { await openForStills() }
            #endif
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

    #if DEBUG && os(macOS)
        /// `--demo-picture` opens the open chat's newest picture once its pictures are in, and
        /// `--demo-picture-first` its oldest, for stills taken from outside the app.
        private func openForStills() async {
            let arguments = ProcessInfo.processInfo.arguments
            let first = arguments.contains("--demo-picture-first")
            // The main window's chat; a chat's own window would open it a second time.
            guard first || arguments.contains("--demo-picture"), !isOwnChatWindow, let library else { return }
            let chat = UserDefaults.standard.string(forKey: AppModel.selectedContactKey) ?? "forge"
            for _ in 0..<40 where !Task.isCancelled {
                let pictures = library.pictures(chat)
                if let picture = first ? pictures.first : pictures.last {
                    open(chat, PictureRequest(source: picture.source, name: picture.title, profile: picture.profile))
                    return
                }
                // sleep-ok: until the chat's history is in, as `USUALBOT_OPEN_PLUGINS` waits.
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
    #endif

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

    /// The pile's pictures, each matched to the chat's Library picture, opened at `start`.
    private func openPile(_ contactID: Contact.ID, _ requests: [PictureRequest], _ start: Int) {
        Diagnostics.note("picture.pile", "n=\(requests.count)")
        let library = (library?.pictures(contactID) ?? []).map(ChatPicture.init)
        let shown = PicturePile.showing(requests, in: library, start: start)
        showing = PictureShowing(
            contactID: contactID, chatName: chatName(contactID), pictures: shown.pictures, start: shown.start,
            data: requests.indices.contains(shown.start) ? requests[shown.start].data : nil, peeks: shown.peeks)
    }
}

#if os(macOS)
    import AppKit

    /// Clears the viewer when this window closes. A kept window's view stays, and with it the
    /// picture that was open.
    private struct PictureViewerWindowClose: NSViewRepresentable {
        let closed: () -> Void

        func makeNSView(context: Context) -> Watcher {
            let view = Watcher()
            view.closed = closed
            return view
        }

        func updateNSView(_ view: Watcher, context: Context) {
            view.closed = closed
        }

        final class Watcher: NSView {
            var closed: () -> Void = {}
            private var observer: NSObjectProtocol?

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if let observer { NotificationCenter.default.removeObserver(observer) }
                observer = nil
                guard let window else { return }
                observer = NotificationCenter.default.addObserver(
                    forName: NSWindow.willCloseNotification, object: window, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.closed() }
                }
            }
        }
    }
#endif
