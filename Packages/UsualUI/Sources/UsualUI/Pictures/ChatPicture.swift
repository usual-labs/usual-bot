import Foundation
import HermesKit
import SwiftUI

/// One picture the picture viewer shows: one of its chat's (the Library's images there), or one
/// opened on its own when the Library doesn't hold it.
struct ChatPicture: Identifiable, Equatable {
    let id: String
    let source: MediaSource
    let name: String
    /// Whose files a gateway path names.
    let profile: String?
    /// The Library's item, for a room file's bytes and Show in Chat.
    let item: LibraryItem?
    /// Who sent it and when, when known.
    let author: MessageHit.Author?
    let date: Date?
    /// All there is of a picture waiting in the message box, not sent yet.
    let data: Data?

    init(_ item: LibraryItem) {
        id = item.id
        source = item.source
        name = item.title
        profile = item.profile
        self.item = item
        author = item.author
        date = item.date
        data = nil
    }

    init(_ request: PictureRequest, id: String? = nil) {
        self.id = id ?? Self.openedID(request)
        source = request.source
        name = request.name
        profile = request.profile
        item = nil
        author = nil
        date = nil
        data = request.data
    }

    /// Distinct for two files, so a pile's fallback list can hold more than one.
    static func openedID(_ request: PictureRequest) -> String {
        switch request.source {
        case .gateway(let path): "opened:\(request.profile ?? ""):\(path)"
        case .web(let url): "opened:web:\(url.absoluteString)"
        }
    }

    /// A picture in the message box, before it's sent: on no gateway yet, from no one.
    init(waiting attachment: Attachment) {
        id = "waiting-\(attachment.id)"
        source = .gateway(attachment.name)
        name = attachment.name
        profile = nil
        item = nil
        author = nil
        date = nil
        data = attachment.data
    }

    /// The message that holds it, for Show in Chat.
    var itemID: Int? { item?.itemID }

    /// "Picture 3 of 12, from Forge, Yesterday": what VoiceOver says, and the viewer's caption.
    static func spoken(
        _ picture: ChatPicture, at index: Int, of count: Int, chatName: String, now: Date = .now
    ) -> String {
        var parts = [String(localized: "Picture \(index + 1) of \(count)")]
        if let from = picture.from(chatName: chatName) { parts.append(from) }
        if let date = picture.date { parts.append(ContactRow.stamp(for: date, now: now)) }
        return parts.joined(separator: ", ")
    }

    /// "from you", or from the chat's Bot or a room's member.
    func from(chatName: String) -> String? {
        switch author {
        case .you: String(localized: "from you")
        case .agent: String(localized: "from \(chatName)")
        case .member(let name): String(localized: "from \(name)")
        case nil: nil
        }
    }
}

/// A picture tapped in a chat or room, to open in the viewer among the chat's others.
struct PictureRequest {
    let source: MediaSource
    let name: String
    let profile: String?
    /// A room's own file, which isn't a gateway path.
    var roomFileID: String?
    /// Its bytes when this device has them, such as a picture it sent: no second download.
    var data: Data?

    /// Its place among `pictures`: the newest that's the same file. A picture sent twice is one
    /// file, and the newest is the likelier one you tapped.
    func index(in pictures: [ChatPicture]) -> Int? {
        pictures.lastIndex { picture in
            if let roomFileID { return picture.item?.roomFile?.id == roomFileID }
            guard picture.item?.roomFile == nil, picture.source == source else { return false }
            // A link's picture has no profile; a gateway file is read as one.
            return picture.profile == nil || profile == nil || picture.profile == profile
        }
    }
}

extension EnvironmentValues {
    /// Opens a picture of this chat or room in the picture viewer; `nil` where there's none.
    @Entry var openPicture: PictureOpener?
    /// The window's picture viewer, for `fileViewer` to hand pictures to (`pictureViewer`).
    @Entry var pictureViewing: PictureViewing?
}

/// Opens a picture of one chat. Compared by the chat: its closure is new on every update.
struct PictureOpener: Equatable {
    let chatID: Contact.ID
    let open: (PictureRequest) -> Void

    func callAsFunction(_ request: PictureRequest) { open(request) }

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.chatID == rhs.chatID }
}

/// The window's picture viewer: opens a picture among the pictures of the chat it's in.
/// Compared by `id`: every viewer used to compare equal, so a sheet's viewer never replaced the
/// window's, and a picture tapped in the sheet opened behind it.
struct PictureViewing: Equatable {
    /// Stable for one presenter, and different from the presenter's own viewer.
    let id: UUID
    let open: (Contact.ID, PictureRequest) -> Void
    /// A pile of this chat's pictures, opened at one of them and scoped to the pile.
    var openPile: (Contact.ID, [PictureRequest], Int) -> Void = { _, _, _ in }
    /// Pictures that aren't a chat's yet (the message box's), opened at one of them.
    /// `peeks` is true only for a pile of more than one: iPhone then shows the next picture's edge.
    var show: ([ChatPicture], Int, Bool) -> Void = { _, _, _ in }

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}
