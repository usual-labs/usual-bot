import Foundation
import Testing

@testable import HermesKit

/// Crash reports kept on the device: the marker, the card's rule, the allowlist, offering once,
/// the loop guard, the cap, and the shared file's name. Each test writes in a folder of its own.
struct CrashReportsTests {
    private static let zone = TimeZone(identifier: "America/Los_Angeles")!
    private static let crashAt: Date = {
        var parts = DateComponents()
        parts.calendar = Calendar(identifier: .gregorian)
        parts.timeZone = zone
        parts.year = 2026
        parts.month = 12
        parts.day = 24
        parts.hour = 10
        parts.minute = 41
        return parts.date!
    }()

    private static func folder() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "CrashReportsTests-\(UUID().uuidString)")
            .appending(path: "Crash Reports")
    }

    private static func store(at folder: URL, now: Date = crashAt) -> CrashReportStore {
        CrashReportStore(folder: folder, clock: { now }, timeZone: zone)
    }

    /// A MetricKit payload with every leak the brief names, plus a hang that must not be kept.
    static func plantedPayload(
        message: String = "a secret chat line", stamp: String = "2026-12-24 18:41:00 +0000"
    ) -> Data {
        let payload: [String: Any] = [
            "timeStampBegin": stamp,
            "timeStampEnd": stamp,
            "hangDiagnostics": [["diagnosticMetaData": ["hang": true]]],
            "crashDiagnostics": [
                [
                    "callStackTree": [
                        "callStackPerThread": true,
                        "callStacks": [
                            [
                                "threadAttributed": true,
                                "callStackRootFrames": [
                                    [
                                        "binaryName": "UsualBot",
                                        "binaryUUID": "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
                                        "address": 4_398_046_511_104,
                                        "offsetIntoBinaryTextSegment": 4_096,
                                        "sampleCount": 1,
                                        "futureFrame": "secret",
                                        "subFrames": [
                                            [
                                                "binaryName": "HermesKit",
                                                "binaryUUID": "11111111-2222-3333-4444-555555555555",
                                                "address": 4_398_046_515_200,
                                                "offsetIntoBinaryTextSegment": 128,
                                                "sampleCount": 1,
                                            ]
                                        ],
                                    ]
                                ],
                            ]
                        ],
                    ],
                    "diagnosticMetaData": [
                        "appVersion": "1.0",
                        "appBuildVersion": "99",
                        "osVersion": "iPhone OS 26.0",
                        "deviceType": "iPhone17,1",
                        "platformArchitecture": "arm64e",
                        "bundleIdentifier": "example.usualbot",
                        "isTestFlightApp": false,
                        "exceptionType": 1,
                        "exceptionCode": 0,
                        "signal": 11,
                        "exceptionReason": [
                            "composedMessage": message,
                            "formatString": "token hb_live_abc123",
                            "arguments": [message],
                            "exceptionName": "NSInvalidArgumentException",
                            "exceptionType": "NSException",
                            "className": "NSException",
                        ],
                        "virtualMemoryRegionInfo": "mapped file /Users/jane/Documents",
                        "terminationReason": "host hermes.example.com 100.101.102.103 /Users/jane",
                        "regionFormat": "US",
                        "futureField": "secret",
                        "pid": 42,
                    ],
                ]
            ],
        ]
        return try! JSONSerialization.data(withJSONObject: payload)
    }

    // MARK: - Marker

    @Test func aNormalQuitIsQuitNormally() {
        #expect(CrashRunMarker.previousRun(from: .quit(build: "1")) == .quitNormally)
    }

    @Test func aCrashLeavesStartedAndEndedUncleanly() {
        #expect(CrashRunMarker.previousRun(from: .started(build: "1")) == .endedUncleanly)
    }

    @Test func aForceQuitIsEndedUncleanlyAndShowsNoCardWithoutAReport() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.markStarted(build: "1")
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.previousRun == .endedUncleanly)
        #expect(next.card() == nil)
    }

    @Test func anIPhoneBackgroundKillShowsNoCardWithoutAReport() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.markStarted(build: "1")
        // iOS ended the suspended app: marker still `started`, no MetricKit crash.
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.previousRun == .endedUncleanly)
        #expect(next.card() == nil)
    }

    @Test func endedBeforeTheFirstFrame() {
        #expect(CrashRunMarker.previousRun(from: .running(build: "1")) == .endedBeforeStarting)
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.previousRun == .endedBeforeStarting)
        #expect(next.card() == nil)
    }

    @Test func noMarkerIsUnknownAndShowsNoCard() {
        #expect(CrashRunMarker.previousRun(from: .none) == .unknown)
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        #expect(store.previousRun == .unknown)
        #expect(store.card() == nil)
    }

    @Test func aNormalQuitWritesQuitOnTheMarker() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.markStarted(build: "1")
        first.markQuit(build: "1")
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.previousRun == .quitNormally)
        #expect(next.card() == nil)
    }

    // MARK: - The card's rule

    @Test func theCardShowsOnlyWhenAnUnofferedReportExists() {
        let markers: [CrashRunMarker] = [
            .none, .quit(build: "1"), .started(build: "1"), .running(build: "1"),
        ]
        for marker in markers {
            let folder = Self.folder()
            defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
            switch marker {
            case .none: break
            case .quit:
                let first = Self.store(at: folder)
                first.launch(build: "1")
                first.markStarted(build: "1")
                first.markQuit(build: "1")
            case .started:
                let first = Self.store(at: folder)
                first.launch(build: "1")
                first.markStarted(build: "1")
            case .running:
                let first = Self.store(at: folder)
                first.launch(build: "1")
            }
            let next = Self.store(at: folder)
            next.launch(build: "1")
            #expect(next.card() == nil, "no report: no card for \(marker)")
            next.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
            #expect(next.card() != nil, "an unoffered report: a card for \(marker)")
        }
    }

    // MARK: - Redaction

    @Test func aKeptReportIsAnAllowlist() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "99")
        store.markStarted(build: "99")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        let report = try #require(store.keptReports().first)
        let text = String(decoding: report.contents, as: UTF8.self)
        #expect(!text.contains("secret"))
        #expect(!text.contains("hb_live"))
        #expect(!text.contains("jane"))
        #expect(!text.contains("hermes.example.com"))
        #expect(!text.contains("100.101.102.103"))
        #expect(!text.contains("futureField"))
        #expect(!text.contains("composedMessage"))
        #expect(!text.contains("formatString"))
        #expect(!text.contains("hangDiagnostics"))
        #expect(!text.contains("regionFormat"))
        #expect(text.contains("Usual Bot crash report"))
        #expect(text.contains("exceptionType") || text.contains("NSException"))
        #expect(text.contains("\"signal\""))
        #expect(text.contains("4398046511104") || text.contains("address"))
        #expect(text.contains("99"))
        #expect(text.contains("NSInvalidArgumentException"))
        let object = try #require(try JSONSerialization.jsonObject(with: report.contents) as? [String: Any])
        #expect(object["kind"] as? String == "Usual Bot crash report")
        #expect(object["appBuildVersion"] as? String == "99")
        let meta = try #require(object["diagnosticMetaData"] as? [String: Any])
        #expect(meta["signal"] != nil)
        #expect(meta["exceptionType"] != nil)
        #expect(meta["futureField"] == nil)
        #expect(meta["regionFormat"] == nil)
        #expect(meta["virtualMemoryRegionInfo"] == nil)
        let tree = try #require(object["callStackTree"] as? [String: Any])
        let stacks = try #require(tree["callStacks"] as? [[String: Any]])
        let frames = try #require(stacks.first?["callStackRootFrames"] as? [[String: Any]])
        #expect(frames.first?["address"] != nil)
        #expect(frames.first?["futureFrame"] == nil)
        #expect((meta.keys.count + (object["callStackTree"] != nil ? 1 : 0)) >= 4)
    }

    /// Today's denylist still lets these through: the crash file must not use it.
    @Test func applesReportsLeaveWordsTheDenylistMisses() throws {
        let scrubbed = try #require(MetricReports.scrub(Self.plantedPayload()))
        let text = String(decoding: scrubbed, as: UTF8.self)
        #expect(text.contains("hb_live"), "main's denylist still keeps formatString")
        #expect(text.contains("hermes.example.com"))
        #expect(text.contains("futureField"))
    }

    // MARK: - Shown once

    @Test func notNowThenARelaunchShowsNoCard() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        #expect(first.card() != nil)
        first.markAllOffered()
        #expect(first.card() == nil)
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.card() == nil)
        #expect(next.keptReports().count == 1)
    }

    @Test func shareReportThenTheNextLaunchShowsNoCard() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        first.markAllOffered()
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.card() == nil)
    }

    @Test func aNewReportBringsANewCard() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        store.markAllOffered()
        #expect(store.card() == nil)
        store.keep(
            payload: Self.plantedPayload(message: "another line", stamp: "2026-12-24 19:00:00 +0000"),
            appVersion: "1.0", appBuild: "99")
        #expect(store.card() != nil)
        #expect(store.keptReports().count == 2)
    }

    @Test func twoCrashesShowOneCardAndBothAreOfferedTogether() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(stamp: "2026-12-23 18:41:00 +0000"), appVersion: "1.0", appBuild: "99")
        store.keep(payload: Self.plantedPayload(stamp: "2026-12-24 18:41:00 +0000"), appVersion: "1.0", appBuild: "99")
        let card = store.card()
        #expect(card != nil)
        #expect(store.keptReports().count == 2)
        #expect(card?.id == store.keptReports().first?.id)
        store.markAllOffered()
        #expect(store.card() == nil)
    }

    // MARK: - Loop guard

    @Test func offeringAndALaunchThatNeverStartedMarksTheReportOffered() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let first = Self.store(at: folder)
        first.launch(build: "1")
        first.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        let id = try #require(first.card()?.id)
        first.beginOffering(id)
        // Crash before the first frame: marker stays `running`.
        let next = Self.store(at: folder)
        next.launch(build: "1")
        #expect(next.previousRun == .endedBeforeStarting)
        #expect(next.card() == nil)
        #expect(next.keptReports().count == 1)
        let offered = folder.appending(path: CrashReportStore.offeredName)
        let data = try Data(contentsOf: offered)
        let list = try #require(try JSONSerialization.jsonObject(with: data) as? [String])
        #expect(list.contains(id))
    }

    @Test func aFileThatWontParseIsDeleted() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let bad = folder.appending(path: "not-a-report.json")
        try Data("not json".utf8).write(to: bad)
        let store = Self.store(at: folder)
        store.launch(build: "1")
        #expect(!FileManager.default.fileExists(atPath: bad.path))
        #expect(store.card() == nil)
    }

    // MARK: - Cap

    @Test func sevenReportsKeepTheNewestFive() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        for day in 18...24 {
            let stamp = String(format: "2026-12-%02d 18:41:00 +0000", day)
            store.keep(
                payload: Self.plantedPayload(message: "line \(day)", stamp: stamp), appVersion: "1.0",
                appBuild: "99")
        }
        #expect(store.keptReports().count == 5)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = Self.zone
        let days = store.keptReports().map { calendar.component(.day, from: $0.crashedAt) }
        #expect(days == [24, 23, 22, 21, 20])
    }

    @Test func aReportOlderThanThirtyDaysIsRemoved() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let now = Self.crashAt
        let store = Self.store(at: folder, now: now)
        store.launch(build: "1")
        store.keep(
            payload: Self.plantedPayload(stamp: "2026-11-20 18:41:00 +0000"), appVersion: "1.0", appBuild: "99")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        #expect(store.keptReports().count == 1)
        #expect(store.keptReports().first?.crashedAt == now)
    }

    @Test func theOfferedListDropsGoneIDs() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        store.markAllOffered()
        let gone = store.keptReports()[0]
        try FileManager.default.removeItem(at: gone.file)
        store.launch(build: "1")
        let offeredURL = folder.appending(path: CrashReportStore.offeredName)
        let data = try Data(contentsOf: offeredURL)
        let list = try #require(try JSONSerialization.jsonObject(with: data) as? [String])
        #expect(!list.contains(gone.id))
    }

    // MARK: - Keep off

    @Test func keepOffWritesNothingAndShowsNoCard() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.keep = false
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        #expect(store.keptReports().isEmpty)
        #expect(store.card() == nil)
    }

    @Test func keepOffLeavesReportsAlreadyKept() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        store.keep = false
        #expect(store.keptReports().count == 1)
        #expect(store.card() == nil)
        store.keep = true
        #expect(store.card() != nil)
    }

    // MARK: - File name

    @Test func theSharedCopyIsNamedForTheCrashInLocalTime() {
        let name = CrashReportStore.shareFileName(crashedAt: Self.crashAt, timeZone: Self.zone)
        #expect(name == "Usual Bot crash report 2026-12-24 10.41.json")
    }

    @Test func shareCopiesTheKeptFileWithoutMovingIt() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let store = Self.store(at: folder)
        store.launch(build: "1")
        store.keep(payload: Self.plantedPayload(), appVersion: "1.0", appBuild: "99")
        let report = try #require(store.card())
        let copy = try store.shareCopy(of: report)
        #expect(copy.lastPathComponent == "Usual Bot crash report 2026-12-24 10.41.json")
        #expect(FileManager.default.fileExists(atPath: report.file.path))
        #expect(try Data(contentsOf: copy) == report.contents)
    }

    // MARK: - No network

    @Test func crashReportSourcesImportNoNetworking() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appending(path: "Sources/HermesKit/Diagnostics")
        let names = [
            "CrashReports.swift", "CrashReportStore.swift", "CrashReportRedaction.swift",
            "CrashRunMarker.swift",
        ]
        let banned = [
            "URLSession", "import Network", "NWConnection", "URLRequest", "http://", "https://",
        ]
        for name in names {
            let text = try String(contentsOf: root.appending(path: name), encoding: .utf8)
            for word in banned {
                #expect(!text.contains(word), "\(name) must not mention \(word)")
            }
        }
    }
}
