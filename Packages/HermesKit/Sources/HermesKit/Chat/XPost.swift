import Foundation

/// A post on X that a reply links to, as X's own embedded posts read it: who wrote it, its words,
/// its pictures, and how many replies and likes it has. The device asks X itself, as it fetches
/// other pages' previews (decisions.md › Rich replies).
public struct XPost: Equatable, Sendable {
    public struct Author: Equatable, Sendable {
        public let name: String
        public let handle: String
        public let picture: URL?
        public let isVerified: Bool

        public init(name: String, handle: String, picture: URL? = nil, isVerified: Bool = false) {
            self.name = name
            self.handle = handle
            self.picture = picture
            self.isVerified = isVerified
        }
    }

    /// A photo, or a video's or GIF's still.
    public struct Media: Equatable, Sendable {
        public let url: URL
        public let width: Int
        public let height: Int
        public let isVideo: Bool

        public init(url: URL, width: Int, height: Int, isVideo: Bool = false) {
            self.url = url
            self.width = width
            self.height = height
            self.isVideo = isVideo
        }
    }

    public let id: String
    public let author: Author
    /// Its words as X shows them: the reply's leading @names and the pictures' links left out,
    /// and shortened links written out as X writes them.
    public let text: String
    public let created: Date?
    public let replies: Int?
    public let likes: Int?
    public let media: [Media]

    public init(
        id: String, author: Author, text: String, created: Date? = nil, replies: Int? = nil, likes: Int? = nil,
        media: [Media] = []
    ) {
        self.id = id
        self.author = author
        self.text = text
        self.created = created
        self.replies = replies
        self.likes = likes
        self.media = media
    }

    /// The post an address points to: `x.com/<name>/status/<id>`, its twitter.com and mobile forms,
    /// and `x.com/i/web/status/<id>`; anything after the ID (`/photo/1`) is the same post.
    public static func id(in url: URL) -> String? {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let host = url.host()?.lowercased() else {
            return nil
        }
        let site = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        guard ["x.com", "twitter.com", "mobile.x.com", "mobile.twitter.com"].contains(site) else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard let status = parts.firstIndex(where: { $0 == "status" || $0 == "statuses" }), (1...2).contains(status),
            status + 1 < parts.count
        else { return nil }
        let id = parts[status + 1]
        guard (1...20).contains(id.count), id.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return id
    }
}

// MARK: - X's embed data

extension XPost {
    /// What X's embedded posts read (its embed script, and react-tweet after it), with no sign-in.
    /// Not a documented API: if X changes it, the link shows as other pages do.
    static func request(for id: String, language: String) -> URLRequest {
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = "cdn.syndication.twimg.com"
        parts.path = "/tweet-result"
        parts.queryItems = [
            URLQueryItem(name: "id", value: id),
            URLQueryItem(name: "lang", value: language),
            URLQueryItem(name: "token", value: token(for: id)),
        ]
        var request = URLRequest(url: parts.url!, timeoutInterval: 10)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }

    /// The `token` the embed script sends with a post's ID: the ID ÷ 10¹⁵ × π in base 36, without
    /// its zeros or point. X answers some posts only with one, whatever its value, today.
    static func token(for id: String) -> String {
        guard let number = Double(id) else { return "0" }
        let value = number / 1e15 * Double.pi
        let digits = Array("0123456789abcdefghijklmnopqrstuvwxyz")
        var whole = value.rounded(.towardZero)
        var fraction = value - whole
        var text = ""
        repeat {
            text.insert(digits[Int(whole.truncatingRemainder(dividingBy: 36))], at: text.startIndex)
            whole = (whole / 36).rounded(.towardZero)
        } while whole > 0
        // A double holds about eleven base-36 digits after the point.
        for _ in 0..<11 where fraction > 0 {
            fraction *= 36
            let digit = Int(fraction)
            text.append(digits[digit])
            fraction -= Double(digit)
        }
        let token = text.filter { $0 != "0" }
        return token.isEmpty ? "0" : token
    }

