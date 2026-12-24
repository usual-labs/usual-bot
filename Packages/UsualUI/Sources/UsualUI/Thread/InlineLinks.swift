import Foundation
import HermesKit

/// How a link in a reply's words reads: a small icon for its kind, then a short label ("#128",
/// "DOC-42", "docs.example.com/write"). A pull request's state comes later, from
/// `TrackedLinkStore`, and only colours the icon. Nothing is fetched for a page.
///
/// Platform-free, but drawn only on the Mac for now (`RichText`); the iPhone keeps the address
/// and the chips under the reply until it draws these too.
struct InlineLink: Equatable {
    enum Kind: Equatable {
        case pullRequest
        /// A GitHub issue: Hermes has no route that looks one up, so its state isn't known.
        case issue
        case linearIssue
        case page
    }

    let kind: Kind
    /// What the reply shows after the icon.
    let label: String
    /// What to ask the Bot's Hermes about, if anything.
    let tracked: TrackedLink?

    /// Past this many characters a page's label is cut in its middle.
    static let longest = 28

    /// How `url`, written as `written` in the reply, reads; nil for a link that keeps its words
    /// and gets no icon: mail, `usualbot://`, a file path, anything but a web address.
    static func make(url: URL, written: String) -> InlineLink? {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
            let host = url.host(percentEncoded: false)?.lowercased(), !host.isEmpty
        else { return nil }
        let tracked = TrackedLink(url: url)
        let kind: Kind
        var short: String
        switch tracked {
        case .pullRequest(_, _, let number)?:
            kind = .pullRequest
            short = "#\(number)"
        case .linearIssue?:
            kind = .linearIssue
            short = tracked?.label ?? ""
        case nil:
            if let number = issueNumber(url, host: host) {
                kind = .issue
                short = "#\(number)"
            } else {
                kind = .page
                // An international name reads as written, not as its encoded `xn--` form.
                let written = host.hasPrefix("xn--") || host.contains(".xn--") ? writtenHost(written) : nil
                short = pageLabel(url, host: written ?? host)
            }
        }
        // Markdown words ("the search dashboard") are kept; only the address itself is shortened.
        let label = isAddress(written, of: url) ? short : written
        return InlineLink(kind: kind, label: label, tracked: tracked)
    }

    /// The host as the reply wrote it, lowercased: between the scheme and the path.
    private static func writtenHost(_ written: String) -> String? {
        var rest = Substring(written)
        if let scheme = rest.range(of: "://") { rest = rest[scheme.upperBound...] }
        let host = rest.prefix { !"/?#:@".contains($0) }.lowercased()
        return host.isEmpty || host.contains(" ") ? nil : host
    }

    /// `github.com/<owner>/<repo>/issues/<n>`, as `TrackedLink` reads a pull request's.
    private static func issueNumber(_ url: URL, host: String) -> Int? {
        guard host == "github.com" || host == "www.github.com", url.port == nil, url.user == nil else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count >= 4, parts[2] == "issues", parts[3].first != "0",
            (1...10).contains(parts[3].count), parts[3].allSatisfy({ $0.isASCII && $0.isNumber })
        else { return nil }
        return Int(parts[3])
    }

    /// The host without `www.`, then the path when every part of it is a word; the host alone for
    /// a path with an id, a file name or a query. A fragment (`#limits`) is left off either way.
    static func pageLabel(_ url: URL, host: String) -> String {
        let host = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        let parts = url.pathComponents.filter { $0 != "/" }
        let full =
            url.query(percentEncoded: true) == nil && !parts.isEmpty && parts.allSatisfy(isWord)
            ? host + "/" + parts.joined(separator: "/") : host
        return cut(full)
    }

    /// A word, for a page's path: letters, with `-` or `_` between them and at most two digits
    /// ("write", "getting-started", "v2"). Not a number ("2024"), not an id or a hash ("8f3a2c",
    /// letters a–f with a digit), and not a file name ("index.html").
    static func isWord(_ part: String) -> Bool {
        guard part.contains(where: \.isLetter),
            part.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" })
        else { return false }
        let digits = part.filter(\.isNumber).count
        let hex = part.allSatisfy { $0.isHexDigit || $0 == "-" }
        return digits <= 2 && !(hex && digits > 0)
    }

    /// The first 13 characters, "…", then the last 14, for a label longer than `longest`.
    static func cut(_ label: String) -> String {
        guard label.count > longest else { return label }
        return String(label.prefix(13)) + "…" + String(label.suffix(14))
    }

    /// `label` with a zero-width space after each `/`, `.`, `-`, `?`, `&` and `=` inside it: the
    /// only places a narrow column may break it.
    static func breakable(_ label: String) -> String {
        var result = ""
        for (index, character) in zip(label.indices, label) {
            result.append(character)
            if "/.-?&=".contains(character), label.index(after: index) != label.endIndex { result.append("\u{200B}") }
        }
        return result
    }

    /// Whether the label leaves out where the link goes, so its card says it: a pull request's
    /// or issue's number, an address cut short or words of the reply's own. An address shown
    /// whole needs no card.
    func hidesAddress(of url: URL) -> Bool {
        guard kind == .page else { return true }
        var host = url.host(percentEncoded: false)?.lowercased() ?? ""
        if host.hasPrefix("www.") { host.removeFirst(4) }
        var path = url.path(percentEncoded: false)
        while path.hasSuffix("/") { path.removeLast() }
        return label != host + path || url.query(percentEncoded: true) != nil || url.fragment != nil
    }

    /// Whether the reply wrote the address itself, with or without its scheme or a closing
    /// slash, rather than words of its own.
    private static func isAddress(_ written: String, of url: URL) -> Bool {
        func bare(_ text: String) -> String {
            var text = text.lowercased()
            for prefix in ["https://", "http://"] where text.hasPrefix(prefix) { text.removeFirst(prefix.count) }
            while text.hasSuffix("/") { text.removeLast() }
            return text
        }
        let written = written.trimmingCharacters(in: .whitespaces)
        guard !written.isEmpty, !written.contains(" ") else { return false }
        let address = bare(url.absoluteString)
        // Read as an address too, so a written "bücher.example" matches its encoded form.
        let read = URL(string: written.contains("://") ? written : "http://" + written).map { bare($0.absoluteString) }
        return [bare(written), read].contains { $0 == address || $0.map { "www." + $0 } == address }
    }

    /// The pull requests and issues `text` links to, in order, each once, at most `limit`: what a
    /// text view asks the Bot's Hermes about.
    static func tracked(in text: AttributedString, into found: inout [TrackedLink], limit: Int) {
        for (link, _) in text.runs[\.link] {
            guard found.count < limit, let link, let tracked = TrackedLink(url: link), !found.contains(tracked)
            else { continue }
            found.append(tracked)
        }
    }

    /// At most this many lookups for one text's links.
    static let lookups = 6
}
