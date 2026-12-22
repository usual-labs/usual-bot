import HermesKit
import SwiftUI

/// A post on X a reply links to: who wrote it, its words, its first picture, and its replies and
/// likes, as X's own embeds show them (`XPostStore`). Until X answers it shows as a small card with
/// the post's address; where X won't say (a deleted or private post, or X changed what it answers)
/// there's no card, and the link shows only in the reply's words.
struct XPostCard: View {
    let url: URL
    let id: String

    @Environment(\.media) private var media
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.openURL) private var openURL
    @State private var post: XPost?
    @State private var failed = false

    private var isDemo: Bool { media?.isDemo == true }

    var body: some View {
        Group {
            if let post = post ?? (isDemo ? nil : XPostStore.shared.kept(id)) {
                card(post)
            } else if !failed {
                waiting
            }
        }
        // Tried again when the connection comes back.
        .task(id: TaskKey(id: id, isOnline: isOnline)) {
            guard post == nil else { return }
            let found = isDemo ? DemoXPosts.post(id) : await XPostStore.shared.post(id)
            post = found
            // Offline it keeps waiting, so it's asked again when the connection comes back:
            // nothing in its place would never ask.
            failed = found == nil && isOnline
        }
    }

    private func card(_ post: XPost) -> some View {
        Button {
            openURL(url)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    XPostAvatar(author: post.author)
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 4) {
                            Text(verbatim: post.author.name)
                                .scaledFont(size: 14, weight: .semibold)
                                .foregroundStyle(Theme.ink)
                                .lineLimit(1)
                            if post.author.isVerified {
                                Image(systemName: "checkmark.seal.fill")
                                    .scaledFont(size: 12.5)
                                    .foregroundStyle(XPostCard.checkBlue)
                            }
                        }
                        Text(verbatim: Self.byline(post, now: .now))
                            .scaledFont(size: 12.5)
                            .foregroundStyle(Theme.secondaryInk)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    XMark()
                }
                if !post.text.isEmpty {
                    Text(verbatim: post.text)
                        .scaledFont(size: 14.5)
                        .foregroundStyle(Theme.ink)
                        .multilineTextAlignment(.leading)
                        .lineLimit(12)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let first = post.media.first {
                    XPostMedia(media: first, more: post.media.count - 1)
                }
                if post.replies != nil || post.likes != nil {
                    HStack(spacing: 18) {
                        if let replies = post.replies { count(replies, symbol: "bubble.left") }
                        if let likes = post.likes { count(likes, symbol: "heart") }
                    }
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                }
            }
            .padding(12)
            .frame(maxWidth: 420, alignment: .leading)
            .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.border))
            .contentShape(RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(.clickable(.plain))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(Self.spoken(post, now: .now)))
        .accessibilityHint(Text("Opens the post on X"))
        .accessibilityAddTraits(.isLink)
    }

    private func count(_ value: Int, symbol: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: symbol)
            Text(value, format: .number.notation(.compactName))
        }
    }

    /// The post's address until X answers.
    private var waiting: some View {
        Button {
            openURL(url)
        } label: {
            HStack(spacing: 10) {
                XMark()
                    .frame(width: 36, height: 36)
                    .background(Theme.border.opacity(0.5), in: RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Post on X")
                        .scaledFont(size: 13, weight: .medium)
                        .foregroundStyle(Theme.ink)
                    Text(verbatim: url.absoluteString)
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
        .accessibilityLabel(Text("Post on X"))
        .accessibilityHint(Text("Opens the post on X"))
        .accessibilityAddTraits(.isLink)
    }

    /// X's own blue, for its check mark.
    static let checkBlue = Color(red: 29 / 255, green: 155 / 255, blue: 240 / 255)

    /// "@name · 2h", as X writes it under a name.
    static func byline(_ post: XPost, now: Date) -> String {
        guard let created = post.created else { return "@\(post.author.handle)" }
        return "@\(post.author.handle) · \(age(of: created, now: now))"
    }

    /// "5m ago" or "2h ago" within a day, "Dec 3" this year, "Mar 21, 2006" before.
    static func age(of date: Date, now: Date, calendar: Calendar = .current) -> String {
        if now.timeIntervalSince(date) < 24 * 60 * 60 {
            let format = RelativeDateTimeFormatter()
            format.unitsStyle = .abbreviated
            format.calendar = calendar
            if let locale = calendar.locale { format.locale = locale }
            return format.localizedString(for: min(date, now), relativeTo: now)
        }
        var style = Date.FormatStyle.dateTime.month(.abbreviated).day()
        if !calendar.isDate(date, equalTo: now, toGranularity: .year) { style = style.year() }
        if let locale = calendar.locale { style = style.locale(locale) }
        style.calendar = calendar
        style.timeZone = calendar.timeZone
        return date.formatted(style)
    }

    /// What VoiceOver reads: who, when, the words, then the counts.
    static func spoken(_ post: XPost, now: Date) -> String {
        var parts = [String(localized: "Post on X by \(post.author.name), @\(post.author.handle)")]
        if let created = post.created { parts.append(age(of: created, now: now)) }
        if !post.text.isEmpty { parts.append(post.text) }
        if let first = post.media.first {
            parts.append(first.isVideo ? String(localized: "Video") : String(localized: "Picture"))
        }
        if let replies = post.replies { parts.append(String(localized: "\(replies) replies")) }
        if let likes = post.likes { parts.append(String(localized: "\(likes) likes")) }
        return parts.joined(separator: ", ")
    }

    private struct TaskKey: Equatable {
        let id: String
        let isOnline: Bool
    }
}

/// X's letter, drawn as text: the app carries no X artwork.
private struct XMark: View {
    var body: some View {
        Text(verbatim: "𝕏")
            .scaledFont(size: 15, weight: .semibold)
            .foregroundStyle(Theme.secondaryInk)
            .accessibilityHidden(true)
    }
}

/// The author's picture, or their initial while it loads or where there's none.
private struct XPostAvatar: View {
    let author: XPost.Author

    var body: some View {
        ZStack {
            Circle().fill(Theme.selection)
            Text(verbatim: String(author.name.prefix(1)).uppercased())
                .scaledFont(size: 16, weight: .semibold)
                .foregroundStyle(Theme.secondaryInk)
            if let picture = author.picture {
                XPicture(url: picture, maxPixels: 200)
            }
        }
        .zoomedFrame(width: 40, height: 40)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
}

/// The post's first picture, or a video's still with a play mark, in its own shape within limits.
private struct XPostMedia: View {
    let media: XPost.Media
    /// How many more the post has.
    let more: Int

    var body: some View {
        let ratio = media.width > 0 && media.height > 0 ? CGFloat(media.width) / CGFloat(media.height) : 16 / 9
        Color.clear
            .aspectRatio(min(max(ratio, 0.8), 2), contentMode: .fit)
            .frame(maxWidth: .infinity)
            .overlay { XPicture(url: media.url, maxPixels: 1000) }
            .overlay {
                if media.isVideo {
                    Image(systemName: "play.fill")
                        .scaledFont(size: 18)
                        .foregroundStyle(.white)
                        .padding(14)
                        .background(.black.opacity(0.55), in: Circle())
                }
            }
            .overlay(alignment: .bottomTrailing) {
                if more > 0 {
                    Text(verbatim: "+\(more)")
                        .scaledFont(size: 12, weight: .semibold)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(.black.opacity(0.55), in: Capsule())
                        .padding(8)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.border))
            .accessibilityHidden(true)
    }
}

/// A picture from X's servers, decoded away from the main thread and kept as a reply's images are.
private struct XPicture: View {
    let url: URL
    let maxPixels: Int
    @State private var image: Image?

    private var key: String { DecodedImages.key(.web(url), profile: nil, maxPixels: maxPixels) }

    var body: some View {
        ZStack {
            if let image = image ?? DecodedImages.shared.entry(key)?.image {
                image.resizable().interpolation(.high).scaledToFill()
            } else {
                Theme.selection
            }
        }
        .task(id: url) {
            let key = key
            guard DecodedImages.shared.entry(key) == nil,
                let data = try? await MediaLoading.data(.web(url), store: nil, profile: nil),
                let decoded = await MediaLoading.decodedAway(data, maxPixels: maxPixels)
            else { return }
            DecodedImages.shared.keep(.init(data: data, image: decoded.image, pixels: decoded.pixels), as: key)
            image = decoded.image
        }
    }
}

/// The demo's post: it asks X nothing, so its link shows a made-up one.
/// Its address is in Atlas's reply (`DemoRichReplies.postURL`).
enum DemoXPosts {
    static func post(_ id: String) -> XPost? {
        guard id == "1868000000000000001" else { return nil }
        return XPost(
            id: id, author: XPost.Author(name: "Juno Park", handle: "junopark_demo", isVerified: true),
            text: "We moved our docs search to hybrid ranking last month. Fewer \"no results\" pages, and the slow "
                + "queries fall back on their own. Happy to share our settings.",
            created: .now.addingTimeInterval(-2 * 60 * 60), replies: 14, likes: 238)
    }
}
