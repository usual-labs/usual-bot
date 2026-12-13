import Foundation
import HermesKit
import Testing

@testable import UsualUI

/// Which of a reply's links get a state chip and which a page card.
@MainActor
struct TrackedLinkRowTests {
    @Test func splitsPullRequestsAndIssuesFromPages() {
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
        #expect(found.pages.map(\.absoluteString) == ["https://docs.example.com/search"])
    }

    @Test func keepsAtMostSixChips() {
        let pulls = (1...8).map { "https://github.com/acme/web/pull/\($0)" }.joined(separator: " ")
        let found = LinkPreviewRow.found(in: "\(pulls) and https://docs.example.com/a")
        #expect(found.tracked.count == LinkPreviewRow.chipLimit)
        #expect(found.pages.map(\.absoluteString) == ["https://docs.example.com/a"])
    }

    @Test func saysTheStateToVoiceOver() {
        let status = TrackedLinkStatus(state: .merged, name: "Merged", title: "Add search")
        #expect(
            TrackedLinkChip.spoken(.pullRequest(owner: "acme", repo: "web", number: 12), status)
                == "Pull request 12, Merged: Add search")
        #expect(TrackedLinkChip.spoken(.linearIssue(workspace: "acme", identifier: "ENG-4"), nil) == "ENG-4")
    }
}
