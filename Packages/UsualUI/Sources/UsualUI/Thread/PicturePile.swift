import HermesKit
import SwiftUI

/// Two or more pictures that came together, drawn as a fanned pile: the first upright in front,
/// the next two turned behind it, and a count of the rest.
struct PicturePile: View {
    let blocks: [MarkdownBlock]

    @Environment(\.media) private var store
    @Environment(\.mediaProfile) private var profile
    @Environment(\.openPile) private var openPile
    @Environment(\.openFile) private var openFile
    @Environment(\.pictureViewing) private var pictureViewing
    @State private var phases: [String: ReplyImageLoading.Phase] = [:]

    static func cardsDrawn(count: Int) -> Int { min(max(count, 0), 3) }

    static func label(count: Int) -> String { String(localized: "\(count) pictures") }

    static let hint = String(localized: "Opens the first")

    /// Room above and below for the turned corners.
    static var reserve: CGFloat {
        #if os(macOS)
            18
        #else
            12
        #endif
    }

    /// The pile's pictures, each matched to the chat's Library picture when it holds it.
    static func showing(
        _ requests: [PictureRequest], in library: [ChatPicture], start: Int
    ) -> (pictures: [ChatPicture], start: Int, peeks: Bool) {
        let pictures = requests.enumerated().map { index, request -> ChatPicture in
            if let found = request.index(in: library) { return library[found] }
            return ChatPicture(request, id: "opened-\(index)")
        }
        return (pictures, min(max(start, 0), max(pictures.count - 1, 0)), pictures.count > 1)
    }

