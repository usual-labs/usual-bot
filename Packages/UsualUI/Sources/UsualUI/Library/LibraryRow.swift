import HermesKit
import SwiftUI

/// One Library item: a picture or an icon, its name, and where and when it was sent.
struct LibraryRow: View {
    let item: LibraryItem
    /// The chat or room it's in.
    let chat: Contact
    /// Its copy is coming down to open.
    var opening = false
    /// A room file's bytes, for its picture.
    var roomFile: (@MainActor (LibraryItem) async throws -> Data)?

    var body: some View {
        HStack(spacing: 12) {
            LibraryThumbnail(item: item, roomFile: roomFile)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .scaledFont(size: 14, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(verbatim: detail)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if opening { ProgressView().controlSize(.small) }
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: spokenLabel))
    }

    /// "docs.example.com · Atlas · Yesterday", or "Launch crew · Scribe · 10:42".
    private var detail: String {
        var parts: [String] = []
        if let host = item.host, item.title != item.address { parts.append(host) }
        parts.append(chat.name)
        if let author { parts.append(author) }
        if let date = item.date { parts.append(ContactRow.stamp(for: date)) }
        return parts.joined(separator: " · ")
    }

    /// Who sent it, where the chat's name doesn't say: you, or a room's member.
    private var author: String? {
        switch item.author {
        case .you: String(localized: "You")
        case .agent: nil
        case .member(let name): name
        }
    }

    private var spokenLabel: String {
        let kind =
            switch item.kind {
            case .image: String(localized: "Image")
            case .file: String(localized: "File")
            case .link: String(localized: "Link")
            }
        return "\(kind), \(item.title), \(detail)"
    }
}

/// A small picture of an image, or an icon for what a file or link is.
struct LibraryThumbnail: View {
    let item: LibraryItem
    var roomFile: (@MainActor (LibraryItem) async throws -> Data)?

    @Environment(\.media) private var store
    @State private var image: Image?
    @Zoomed private var size: CGFloat = 40

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 8).fill(Theme.selection)
            if let image {
                image.resizable().scaledToFill()
            } else {
                Image(systemName: symbol)
                    .scaledFont(size: 16)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Theme.border))
        .accessibilityHidden(true)
        .task(id: item.id) { await load() }
    }

    private var symbol: String {
        switch item.kind {
        case .image: return "photo"
        case .link: return "link"
        case .file:
            switch MediaLoading.kind(of: item.title) {
            case .audio: return "waveform"
            case .video: return "film"
            case .image: return "photo"
            case .file: return FileKind(path: item.title)?.symbol ?? "doc"
            }
        }
    }

    /// A picture's small copy, when it can be read; the icon stays otherwise, offline included.
    private func load() async {
        guard item.kind == .image, image == nil else { return }
        let data: Data?
        if item.roomFile != nil {
            data = try? await roomFile?(item)
        } else {
            data = try? await MediaLoading.data(item.source, store: store, profile: item.profile)
        }
        guard let data else { return }
        image = await MediaLoading.image(data, maxPixels: 160)
    }
}
