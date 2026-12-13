import HermesKit
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// Copy Link on a chat, a room or a message, and on the Mac, Open in New Window. Set by the window
/// from the app model; `nil` hides them.
struct ChatLinking {
    /// The `usualbot://` link to a chat, or to a message in it; `nil` for what a link can't name.
    let link: (Contact.ID, TranscriptItem?) -> URL?
    /// Mac: opens the chat in a window of its own (`ChatWindow`); `nil` where there are none.
    var openWindow: ((Contact.ID) -> Void)?

    /// Puts the link on the clipboard, and says so to VoiceOver.
    @MainActor func copy(_ chat: Contact.ID, message item: TranscriptItem? = nil) {
        guard let url = link(chat, item) else { return }
        #if canImport(AppKit)
            let board = NSPasteboard.general
            board.clearContents()
            board.writeObjects([url as NSURL])
            board.setString(url.absoluteString, forType: .string)
        #else
            UIPasteboard.general.url = url
        #endif
        AccessibilityNotification.Announcement(String(localized: "Link copied")).post()
    }
}

extension EnvironmentValues {
    @Entry var chatLinking: ChatLinking?
}

/// Open in New Window (Mac) and Copy Link, for a chat's or room's menus: its sidebar row, the name
/// at its top, and the iPhone's More menu.
struct ChatLinkItems: View {
    let chat: Contact.ID
    /// A divider after them, where more items follow.
    var divided = true
    @Environment(\.chatLinking) private var linking

    var body: some View {
        if let linking {
            if let openWindow = linking.openWindow {
                Button("Open in New Window", systemImage: "macwindow.badge.plus") { openWindow(chat) }
            }
            Button("Copy Link", systemImage: "link") { linking.copy(chat) }
            if divided { Divider() }
        }
    }
}

#if os(macOS)
    /// File ▸ Open in New Window and Copy Link, for the chat in front.
    struct ChatLinkCommand {
        let copy: () -> Void
        /// `nil` in a chat's own window, which it already is.
        let openWindow: (() -> Void)?
    }

    extension FocusedValues {
        @Entry var chatLink: ChatLinkCommand?
    }

    extension View {
        /// The menu bar's Open in New Window and Copy Link act on `chat`.
        func chatLinkCommand(_ chat: Contact.ID?, linking: ChatLinking?, inOwnWindow: Bool = false) -> some View {
            focusedSceneValue(
                \.chatLink,
                chat.flatMap { chat in
                    linking.map { linking in
                        ChatLinkCommand(
                            copy: { linking.copy(chat) },
                            openWindow: inOwnWindow ? nil : linking.openWindow.map { open in { open(chat) } })
                    }
                })
        }
    }
#endif
