import Foundation
import Testing

@testable import HermesKit

@MainActor
struct XPostTests {
    /// A reply with a link and a photo, shaped as X's embed data answers (trimmed).
    private let reply = #"""
        {"__typename":"Tweet","lang":"en","favorite_count":1204,"conversation_count":38,
        "created_at":"2026-12-15T15:02:11.000Z","display_text_range":[14,87],
        "entities":{"urls":[{"url":"https://t.co/abc123","display_url":"example.com/notes","expanded_url":"https://example.com/notes"}],
        "media":[{"url":"https://t.co/pic999","display_url":"pic.x.com/pic999"}]},
        "id_str":"1868000000000000001",
        "text":"@someone_else Is there no way to share these &amp; keep them apart? https://t.co/abc123 https://t.co/pic999",
        "user":{"name":"Sample Person","screen_name":"sampleperson","is_blue_verified":true,"verified":false,
        "profile_image_url_https":"https://pbs.twimg.com/profile_images/1/abc_normal.jpg"},
        "mediaDetails":[{"type":"photo","media_url_https":"https://pbs.twimg.com/media/Photo1.jpg",
        "original_info":{"width":1920,"height":1080}},
        {"type":"video","media_url_https":"https://pbs.twimg.com/ext_tw_video_thumb/2/pu/img/Still.jpg",
        "original_info":{"width":720,"height":1280}}]}
        """#

    @Test func findsThePostInItsAddresses() {
        let posts = [
            "https://x.com/sampleperson/status/1868000000000000001",
            "https://twitter.com/sampleperson/status/1868000000000000001?s=20",
            "https://www.x.com/sampleperson/status/1868000000000000001/photo/1",
            "https://mobile.twitter.com/sampleperson/statuses/1868000000000000001",
            "https://x.com/i/web/status/1868000000000000001",
        ]
        for address in posts {
            #expect(XPost.id(in: URL(string: address)!) == "1868000000000000001", "\(address)")
        }
        let others = [
            "https://x.com/sampleperson", "https://x.com/home", "https://x.com/sampleperson/status/",
            "https://x.com/sampleperson/status/12ab", "https://example.com/sampleperson/status/1868",
            "https://x.com/a/b/c/status/1868", "ftp://x.com/sampleperson/status/1868",
        ]
        for address in others {
            #expect(XPost.id(in: URL(string: address)!) == nil, "\(address)")
        }
    }

    @Test func readsAPostAsXShowsIt() throws {
        let post = try #require(XPost(json: Data(reply.utf8)))
        #expect(post.id == "1868000000000000001")
        #expect(post.author.name == "Sample Person")
        #expect(post.author.handle == "sampleperson")
        #expect(post.author.isVerified)
        #expect(post.author.picture?.absoluteString == "https://pbs.twimg.com/profile_images/1/abc_200x200.jpg")
        // The leading @name and the photo's link left out, the link written out, `&amp;` read.
        #expect(post.text == "Is there no way to share these & keep them apart? example.com/notes")
        #expect(post.replies == 38)
        #expect(post.likes == 1204)
        #expect(post.created == Date(timeIntervalSince1970: 1_797_346_931))
        #expect(post.media.count == 2)
        #expect(post.media[0].url.absoluteString == "https://pbs.twimg.com/media/Photo1.jpg?name=medium")
        #expect(post.media[0].width == 1920 && post.media[0].height == 1080 && !post.media[0].isVideo)
        #expect(post.media[1].isVideo)
    }

    @Test func aDeletedOrPrivatePostIsNone() {
        #expect(XPost(json: Data(#"{"__typename":"TweetTombstone","tombstone":{"text":{"text":"Gone"}}}"#.utf8)) == nil)
        #expect(XPost(json: Data("{}".utf8)) == nil)
        #expect(XPost(json: Data("<html></html>".utf8)) == nil)
    }

    @Test func asksAsTheEmbedDoes() throws {
        let request = XPost.request(for: "440322224407314432", language: "de")
        let parts = try #require(request.url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) })
        #expect(parts.host == "cdn.syndication.twimg.com")
        #expect(parts.path == "/tweet-result")
        let query = Dictionary(uniqueKeysWithValues: (parts.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        #expect(query["id"] == "440322224407314432")
        #expect(query["lang"] == "de")
        // The embed script's own token for this post is "12fb9qdo78ad"; X doesn't check its end.
        #expect(query["token"]?.hasPrefix("12fb9qdo7") == true)
        #expect(query["token"]?.contains("0") == false)
    }

    @Test func asksOnceAndKeepsWhatItRead() async {
        let http = ScriptedHTTP { _ in (200, reply) }
        let store = XPostStore(http: http, language: "en")
        #expect(store.kept("1868000000000000001") == nil)
        let first = await store.post("1868000000000000001")
        let again = await store.post("1868000000000000001")
        #expect(first?.author.handle == "sampleperson")
        #expect(again == first)
        #expect(store.kept("1868000000000000001") == first)
        #expect(http.requests.count == 1)
    }

    @Test func aPostXWouldNotGiveIsAskedAgainLater() async {
        let http = ScriptedHTTP { _ in (404, "") }
        let store = XPostStore(http: http, language: "en")
        #expect(await store.post("1") == nil)
        #expect(await store.post("1") == nil)
        #expect(http.requests.count == 2)
    }
}
