import Foundation
import Testing

@testable import HermesKit

/// The Go runtime's crash message, reduced before anything keeps it: a made-up dump with every
/// leak the node's output can carry, and none of them survives.
struct GoCrashTests {
    /// Names, `100.x` and endpoint addresses, keys, a sign-in URL, a MagicDNS name and paths.
    static let leaks = [
        "omid-iphone", "mac-mini", "tail1234", "example.ts.net", "100.101.102.103", "203.0.113.7",
        "nodekey:3f2a", "privkey:abcd", "tskey-auth-k123", "login.tailscale.com", "a1b2c3d4e5",
        "/Users/someone", "hermes.example.com", "fd7a:115c:a1e0::1", "someone@example.com",
        "KeyMadeOnlyOfLettersLongerThanAnyWord",
    ]

    static let dump = """
        2026/12/27 03:19:02 magicsock: endpoints changed: 203.0.113.7:41641 (stun), 100.101.102.103:41641
        2026/12/27 03:19:03 control: NetInfo: for omid-iphone.example.ts.net nodekey:3f2a
        2026/12/27 03:19:04 To authenticate, visit: https://login.tailscale.com/a/a1b2c3d4e5
        panic: ipnlocal: watchdog timeout for omid-iphone at 100.101.102.103 (mac-mini.tail1234.example.ts.net) key=tskey-auth-k123 someone@example.com KeyMadeOnlyOfLettersLongerThanAnyWord [recovered]
        \tpanic: second privkey:abcd

        goroutine 412 gp=0x14000682a80 m=7 mp=0x14000580008 [running]:
        tailscale.com/ipn/ipnlocal.(*LocalBackend).reportDeadlock(0x14000248008)
        \t/Users/someone/go/pkg/mod/tailscale.com@v1.104.1/ipn/ipnlocal/watchdog.go:146 +0x13c
        tailscale.com/ipn/ipnlocal.(*LocalBackend).fn[...]({0x1400010e0f0, 0x2})
        \t/Users/someone/go/pkg/mod/tailscale.com@v1.104.1/ipn/ipnlocal/local.go:1326 +0x1c
        mac-mini.local@100.101.102.103.handler(0x1)
        \t/Users/someone/hermes.example.com/weird file.go:9 +0x1
        time.goFunc({0x1053a6e20?, 0x14000248008?})
        \t/usr/local/go/src/time/sleep.go:215 +0x38
        ...additional frames elided...
        created by time.goFunc in goroutine 1
        \t/usr/local/go/src/time/sleep.go:212 +0x3c

        goroutine 1 [select]:
        tailscale.com/control/controlclient.secret(0x100.101.102.103)
        \t/Users/someone/go/pkg/mod/tailscale.com@v1.104.1/control/controlclient/auto.go:1 +0x1
        """