    var body: some View {
        let pictures = Self.pictures(in: blocks, profile: profile)
        let front = pictures.first
        let size = frontSize(front)
        Button {
            open(pictures)
        } label: {
            // Today's picture size, and narrower when the space is. A layout with its own size:
            // a flexible reader took the row's spare height, on the Mac by stretching the cards
            // and on iPhone by making the button as tall as the reply.
            PileFitLayout(size: size) {
                GeometryReader { geometry in
                    pile(pictures, size: geometry.size)
                }
            }
        }
        .buttonStyle(.clickable)
        .accessibilityLabel(Text(Self.label(count: pictures.count)))
        .accessibilityHint(Text(Self.hint))
        .padding(.vertical, Self.reserve)
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: pictures.map(\.key)) { await load(pictures) }
    }

    /// The front card's size: today's, or the placeholder while it loads.
    private func frontSize(_ front: Picture?) -> CGSize {
        guard let front else { return ReplyImageLoading.placeholder }
        switch shown(front) {
        case .loaded(_, _, let pixels): return ReplyImageLoading.displaySize(pixels: pixels)
        case .loading, .failed: return ReplyImageLoading.placeholder
        }
    }

    @ViewBuilder private func pile(_ pictures: [Picture], size: CGSize) -> some View {
        let drawn = Array(pictures.prefix(Self.cardsDrawn(count: pictures.count)))
        if let front = drawn.first {
            ZStack {
                if drawn.count >= 3 {
                    card(drawn[2], size: size, fill: true)
                        .rotationEffect(.degrees(5))
                        .offset(x: 2, y: 2)
                }
                if drawn.count == 2 {
                    card(drawn[1], size: size, fill: true)
                        .rotationEffect(.degrees(5))
                        .offset(x: 2, y: 2)
                } else if drawn.count >= 3 {
                    card(drawn[1], size: size, fill: true)
                        .rotationEffect(.degrees(-4))
                        .offset(x: -1, y: 3)
                }
                frontCard(front, size: size, count: pictures.count)
            }
            .frame(width: size.width, height: size.height)
        }
    }

    private func frontCard(_ picture: Picture, size: CGSize, count: Int) -> some View {
        card(picture, size: size, fill: false)
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.border))
            .shadow(color: .black.opacity(0.35), radius: 2, y: 1)
            .overlay(alignment: .bottomTrailing) {
                if count >= 2 { capsule(count) }
            }
    }

    @ViewBuilder private func card(_ picture: Picture, size: CGSize, fill: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: 14)
        Group {
            switch shown(picture) {
            case .loading:
                shape.fill(Theme.selection).overlay { ProgressView().controlSize(.small) }
            case .loaded(_, let image, _):
                if fill {
                    image.resizable().scaledToFill()
                } else {
                    image.resizable().scaledToFit()
                }
            case .failed(let reason):
                shape.fill(Theme.selection)
                    .overlay {
                        AttachmentTile(kind: .image, name: picture.name).tip(reason)
                    }
            }
        }
        .frame(width: size.width, height: size.height)
        .clipShape(shape)
    }

    private func capsule(_ count: Int) -> some View {
        HStack(spacing: 5) {
            Image(systemName: "square.on.square")
                .font(.system(size: 12))
                .foregroundStyle(.white)
            Text("\(count)")
                .scaledFont(size: 13, weight: .semibold)
                .foregroundStyle(.white)
        }
        .padding(.horizontal, 8)
        .frame(minWidth: 24, minHeight: 24)
        .background(Theme.pictureButtonBacking, in: Capsule())
        .padding(8)
        .accessibilityHidden(true)
    }

    private func shown(_ picture: Picture) -> ReplyImageLoading.Phase {
        ReplyImageLoading.shown(phases[picture.key] ?? .loading, source: picture.source, profile: profile)
    }

    private func load(_ pictures: [Picture]) async {
        for picture in pictures.prefix(Self.cardsDrawn(count: pictures.count)) {
            let phase = await ReplyImageLoading.load(
                picture.source, store: store, profile: profile, phase: phases[picture.key] ?? .loading)
            phases[picture.key] = phase
        }
    }

    private func open(_ pictures: [Picture]) {
        let requests = pictures.map {
            PictureRequest(source: $0.source, name: $0.name, profile: profile, data: data(of: $0))
        }
        if let openPile {
            openPile(requests, 0)
        } else if let pictureViewing {
            let shown = Self.showing(requests, in: [], start: 0)
            pictureViewing.show(shown.pictures, shown.start, shown.peeks)
        } else if let openFile, let first = requests.first {
            // The ⌥Space panel has no viewer of its own: the main window opens the first picture,
            // as it does for a single one.
            openFile(
                ViewedFile(
                    source: first.source, name: first.name, profile: first.profile, kind: .image, data: first.data))
        }
    }

    private func data(of picture: Picture) -> Data? {
        if case .loaded(let data, _, _) = shown(picture) { return data }
        return nil
    }

    struct Picture {
        let source: MediaSource
        let name: String
        var key: String { "\(source) \(name)" }
    }

    static func pictures(in blocks: [MarkdownBlock], profile: String?) -> [Picture] {
        blocks.compactMap { block in
            switch block {
            case .media(let path, _):
                Picture(source: .gateway(path), name: (path as NSString).lastPathComponent)
            case .image(let url, let alt):
                Picture(source: .web(url), name: alt.isEmpty ? url.lastPathComponent : alt)
            default: nil
            }
        }
    }
}

/// The pile's size: the front card, narrowed to the width it's offered, with the height following.
/// The reader inside is given that size, so it can't take the row's spare height.
private struct PileFitLayout: Layout {
    var size: CGSize

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        fitted(proposal.width)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(fitted(bounds.width)))
    }

    private func fitted(_ offered: CGFloat?) -> CGSize {
        let width = min(size.width, offered ?? size.width)
        let height = size.width > 0 ? (size.height * width / size.width).rounded() : size.height
        return CGSize(width: max(width, 0), height: max(height, 0))
    }
}

/// Opens a pile of this chat's pictures, scoped to the pile.
struct PicturePileOpener: Equatable {
    let chatID: Contact.ID
    let open: ([PictureRequest], Int) -> Void

    func callAsFunction(_ requests: [PictureRequest], _ start: Int) { open(requests, start) }

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.chatID == rhs.chatID }
}

extension EnvironmentValues {
    /// Opens a pile in the picture viewer, scoped to that pile; `nil` where there's none.
    @Entry var openPile: PicturePileOpener?
}
