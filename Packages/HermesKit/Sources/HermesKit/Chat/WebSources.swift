import Foundation

/// A page a Bot found or read on the web during a turn, shown under its reply as a source.
public struct WebSource: Identifiable, Equatable, Sendable, Codable {
    public let url: String
    /// The page's title; empty when the tool didn't say (a reloaded chat keeps only addresses).
    public var title: String
    /// What the Bot read of the page: a search result's snippet, or the start of the text it
    /// extracted. `nil` when the gateway didn't send it.
    public var excerpt: String?

    public var id: String { url }

    public init(url: String, title: String, excerpt: String? = nil) {
        self.url = url
        self.title = title
        self.excerpt = excerpt
    }

    /// The site, as people say it: "swift.org" for "https://www.swift.org/blog".
    public var site: String {
        guard let host = URL(string: url)?.host() else { return url }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// The title, or the site when there's none.
    public var shownTitle: String { title.isEmpty ? site : title }

    /// How much of a page's text is kept. An extracted page runs to 15,000 characters, and every
    /// step is kept in the offline cache; the card shows a passage, not the page.
    static let excerptLimit = 1200

    /// The pages a tool call found or read, from its arguments (all a reloaded chat has) and, once
    /// it ends live, its result. Hermes's `web_search` returns `{data: {web: [{title, url,
    /// description}]}}`, `web_extract` `{results: [{url, title, content, error}]}`, and
    /// `browser_navigate` takes a `url`.
    static func read(tool: String, args: JSONValue?, result: JSONValue?) -> [WebSource]? {
        let result = result == .null ? nil : result
        var sources: [WebSource] = []
        switch tool {
        case "web_search":
            guard case .array(let rows)? = result?["data"]?["web"] else { return nil }
            sources = rows.compactMap { row in
                source(
                    url: row["url"]?.stringValue, title: row["title"]?.stringValue,
                    excerpt: row["description"]?.stringValue)
            }
        case "web_extract":
            if case .array(let rows)? = result?["results"] {
                sources = rows.compactMap { row in
                    // A page it couldn't read wasn't read.
                    if let error = row["error"]?.stringValue, !error.isEmpty { return nil }
                    return source(
                        url: row["url"]?.stringValue, title: row["title"]?.stringValue,
                        excerpt: row["content"]?.stringValue)
                }
            } else if result == nil, case .array(let urls)? = args?["urls"] {
                // Only before it ends, or in history: a result says which pages it really read.
                sources = urls.compactMap {
                    source(url: $0.stringValue ?? $0["url"]?.stringValue, title: nil, excerpt: nil)
                }
            }
        case "browser_navigate":
            let url = result?["url"]?.stringValue ?? args?["url"]?.stringValue
            if let page = source(url: url, title: result?["title"]?.stringValue, excerpt: nil) {
                sources = [page]
            }
        default:
            return nil
        }
        return sources.isEmpty ? nil : sources
    }

    private static func source(url: String?, title: String?, excerpt: String?) -> WebSource? {
        guard let url = url?.trimmingCharacters(in: .whitespacesAndNewlines),
            let parsed = URL(string: url), ["http", "https"].contains(parsed.scheme?.lowercased() ?? "")
        else { return nil }
        return WebSource(
            url: url, title: title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
            excerpt: excerpt.flatMap(kept))
    }

    /// A passage of `text` short enough to keep, cut at a word.
    static func kept(_ text: String) -> String? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        guard text.count > excerptLimit else { return text }
        var cut = text.prefix(excerptLimit)
        if let space = cut.lastIndex(where: \.isWhitespace) { cut = cut[..<space] }
        return String(cut) + "…"
    }

    /// The sources of a turn's steps, each page once, in the order the Bot met them. A page it
    /// read keeps what it read over the search result that led to it.
    public static func merged(_ steps: [ToolStep]) -> [WebSource] {
        var order: [String] = []
        var byURL: [String: WebSource] = [:]
        for source in steps.flatMap({ $0.sources ?? [] }) {
            guard var known = byURL[source.url] else {
                order.append(source.url)
                byURL[source.url] = source
                continue
            }
            if !source.title.isEmpty { known.title = source.title }
            if let excerpt = source.excerpt, excerpt.count > (known.excerpt?.count ?? 0) { known.excerpt = excerpt }
            byURL[source.url] = known
        }
        return order.compactMap { byURL[$0] }
    }
}

extension ToolStep {
    /// Keeps the pages this call found or read (`WebSource.read`). A result replaces what the
    /// arguments alone said, even when it read none: a page that answered 404 isn't a source.
    mutating func readSources(args: JSONValue?, result: JSONValue? = nil) {
        let found = WebSource.read(tool: name, args: args, result: result)
        if found != nil || (result != nil && result != .null) { sources = found }
    }
}

extension ThreadState {
    /// The web pages behind the reply at `index`, when it's the last reply of its turn: what the
    /// turn's searches found and the pages it read. Empty for the rest. Looks only through the
    /// reply's own turn, so asking for every row stays as cheap as the chat is long.
    public static func sources(in items: [TranscriptItem], replyAt index: Int) -> [WebSource] {
        guard items.indices.contains(index), case .assistant = items[index].content else { return [] }
        var steps: [ToolStep] = []
        var after = index + 1
        while after < items.count, !items[after].startsSourcesTurn {
            switch items[after].content {
            // A later reply in the same turn shows them.
            case .assistant: return []
            case .activity(let more): steps += more
            default: break
            }
            after += 1
        }
        var before = index - 1
        while before >= 0, !items[before].startsSourcesTurn {
            if case .activity(let more) = items[before].content { steps = more + steps }
            before -= 1
        }
        guard steps.contains(where: { $0.sources != nil }) else { return [] }
        return WebSource.merged(steps)
    }
}

extension TranscriptItem {
    /// Something that starts a turn of the Bot's: your message, another Bot's, or their answers.
    fileprivate var startsSourcesTurn: Bool {
        switch content {
        case .user, .botMessage, .botAnswer, .routine: true
        default: false
        }
    }
}
