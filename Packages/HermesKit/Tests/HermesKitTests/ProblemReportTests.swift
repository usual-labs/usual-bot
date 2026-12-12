import Foundation
import Testing

@testable import HermesKit

struct ReportRedactionTests {
    @Test func aTraceLineKeepsTimingsCountsAndOutcomes() {
        #expect(ReportRedaction.traceLine("connect ms=212 attempt=0 ok") == "connect ms=212 attempt=0 ok")
        #expect(
            ReportRedaction.traceLine("link.online attempt=1 offline_ms=1820 dialect=canonical")
                == "link.online attempt=1 offline_ms=1820 dialect=canonical")
        #expect(
            ReportRedaction.traceLine("rpc ms=40 method=session.history ok") == "rpc ms=40 method=session.history ok")
        #expect(ReportRedaction.traceLine("launch.start version=1.4 build=99") == "launch.start version=1.4 build=99")
    }

    @Test func chatTagsTurnIDsAndDevicesGo() {
        #expect(
            ReportRedaction.traceLine("turn.submit chat=fdee430d id=7f3a91 bytes=412") == "turn.submit bytes=412")
        #expect(
            ReportRedaction.traceLine("presence.report device=ab12cd34 chat=none active=true")
                == "presence.report active=true")
    }

    @Test func fieldsItDoesntKnowGo() {
        #expect(ReportRedaction.traceLine("link.dropped attempt=0 token=abc123") == "link.dropped attempt=0")
        #expect(ReportRedaction.traceLine("upload kind=image name=Ada bytes=10") == "upload kind=image bytes=10")
    }

    @Test func wordsAndAddressesInAValueGo() {
        #expect(
            ReportRedaction.traceLine("link.dropped attempt=1 reason=Can't reach 100.101.102.103 for Ada")
                == "link.dropped attempt=1")
        #expect(ReportRedaction.traceLine("link.dropped reason=100.101.102.103") == "link.dropped")
        #expect(ReportRedaction.traceLine("link.dropped reason=hermes.example.com") == "link.dropped")
        #expect(ReportRedaction.traceLine("link.dropped reason=1.example.com") == "link.dropped")
        #expect(ReportRedaction.traceLine("link.dropped reason=fd7a:115c:a1e0::1") == "link.dropped")
        #expect(ReportRedaction.traceLine("link.dropped reason=[2001:db8::1]:9119") == "link.dropped")
        #expect(ReportRedaction.traceLine("link.dropped reason=ada@example.com") == "link.dropped")
        #expect(ReportRedaction.traceLine("upload kind=/Users/ada/Documents/notes.txt") == "upload")
        #expect(ReportRedaction.traceLine("upload kind=notes.txt") == "upload")
        #expect(ReportRedaction.traceLine("link.dropped reason=hermes.tail1234.ts.net") == "link.dropped")
        #expect(ReportRedaction.traceLine("rpc method=hermes.tail1234.ts.net ok") == "rpc ok")
        #expect(ReportRedaction.traceLine("rpc method=hermes.example.com ok") == "rpc ok")
        #expect(ReportRedaction.traceLine("rpc error=Bearer%20abc ok") == "rpc ok")
    }

    @Test func aLineThatIsntOneOfTheAppsOwnGoesWhole() {
        #expect(ReportRedaction.traceLine("Ada said hello") == nil)
        #expect(ReportRedaction.traceLine("hermes.example.com ms=3") == nil)
        #expect(ReportRedaction.traceLine("") == nil)
    }

    @Test func anAddressSaysOnlyWhatKindItIs() throws {
        let tailnet = ReportRedaction.address(try GatewayAddress(parsing: "http://100.101.102.103:9119"))
        #expect(tailnet.contains("Tailscale"))
        #expect(!tailnet.contains("100.101"))
        let magic = ReportRedaction.address(try GatewayAddress(parsing: "https://hermes.tail1234.ts.net"))
        #expect(magic.contains("Tailscale"))
        #expect(!magic.contains("tail1234"))
        let local = ReportRedaction.address(try GatewayAddress(parsing: "http://192.168.1.20:9119"))
        #expect(local.contains("local network"))
        #expect(!local.contains("192.168"))
        let onTheInternet = ReportRedaction.address(try GatewayAddress(parsing: "https://bots.ada-lovelace.dev"))
        #expect(onTheInternet.contains("hermes.example.com"))
        #expect(!onTheInternet.contains("ada"))
        #expect(onTheInternet.contains("https"))
    }
}

struct ErrorCodeTests {
    @Test func aConnectionCodeSaysWhatKindOfFailure() {
        #expect(ErrorCode.connection(GatewayError.http(status: 401, message: "no")).rawValue == "UB-CONN-401")
        #expect(ErrorCode.connection(GatewayError.timedOut).rawValue == "UB-CONN-TIMEOUT")
        #expect(ErrorCode.connection(GatewayError.unreachable("100.101.102.103")).rawValue == "UB-CONN-UNREACHABLE")
        #expect(ErrorCode.connection(URLError(.notConnectedToInternet)).rawValue == "UB-CONN-NETWORK")
        #expect(ErrorCode.connection(GatewayError.rpc(code: 4001, message: "secret")).rawValue == "UB-CONN-RPC")
    }

