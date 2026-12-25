import Foundation
import HermesKit
import Testing

@testable import UsualUI

/// Which of a reply's links get a state chip or a post's card, and which only stay links.
@MainActor
struct TrackedLinkRowTests {
    @Test func pullRequestsAndIssuesGetChipsAndPagesNothing() {
        let reply = """
            Merged in https://github.com/acme/web/pull/12, see [the issue](https://linear.app/acme/issue/ENG-4) \
            and [the docs](https://docs.example.com/search). Again: https://github.com/acme/web/pull/12/files.
            """
        let found = LinkPreviewRow.found(in: reply)
        #expect(
            found.tracked.map(\.link) == [
                .pullRequest(owner: "acme", repo: "web", number: 12),
                .linearIssue(workspace: "acme", identifier: "ENG-4"),
            ])
        #expect(found.posts.isEmpty)
    }

    @Test func keepsAtMostSixChips() {
        let pulls = (1...8).map { "https://github.com/acme/web/pull/\($0)" }.joined(separator: " ")
        let found = LinkPreviewRow.found(in: "\(pulls) and https://docs.example.com/a")
        #expect(found.tracked.count == LinkPreviewRow.chipLimit)
        #expect(found.posts.isEmpty)
    }

    @Test func aReplyWithOnlyPagesDrawsNoRow() {
        let found = LinkPreviewRow.found(
            in: "See [the docs](https://docs.example.com/search) and https://hermes.example.com today")
        #expect(found.parts(showingPosts: true).isEmpty)
    }

    #if os(macOS)
        /// On the Mac a pull request's state is in its link's icon: only the post's card is left.
        @Test func theMacDrawsPostsButNoChips() {
            let found = LinkPreviewRow.found(
                in: "See https://x.com/someone/status/1868000000000000001 and https://github.com/acme/web/pull/12 "
                    + "and https://linear.app/acme/issue/ENG-4 today")
            #expect(found.tracked.count == 2)
            let post = URL(string: "https://x.com/someone/status/1868000000000000001")!
            #expect(found.parts(showingPosts: true) == [.post(post, id: "1868000000000000001")])
            #expect(found.parts(showingPosts: false).isEmpty)
        }
    #endif

    /// A pull request's state is in its link's icon on every platform: only the post's card is left.
    @Test func chipsAreNotOfferedOnAnyPlatform() {
        let found = LinkPreviewRow.found(
            in: "See https://x.com/someone/status/1868000000000000001 and https://github.com/acme/web/pull/12 "
                + "and https://linear.app/acme/issue/ENG-4 today")
        let post = URL(string: "https://x.com/someone/status/1868000000000000001")!
        #expect(found.parts(showingPosts: true) == [.post(post, id: "1868000000000000001")])
        #expect(found.parts(showingPosts: false).isEmpty)
    }

    /// The iPhone's row, run wherever the tests run.
    @Test func chipsComeBeforeAPostsCard() {
        let found = LinkPreviewRow.found(
            in: "See https://x.com/someone/status/1868000000000000001 then https://docs.example.com/a "
                + "and https://github.com/acme/web/pull/12 today")
        let chip = LinkPreviewRow.Tracked(
            url: URL(string: "https://github.com/acme/web/pull/12")!,
            link: .pullRequest(owner: "acme", repo: "web", number: 12))
        let post = URL(string: "https://x.com/someone/status/1868000000000000001")!
        #expect(
            found.parts(showingPosts: true, chips: true) == [.chips([chip]), .post(post, id: "1868000000000000001")])
        // The switch in Settings › General hides the post, not the chip.
        #expect(found.parts(showingPosts: false, chips: true) == [.chips([chip])])
    }

    @Test func saysTheStateToVoiceOver() {
        let status = TrackedLinkStatus(state: .merged, name: "Merged", title: "Add search")
        #expect(
            TrackedLinkChip.spoken(.pullRequest(owner: "acme", repo: "web", number: 12), status)
                == "Pull request 12, Merged: Add search")
        #expect(TrackedLinkChip.spoken(.linearIssue(workspace: "acme", identifier: "ENG-4"), nil) == "ENG-4")
    }
}
