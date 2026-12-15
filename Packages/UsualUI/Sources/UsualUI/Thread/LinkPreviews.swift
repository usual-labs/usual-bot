import HermesKit
import LinkPresentation
import SwiftUI
import UniformTypeIdentifiers

/// Cards for the web pages a reply links to, under it: each page's title, site and icon, which
/// the device fetches itself with LinkPresentation. Settings › General can turn them off
/// (`AppPreferences.linkPreviewsKey`); decisions.md › Rich replies says why they're on.
/// A GitHub pull request or Linear issue gets a chip with its state instead (`TrackedLinkChip`),
/// even with cards off, since the Bot's own Hermes looks it up. A post on X gets a card with the
/// post (`XPostCard`), with cards on.
struct LinkPreviewRow: View {
    let text: String
    /// Pages the reply's Sources already show.
    var excluding: [WebSource] = []
    @AppStorage(AppPreferences.linkPreviewsKey) private var showsPreviews = true

    /// More would bury the reply under its links.
    static let limit = 3
    static let chipLimit = 6

    var body: some View {
        let found = Self.found(in: text, excluding: Set(excluding.map(\.url)))
        let pages = showsPreviews ? found.pages : []
        if !pages.isEmpty || !found.tracked.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                if !found.tracked.isEmpty {
                    ChipFlow(spacing: 6) {
                        ForEach(found.tracked, id: \.link) { item in
                            TrackedLinkChip(url: item.url, link: item.link, fallsBackToCard: showsPreviews)
                        }
                    }
                }
                ForEach(pages, id: \.self) { url in
                    if let post = XPost.id(in: url) {
                        XPostCard(url: url, id: post)
                    } else {
                        LinkPreviewCard(url: url)
                    }
                }
            }
        }
    }

    /// A reply's pull requests and issues, each once, and the other pages it links to.
    @MainActor static func found(in markdown: String, excluding: Set<String> = []) -> Found {
        var found = Found()
        var seen: Set<TrackedLink> = []
        for url in links(in: markdown, excluding: excluding, limit: limit + chipLimit) {
            if let link = TrackedLink(url: url) {
                if found.tracked.count < chipLimit, seen.insert(link).inserted {
                    found.tracked.append(Tracked(url: url, link: link))
                }
            } else if found.pages.count < limit {
                found.pages.append(url)
            }
        }
        return found
    }

    struct Found {
        var tracked: [Tracked] = []
        var pages: [URL] = []
    }

    struct Tracked: Equatable {
        let url: URL
        let link: TrackedLink
    }

    /// The http(s) pages a reply links to, in order, each once and at most `limit`: links in its
    /// words and tables, not images or code.
    @MainActor static func links(in markdown: String, excluding: Set<String> = [], limit: Int = LinkPreviewRow.limit)
        -> [URL]
    {
        var seen = excluding
        var links: [URL] = []
        func take(_ text: AttributedString) {
            for (link, _) in text.runs[\.link] {
                guard let link, links.count < limit, ["http", "https"].contains(link.scheme?.lowercased() ?? ""),
                    link.host() != nil, seen.insert(link.absoluteString).inserted
                else { continue }
                links.append(link)
            }
        }
        for block in MarkdownBlock.blocks(of: markdown) {
            switch block {
            case .paragraph(let text), .heading(_, let text), .listItem(_, _, let text), .quote(let text):
                take(text)
            case .table(let table):
                (table.header + table.rows.flatMap { $0 }).forEach(take)
            default:
                continue
            }
        }
        return links
    }
}