    @Test func keepsTheKindTheWordsAndTheCrashingGoroutine() throws {
        let crash = try #require(GoCrash.reduce(Self.dump))
        #expect(crash.kind == "panic")
        #expect(
            crash.message == "ipnlocal: watchdog timeout for [removed] at [removed] [recovered]")
        #expect(
            crash.goroutine == [
                "tailscale.com/ipn/ipnlocal.(*LocalBackend).reportDeadlock (watchdog.go:146)",
                "tailscale.com/ipn/ipnlocal.(*LocalBackend).fn[...] (local.go:1326)",
                "[removed] (?)",
                "time.goFunc (sleep.go:215)",
                "created by time.goFunc (sleep.go:212)",
            ])
    }

    @Test func noLeakSurvives() throws {
        let crash = try #require(GoCrash.reduce(Self.dump))
        let kept = try #require(
            String(data: JSONSerialization.data(withJSONObject: crash.reportValue), encoding: .utf8))
        for leak in Self.leaks {
            #expect(!kept.contains(leak), "\(leak) survived")
        }
        #expect(!kept.contains("100."))
        #expect(!kept.contains("auto.go"), "only the crashing goroutine")
    }

    @Test func aFatalError() throws {
        let dump = """
            fatal error: concurrent map writes

            goroutine 7 [running]:
            internal/runtime/maps.fatal({0x1050f1c2a?, 0x1?})
            \t/usr/local/go/src/runtime/panic.go:1058 +0x20
            """
        let crash = try #require(GoCrash.reduce(dump))
        #expect(crash.kind == "fatal error")
        #expect(crash.message == "concurrent map writes")
        #expect(crash.goroutine == ["internal/runtime/maps.fatal (panic.go:1058)"])
    }

    @Test func aDumpWithNoPanicAddsNothing() {
        let dump = """
            2026/12/27 03:19:02 magicsock: endpoints changed: 203.0.113.7:41641
            Fatal error: a Swift one, not Go's
            the panic: is not at the start of a line
            """
        #expect(GoCrash.reduce(dump) == nil)
        #expect(GoCrash.reduce("") == nil)
    }

    // MARK: - The kept report

    private static func folder() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "GoCrashTests-\(UUID().uuidString)")
            .appending(path: "Crash Reports")
    }

    private static let crashAt = ISO8601DateFormatter().date(from: "2026-12-24T18:41:00Z")!

    private static func payload(signal: Int = 6) -> Data {
        let stamp = "2026-12-24 18:41:00 +0000"
        let object: [String: Any] = [
            "timeStampBegin": stamp, "timeStampEnd": stamp,
            "crashDiagnostics": [["diagnosticMetaData": ["signal": signal, "appVersion": "1.0"]]],
        ]
        return try! JSONSerialization.data(withJSONObject: object)
    }

    private static func plantOutput(_ text: String, in folder: URL, at date: Date = crashAt) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: CrashReportStore.goOutputName)
        try Data(text.utf8).write(to: url)
        try FileManager.default.setAttributes([.modificationDate: date], ofItemAtPath: url.path)
    }

    private static func kept(_ store: CrashReportStore) throws -> [String: Any] {
        let report = try #require(store.keptReports().first)
        return try #require(JSONSerialization.jsonObject(with: report.contents) as? [String: Any])
    }

    @Test func theNextLaunchAddsItToTheAbortsReportAndDeletesTheDump() throws {
        let folder = Self.folder()
        try Self.plantOutput(Self.dump, in: folder)
        let store = CrashReportStore(folder: folder, clock: { Self.crashAt.addingTimeInterval(60) })
        store.launch(build: "1")
        #expect(!FileManager.default.fileExists(atPath: store.goOutputURL.path))

        store.keep(payload: Self.payload(), appVersion: "1.0", appBuild: "1")
        let report = try Self.kept(store)
        let go = try #require(report["goCrash"] as? [String: Any])
        #expect(go["kind"] as? String == "panic")
        #expect((go["goroutine"] as? [String])?.first?.hasSuffix("(watchdog.go:146)") == true)
        let file = try #require(String(data: store.keptReports()[0].contents, encoding: .utf8))
        for leak in Self.leaks { #expect(!file.contains(leak), "\(leak) survived") }
        // Claimed once: nothing left over, on disk or for the next report.
        #expect(!FileManager.default.fileExists(atPath: folder.appending(path: CrashReportStore.goCrashName).path))
        let names = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        #expect(names.allSatisfy { $0.hasSuffix(".json") || $0 == CrashReportStore.markerName })
    }

    @Test func theSamePayloadAgainIsTheSameReport() throws {
        let folder = Self.folder()
        try Self.plantOutput(Self.dump, in: folder)
        let store = CrashReportStore(folder: folder, clock: { Self.crashAt })
        store.launch(build: "1")
        store.keep(payload: Self.payload(), appVersion: "1.0", appBuild: "1")
        store.keep(payload: Self.payload(), appVersion: "1.0", appBuild: "1")
        #expect(store.keptReports().count == 1)
        #expect(try Self.kept(store)["goCrash"] != nil)
    }

    @Test func aDumpWithNoPanicAddsNothingToTheReport() throws {
        let folder = Self.folder()
        try Self.plantOutput("2026/12/27 magicsock: 100.101.102.103 omid-iphone\n", in: folder)
        let store = CrashReportStore(folder: folder, clock: { Self.crashAt })
        store.launch(build: "1")
        #expect(!FileManager.default.fileExists(atPath: store.goOutputURL.path))
        store.keep(payload: Self.payload(), appVersion: "1.0", appBuild: "1")
        #expect(try Self.kept(store)["goCrash"] == nil)
    }

    @Test func anotherKindOfCrashOrAnotherTimeLeavesItWaiting() throws {
        let folder = Self.folder()
        try Self.plantOutput(Self.dump, in: folder, at: Self.crashAt.addingTimeInterval(-3_600))
        let store = CrashReportStore(folder: folder, clock: { Self.crashAt })
        store.launch(build: "1")
        store.keep(payload: Self.payload(signal: 11), appVersion: "1.0", appBuild: "1")
        store.keep(payload: Self.payload(), appVersion: "1.0", appBuild: "1")
        #expect(
            store.keptReports().allSatisfy { report in
                (try? JSONSerialization.jsonObject(with: report.contents) as? [String: Any])?["goCrash"] == nil
            })
        #expect(FileManager.default.fileExists(atPath: folder.appending(path: CrashReportStore.goCrashName).path))
    }

    @Test func keepingOffDeletesTheDumpUnread() throws {
        let folder = Self.folder()
        try Self.plantOutput(Self.dump, in: folder)
        let store = CrashReportStore(folder: folder, clock: { Self.crashAt })
        store.keep = false
        store.launch(build: "1")
        #expect(!FileManager.default.fileExists(atPath: store.goOutputURL.path))
        #expect(!FileManager.default.fileExists(atPath: folder.appending(path: CrashReportStore.goCrashName).path))
    }
}
