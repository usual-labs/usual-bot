import Foundation
import Testing

@testable import HermesKit

/// GitHub pull-request and Linear issue links, and Hermes 1.0's answers for them
/// (`hermes_cli/github_pr_preview.py`, `hermes_cli/linear_issue_preview.py` at v1.0.0).
@MainActor
struct TrackedLinkTests {
    private func link(_ text: String) -> TrackedLink? {
        URL(string: text).flatMap(TrackedLink.init(url:))
    }

    @Test func recognisesPullRequests() {
        #expect(link("https://github.com/acme/web/pull/123") == .pullRequest(owner: "acme", repo: "web", number: 123))
        #expect(
            link("http://www.github.com/a-b/x.y_z/pull/7/files#r1")
                == .pullRequest(owner: "a-b", repo: "x.y_z", number: 7))
        #expect(link("https://github.com/acme/web/pull/123/")?.label == "PR #123")
    }

    @Test func refusesWhatIsNotAPullRequest() {
        for text in [
            "https://github.com/acme/web/issues/123",
            "https://github.com/acme/web/pull/0123",
            "https://github.com/acme/web/pull/0",
            "https://github.com/acme/web/pull/99999999999",
            "https://github.com/-acme/web/pull/1",
            "https://github.com/ac--me/web/pull/1",
            "https://github.com/acme/../pull/1",
            "https://github.com/acme/web/pull/",
            "https://gist.github.com/acme/web/pull/1",
            "https://github.com:8443/acme/web/pull/1",
            "https://user@github.com/acme/web/pull/1",
            "ftp://github.com/acme/web/pull/1",
        ] {
            #expect(link(text) == nil, "\(text)")
        }
    }

    @Test func recognisesLinearIssues() {
        #expect(
            link("https://linear.app/Acme/issue/eng-42/fix-the-thing")
                == .linearIssue(workspace: "acme", identifier: "ENG-42"))
        #expect(link("https://linear.app/acme/issue/ENG-42#comment-1")?.label == "ENG-42")
    }

    @Test func refusesWhatIsNotALinearIssue() {
        for text in [
            "https://linear.app/acme/project/eng-42",
            "https://linear.app/acme/issue/ENG-042",
            "https://linear.app/acme/issue/42-ENG",
            "https://linear.app/acme/issue/ENGINEERING1-4",
            "https://linear.app/acme/issue/ENG-42/slug/more",
            "https://linear.app/_acme/issue/ENG-42",
            "https://example.com/acme/issue/ENG-42",
        ] {
            #expect(link(text) == nil, "\(text)")
        }
    }

    @Test func asksTheRouteForTheBot() throws {
        let pr = try #require(link("https://github.com/acme/web/pull/5"))
        #expect(pr.path(profile: "my bot") == "/api/git/github-pr?owner=acme&repo=web&number=5&profile=my%20bot")
        let issue = try #require(link("https://linear.app/acme/issue/ENG-42"))
        #expect(issue.path(profile: "default") == "/api/linear/issue?workspace=acme&identifier=ENG-42&profile=default")
    }

    @Test func readsAPullRequestsState() throws {
        let pr = TrackedLink.pullRequest(owner: "acme", repo: "web", number: 5)
        let json = try JSONDecoder().decode(
            JSONValue.self,
            from: Data(
                #"{"owner":"acme","repo":"web","number":5,"title":" Add search ","state":"merged","draft":false,"merged":true}"#
                    .utf8))
        let status = try #require(TrackedLinkStatus(json, for: pr))
        #expect(status.state == .merged)
        #expect(status.title == "Add search")
        #expect(TrackedLinkStatus(["state": "reopened"], for: pr) == nil)
        #expect(TrackedLinkStatus(["state": "started"], for: pr) == nil)
    }

    @Test func readsAnIssuesState() throws {
        let issue = TrackedLink.linearIssue(workspace: "acme", identifier: "ENG-42")
        let json = try JSONDecoder().decode(
            JSONValue.self,
            from: Data(
                ##"{"identifier":"ENG-42","title":"Fix it","stateName":"In Review","stateType":"started","stateColor":"#f2c94c"}"##
                    .utf8))
        let status = try #require(TrackedLinkStatus(json, for: issue))
        #expect(status.state == .started)
        #expect(status.name == "In Review")
        // No name of its own: the kind's.
        #expect(TrackedLinkStatus(["stateType": "completed"], for: issue)?.name == "Done")
        #expect(TrackedLinkStatus(["stateType": "merged"], for: issue) == nil)
    }

    /// What the fake gateway was asked, and what it's like now.
    @MainActor private final class Gateway {
        var asked: [String] = []
        var id = "one"
        var now = Date(timeIntervalSince1970: 0)
        var answer: (String) throws -> JSONValue = { _ in ["state": "open", "title": "T"] }

        func store() -> TrackedLinkStore {
            // Strongly: the store outlives nothing here, and the test holds both.
            TrackedLinkStore(gateway: { self.id }, now: { self.now }) { path in
                self.asked.append(path)
                return try self.answer(self.id)
            }
        }
    }

    private let pr = TrackedLink.pullRequest(owner: "acme", repo: "web", number: 5)

    @Test func keepsAnswersPerGatewayAndBot() async {
        let gateway = Gateway()
        let store = gateway.store()
        #expect(await store.status(of: pr, profile: "default")?.state == .open)
        #expect(await store.status(of: pr, profile: "default")?.state == .open)
        #expect(store.kept(pr, profile: "default")?.state == .open)
        #expect(gateway.asked.count == 1)
        _ = await store.status(of: pr, profile: "forge")
        gateway.id = "two"
        #expect(store.kept(pr, profile: "default") == nil)
        _ = await store.status(of: pr, profile: "default")
        #expect(gateway.asked.count == 3)
    }

    @Test func asksAgainAfterAFewMinutes() async {
        let gateway = Gateway()
        let store = gateway.store()
        _ = await store.status(of: pr, profile: "default")
        gateway.now += TrackedLinkStore.freshFor + 1
        #expect(store.kept(pr, profile: "default") == nil)
        _ = await store.status(of: pr, profile: "default")
        #expect(gateway.asked.count == 2)
    }

    @Test func aFailureShowsThePlainLinkForAWhile() async {
        let gateway = Gateway()
        gateway.answer = { _ in
            throw GatewayError.http(status: 404, message: "pull request not found or not accessible")
        }
        let store = gateway.store()
        #expect(await store.status(of: pr, profile: "default") == nil)
        #expect(await store.status(of: pr, profile: "default") == nil)
        #expect(gateway.asked.count == 1)
        // Another pull request is still asked: the gateway has the route.
        _ = await store.status(of: .pullRequest(owner: "acme", repo: "web", number: 6), profile: "default")
        #expect(gateway.asked.count == 2)
        gateway.now += TrackedLinkStore.failedFor + 1
        _ = await store.status(of: pr, profile: "default")
        #expect(gateway.asked.count == 3)
    }

    @Test func stopsAskingAGatewayWithoutTheRoutes() async {
        let gateway = Gateway()
        gateway.id = "old"
        gateway.answer = { id in
            if id == "old" { throw GatewayError.http(status: 404, message: "Not Found") }
            return ["state": "open"]
        }
        let store = gateway.store()
        _ = await store.status(of: pr, profile: "default")
        _ = await store.status(of: .linearIssue(workspace: "acme", identifier: "ENG-1"), profile: "default")
        #expect(gateway.asked.count == 1)
        gateway.id = "new"
        #expect(await store.status(of: pr, profile: "default") != nil)
        #expect(gateway.asked.count == 2)
    }

    @Test func aGatewayServingItsPageStopsBeingAsked() async {
        let gateway = Gateway()
        gateway.answer = { _ in throw GatewayError.invalidResponse }
        let store = gateway.store()
        _ = await store.status(of: pr, profile: "default")
        _ = await store.status(of: .pullRequest(owner: "acme", repo: "web", number: 6), profile: "default")
        #expect(gateway.asked.count == 1)
    }

    @Test func offlineAsksAgainNextTime() async {
        let gateway = Gateway()
        var online = false
        gateway.answer = { _ in
            if !online { throw GatewayError.disconnected }
            return ["state": "draft"]
        }
        let store = gateway.store()
        #expect(await store.status(of: pr, profile: "default") == nil)
        online = true
        #expect(await store.status(of: pr, profile: "default")?.state == .draft)
        #expect(gateway.asked.count == 2)
    }

    @Test func theDemoAsksNothing() async {
        let gateway = Gateway()
        let store = gateway.store()
        store.isDemo = true
        let pr = TrackedLink(url: URL(string: DemoTrackedLinks.pullRequest)!)!
        let open = TrackedLink(url: URL(string: DemoTrackedLinks.openPullRequest)!)!
        let issue = TrackedLink(url: URL(string: DemoTrackedLinks.linearIssue)!)!
        #expect(await store.status(of: pr, profile: "forge")?.state == .merged)
        #expect(await store.status(of: open, profile: "forge")?.state == .open)
        #expect(await store.status(of: issue, profile: "forge")?.state == .started)
        #expect(TrackedLink(url: URL(string: DemoTrackedLinks.issue)!) == nil)
        #expect(gateway.asked.isEmpty)
    }
}