    /// The post in X's answer; nil for a deleted, withheld or private post (X's "tombstone"), or
    /// anything else.
    init?(json data: Data) {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        guard let wire = try? decoder.decode(Wire.self, from: data), wire.typename == "Tweet",
            let id = wire.idStr, let user = wire.user, let handle = user.screenName, !handle.isEmpty
        else { return nil }
        let media = (wire.mediaDetails ?? []).compactMap { item -> Media? in
            guard let address = item.mediaUrlHttps, let url = URL(string: address) else { return nil }
            let isVideo = item.type == "video" || item.type == "animated_gif"
            // X's mid size, about 1,200 pixels: a reply shows it at most 420 points wide.
            var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
            parts?.queryItems = [URLQueryItem(name: "name", value: "medium")]
            return Media(
                url: parts?.url ?? url, width: item.originalInfo?.width ?? 0, height: item.originalInfo?.height ?? 0,
                isVideo: isVideo)
        }
        self.init(
            id: id,
            author: Author(
                name: user.name ?? handle, handle: handle, picture: Self.largerPicture(user.profileImageUrlHttps),
                isVerified: user.isBlueVerified == true || user.verified == true || user.verifiedType != nil),
            text: Self.words(wire),
            created: wire.createdAt.flatMap(Self.date),
            replies: wire.conversationCount,
            likes: wire.favoriteCount,
            media: media)
    }

    /// X names the 48-pixel picture; the same address with `_200x200` is sharp on any screen.
    static func largerPicture(_ address: String?) -> URL? {
        guard let address else { return nil }
        return URL(string: address.replacingOccurrences(of: "_normal.", with: "_200x200."))
    }

    static func words(_ wire: Wire) -> String {
        var scalars = Array((wire.text ?? "").unicodeScalars)
        // In code points: what X shows, without a reply's leading @names or a picture's link.
        if let range = wire.displayTextRange, range.count == 2, range[0] >= 0, range[0] <= range[1],
            range[1] <= scalars.count
        {
            scalars = Array(scalars[range[0]..<range[1]])
        }
        var text = String(String.UnicodeScalarView(scalars))
        for link in wire.entities?.urls ?? [] {
            text = text.replacingOccurrences(of: link.url, with: link.displayUrl ?? link.expandedUrl ?? link.url)
        }
        for link in wire.entities?.media ?? [] {
            text = text.replacingOccurrences(of: link.url, with: "")
        }
        // X escapes these three, as HTML.
        text = text.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&amp;", with: "&")
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func date(_ text: String) -> Date? {
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = format.date(from: text) { return date }
        format.formatOptions = [.withInternetDateTime]
        return format.date(from: text)
    }

    struct Wire: Decodable {
        let typename: String?
        let idStr: String?
        let text: String?
        let createdAt: String?
        let favoriteCount: Int?
        let conversationCount: Int?
        let displayTextRange: [Int]?
        let entities: Entities?
        let user: User?
        let mediaDetails: [MediaDetail]?

        enum CodingKeys: String, CodingKey {
            case typename = "__typename"
            case idStr, text, createdAt, favoriteCount, conversationCount, displayTextRange, entities, user
            case mediaDetails
        }

        struct Entities: Decodable {
            let urls: [Link]?
            let media: [Link]?
        }

        struct Link: Decodable {
            let url: String
            let displayUrl: String?
            let expandedUrl: String?
        }

        struct User: Decodable {
            let name: String?
            let screenName: String?
            let profileImageUrlHttps: String?
            let isBlueVerified: Bool?
            let verified: Bool?
            /// A business's or government's check.
            let verifiedType: String?
        }

        struct MediaDetail: Decodable {
            let type: String?
            let mediaUrlHttps: String?
            let originalInfo: Size?
        }

        struct Size: Decodable {
            let width: Int?
            let height: Int?
        }
    }
}

// MARK: - Store

/// Posts as X last answered, each asked once while the app runs. One that couldn't be read isn't
/// kept, so it's asked again when its card next shows.
@MainActor
public final class XPostStore {
    public static let shared = XPostStore()

    private let http: HTTPTransport
    private let language: String
    private var kept: [String: XPost] = [:]
    private var order: [String] = []
    private var loading: [String: Task<XPost?, Never>] = [:]

    /// Enough for a long chat's posts without growing for ever.
    static let limit = 100

    public init(
        http: HTTPTransport = URLSession.shared,
        language: String = Locale.current.language.languageCode?.identifier ?? "en"
    ) {
        self.http = http
        self.language = language
    }

    /// The post, if it was read already: a card scrolled back draws it at once.
    public func kept(_ id: String) -> XPost? { kept[id] }

    public func post(_ id: String) async -> XPost? {
        if let post = kept[id] { return post }
        let http = http
        let request = XPost.request(for: id, language: language)
        let task =
            loading[id]
            ?? Task { () -> XPost? in
                guard let (data, response) = try? await http.send(request), response.statusCode == 200 else {
                    return nil
                }
                return XPost(json: data)
            }
        loading[id] = task
        let post = await task.value
        loading[id] = nil
        if let post { keep(post) }
        return post
    }

    private func keep(_ post: XPost) {
        if kept.updateValue(post, forKey: post.id) == nil { order.append(post.id) }
        while order.count > Self.limit { kept[order.removeFirst()] = nil }
    }
}
