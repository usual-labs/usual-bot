import HermesKit
import SwiftUI

/// What a reply's links show under it: a GitHub pull request or Linear issue as a chip with its
/// state (`TrackedLinkChip`), which the Bot's own Hermes looks up, and a post on X as a card with
/// the post (`XPostCard`), which Settings › General can turn off (`AppPreferences.xPostCardsKey`).
/// Other links show only in the reply's words: no page is fetched for a card.
struct LinkPreviewRow: View {
    let text: String
    @AppStorage(AppPreferences.xPostCardsKey) private var showsPosts = true

    /// More would bury the reply under its links.
    static let limit = 3
    static let chipLimit = 6

    var body: some View {
        let parts = Self.found(in: text).parts(showingPosts: showsPosts)
        if !parts.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(parts) { part in
                    switch part {
                    case .chips(let tracked):
                        ChipFlow(spacing: 6) {
                            ForEach(tracked, id: \.link) { item in
                                TrackedLinkChip(url: item.url, link: item.link)
                            }
                        }
                    case .post(let url, let id):
                        XPostCard(url: url, id: id)
                    }
                }
            }
        }
    }

    /// A reply's pull requests and issues, each once, and the posts on X it links to.
    @MainActor static func found(in markdown: String) -> Found {
        var found = Found()
        var seen: Set<TrackedLink> = []
        for url in links(in: markdown, limit: limit + chipLimit) {
            if let link = TrackedLink(url: url) {
                if found.tracked.count < chipLimit, seen.insert(link).inserted {
                    found.tracked.append(Tracked(url: url, link: link))
                }
            } else if found.posts.count < limit, let id = XPost.id(in: url) {
                found.posts.append(Post(url: url, id: id))
            }
        }
        return found
    }

    struct Found {
        var tracked: [Tracked] = []
        var posts: [Post] = []

        /// What the row draws, top to bottom: the chips together, then each post's card. On the
        /// Mac a pull request's or issue's state is in its link's icon (`InlineLink`), so there
        /// are no chips.
        func parts(showingPosts: Bool) -> [Part] {
            #if os(macOS)
                parts(showingPosts: showingPosts, chips: false)
            #else
                parts(showingPosts: showingPosts, chips: true)
            #endif
        }

        /// The order, on any platform, so the iPhone's is tested on the Mac too.
        func parts(showingPosts: Bool, chips: Bool) -> [Part] {
            let row: [Part] = chips && !tracked.isEmpty ? [.chips(tracked)] : []
            return row + (showingPosts ? posts.map { .post($0.url, id: $0.id) } : [])
        }
    }

    enum Part: Equatable, Identifiable {
        case chips([Tracked])
        case post(URL, id: String)

        var id: String {
            switch self {
            case .chips: "chips"
            case .post(let url, _): url.absoluteString
            }
        }
    }

    struct Post: Equatable {
        let url: URL
        let id: String
    }

    struct Tracked: Equatable {
        let url: URL
        let link: TrackedLink
    }

    /// The http(s) pages a reply links to, in order, each once and at most `limit`: links in its
    /// words and tables, not images or code.
    @MainActor static func links(in markdown: String, limit: Int = LinkPreviewRow.limit)
        -> [URL]
    {
        var seen: Set<String> = []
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