    @Test func aSignInCodeSaysWhatStoppedIt() {
        #expect(
            ErrorCode.signIn(GatewayAddress.ParseError.insecureHTTP(host: "hermes.example.com")).rawValue
                == "UB-SIGNIN-INSECURE")
        #expect(ErrorCode.signIn(GatewayError.signInUnsupported).rawValue == "UB-SIGNIN-UNSUPPORTED")
        #expect(ErrorCode.signIn(GatewayError.signInRequired).rawValue == "UB-SIGNIN-ENDED")
        #expect(ErrorCode.signIn(GatewayError.http(status: 502, message: nil)).rawValue == "UB-SIGNIN-502")
    }

    @Test func aFailedReplyHasACodeAndAStoppedOneHasNone() {
        #expect(TurnFailure(noticeID: 1, reason: .billing(url: nil)).errorCode?.rawValue == "UB-REPLY-CREDIT")
        #expect(
            TurnFailure(noticeID: 1, reason: .signIn(apiKey: true, keyName: nil)).errorCode?.rawValue
                == "UB-REPLY-KEY")
        #expect(TurnFailure.stopped(noticeID: 1).errorCode == nil)
    }

    @Test func everyFixedCodeIsInTheGuide() throws {
        let guide = URL(filePath: #filePath).deletingLastPathComponent().appending(
            path: "../../../../docs/guides/error-codes.md")
        let text = try String(contentsOf: guide.standardized, encoding: .utf8)
        for code in ErrorCode.fixed {
            #expect(text.contains(code.rawValue), "\(code.rawValue) isn't in docs/guides/error-codes.md")
        }
        #expect(Set(ErrorCode.fixed).count == ErrorCode.fixed.count)
    }
}

struct ProblemReportTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func report(events: [Trace.Line]) -> ProblemReport {
        ProblemReport(
            appVersion: "1.4", build: "99", system: "macOS 26.1", device: "Mac15,6",
            gateway: ["Address: a Tailscale address, over http", "Hermes 0.23.6"], connection: "Online",
            errorCode: ErrorCode("CONN", "401"), events: ProblemReport.events(events, now: now), minutes: 5)
    }

    @Test func eventsSayHowLongAgoAndLoseWhatsPrivate() {
        let lines = [
            Trace.Line(at: now.addingTimeInterval(-125), text: "turn.submit chat=fdee430d id=7f3a bytes=12"),
            Trace.Line(at: now.addingTimeInterval(-3), text: "Ada wrote to hermes.example.com"),
        ]
        #expect(ProblemReport.events(lines, now: now) == ["-02:05 turn.submit bytes=12"])
    }

    @Test func theTextHasTheWordsTheCodeAndEverySection() {
        let text = report(events: [Trace.Line(at: now.addingTimeInterval(-1), text: "connect ms=5 ok")])
            .text(whatHappened: "The chat froze.")
        #expect(text.contains("The chat froze."))
        #expect(text.contains("UB-CONN-401"))
        #expect(text.contains("Mac15,6"))
        #expect(text.contains("-00:01 connect ms=5 ok"))
        #expect(!text.contains("fdee430d"))
    }

    @Test func anIssueLinkFitsByLeavingOutTheOldestEvents() throws {
        let many = (0..<400).map {
            Trace.Line(at: now.addingTimeInterval(-Double(400 - $0)), text: "rpc ms=\($0) method=session.history ok")
        }
        let issue = report(events: many).issue(whatHappened: "Slow.")
        #expect(issue.carriesReport)
        #expect(issue.url.absoluteString.count <= ProblemReport.issueURLLimit)
        #expect(issue.url.absoluteString.hasPrefix("https://github.com/usual-labs/usual-bot/issues/new?"))
        // The newest stays.
        #expect(issue.url.absoluteString.contains("ms%3D399"))
    }

    @Test func fewerThanTenEventsAllGoBeforeTheReportLeavesTheLink() throws {
        let events = (0..<3).map {
            Trace.Line(at: now.addingTimeInterval(-Double(3 - $0)), text: "rpc ms=\($0) method=session.history ok")
        }
        let report = report(events: events)
        let title = "Problem report: UB-CONN-401"
        // Words that fit in a link only without the events.
        let words = try #require(
            (5_000...7_000).lazy.map { String(repeating: "a", count: $0) }.first { words in
                ProblemReport.issueURL(title: title, body: report.text(whatHappened: words)) == nil
                    && ProblemReport.issueURL(title: title, body: report.text(whatHappened: words, leavingOut: 3))
                        != nil
            })
        let issue = report.issue(whatHappened: words)
        #expect(issue.carriesReport)
        #expect(issue.url.absoluteString.contains(words))
        #expect(!issue.url.absoluteString.contains("ms%3D2"))
    }

    @Test func wordsTooLongForALinkAskForThePastedReport() {
        // Persian takes six encoded characters a letter.
        let words = String(repeating: "س", count: 1_200)
        let issue = report(events: []).issue(whatHappened: words)
        #expect(!issue.carriesReport)
        #expect(issue.url.absoluteString.count <= ProblemReport.issueURLLimit)
        #expect(issue.url.absoluteString.contains("paste"))
    }

    @Test func theTraceKeepsWhatItLogs() {
        Trace.event("connect.ready", "ms=1 report_test=true")
        #expect(Trace.recent(within: 60).contains { $0.text == "connect.ready ms=1 report_test=true" })
    }
}

@MainActor
struct DemoReportTests {
    @Test func theDemosReportIsAlreadyRedacted() {
        let model = AppModel.demo()
        let report = model.problemReport(code: nil)
        let text = report.text(whatHappened: "")
        #expect(report.gateway?.first?.contains("hermes.example.com") == true)
        #expect(!text.contains("fdee430d"))
        #expect(!text.contains("100.101.102.103"))
        #expect(!text.contains("Ada"))
        #expect(text.contains("link.dropped attempt=1"))
    }

    @Test func goingOfflineGivesACodeAndComingBackClearsIt() {
        let model = AppModel.demo()
        model.showDemoLinkDown(hasNetwork: true)
        #expect(model.linkCode?.rawValue == "UB-CONN-TIMEOUT")
        model.link = .online(.canonical)
        #expect(model.linkCode == nil)
    }
}