/// One page: shown at once with its address, and its title and icon once they've loaded.
/// Offline, or where the page won't say, the address stays.
struct LinkPreviewCard: View {
    let url: URL
    @Environment(\.media) private var media
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.openURL) private var openURL
    @State private var preview: LinkPreview?

    private var site: String {
        let host = url.host() ?? url.absoluteString
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    var body: some View {
        Button {
            openURL(url)
        } label: {
            HStack(spacing: 10) {
                icon
                    .frame(width: 36, height: 36)
                    .background(Theme.border.opacity(0.5), in: RoundedRectangle(cornerRadius: 8))
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: preview?.title ?? site)
                        .scaledFont(size: 13, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                    Text(verbatim: preview?.title == nil ? url.absoluteString : site)
                        .scaledFont(size: 11.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                Spacer(minLength: 0)
            }
            .padding(8)
            .frame(maxWidth: 380, alignment: .leading)
            .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.border))
            .contentShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.clickable(.plain))
        .accessibilityLabel(Text(verbatim: "\(preview?.title ?? site), \(site)"))
        .accessibilityHint(Text("Opens the page"))
        .accessibilityAddTraits(.isLink)
        // Tried again when the connection comes back, as a widget is.
        .task(id: TaskKey(url: url, isOnline: isOnline)) {
            guard preview == nil else { return }
            if media?.isDemo == true {
                preview = DemoLinkPreviews.preview(for: url)
            } else {
                preview = await LinkPreviewStore.shared.preview(for: url)
            }
        }
    }

    @ViewBuilder private var icon: some View {
        if let image = LinkPreviewStore.image(preview?.image) {
            image.resizable().scaledToFill()
        } else {
            Image(systemName: "link").foregroundStyle(Theme.secondaryInk)
        }
    }

    private struct TaskKey: Equatable {
        let url: URL
        let isOnline: Bool
    }
}

/// What a page says about itself: its title, and its icon's image data.
struct LinkPreview: Equatable, Sendable {
    var title: String?
    var image: Data?
}

/// Pages' previews, fetched once each while the app runs. A page that couldn't be fetched isn't
/// kept, so it's tried again when its card next shows.
@MainActor final class LinkPreviewStore {
    static let shared = LinkPreviewStore()

    private var kept = RecentCache<URL, LinkPreview>(limit: 100)
    private var loading: [URL: Task<LinkPreview?, Never>] = [:]

    func preview(for url: URL) async -> LinkPreview? {
        if let preview = kept.value(url) { return preview }
        let task = loading[url] ?? Task { await Self.fetch(url) }
        loading[url] = task
        let preview = await task.value
        loading[url] = nil
        if let preview { kept.keep(preview, for: url) }
        return preview
    }

    private struct Fetched: Sendable {
        let title: String?
        let image: Data?
    }

    private static func fetch(_ url: URL) async -> LinkPreview? {
        let provider = LPMetadataProvider()
        provider.timeout = 10
        let fetched: Fetched? = await withCheckedContinuation { continuation in
            provider.startFetchingMetadata(for: url) { metadata, _ in
                guard let metadata else { return continuation.resume(returning: nil) }
                let title = metadata.title?.trimmingCharacters(in: .whitespacesAndNewlines)
                let type = UTType.image.identifier
                guard let icon = metadata.iconProvider ?? metadata.imageProvider,
                    icon.hasItemConformingToTypeIdentifier(type)
                else { return continuation.resume(returning: Fetched(title: title, image: nil)) }
                _ = icon.loadDataRepresentation(forTypeIdentifier: type) { data, _ in
                    continuation.resume(returning: Fetched(title: title, image: data))
                }
            }
        }
        withExtendedLifetime(provider) {}
        guard let fetched else { return nil }
        return LinkPreview(title: fetched.title?.isEmpty == false ? fetched.title : nil, image: fetched.image)
    }

    static func image(_ data: Data?) -> Image? {
        guard let data else { return nil }
        #if os(macOS)
            return NSImage(data: data).map(Image.init(nsImage:))
        #else
            return UIImage(data: data).map(Image.init(uiImage:))
        #endif
    }
}

/// The demo's previews: it fetches nothing, so its links show made-up titles.
enum DemoLinkPreviews {
    static func preview(for url: URL) -> LinkPreview {
        let titles = [
            DemoLinks.hybrid: "Hybrid search, explained",
            DemoLinks.stats: "Docs search · Stats",
            DemoLinks.limits: "Search limits · Docs",
        ]
        return LinkPreview(title: titles[url.absoluteString], image: nil)
    }
}

/// The demo's addresses, as its replies write them (`DemoRichReplies`, `Demo.atlasChat`).
private enum DemoLinks {
    static let hybrid = "https://search.example.org/hybrid-search"
    static let stats = "https://docs.example.com/search/stats"
    static let limits = "https://docs.example.com/search/limits"
}
