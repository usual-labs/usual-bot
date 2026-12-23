import Foundation
import Testing

@testable import HermesKit

/// Settings › Diagnostics' file: only `Trace`'s numbers and names get in, it rolls by age and
/// size, and off it writes nothing. Each test writes in a folder of its own.
struct DiagnosticsRecorderTests {
    private static func folder() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "DiagnosticsRecorderTests-\(UUID().uuidString)")
            .appending(path: "Diagnostics")  // the key goes beside it, in the test's own folder
    }

    private static func lines(in folder: URL) -> [[String: Any]] {
        DiagnosticsRecorder.files(in: folder).filter { $0.url.pathExtension == "jsonl" }
            .sorted { $0.url.lastPathComponent < $1.url.lastPathComponent }
            .flatMap { file in
                (try? String(contentsOf: file.url, encoding: .utf8))?.split(separator: "\n").compactMap { line in
                    try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
                } ?? []
            }
    }

    /// What a caller might wrongly pass, all in one line.
    private static let leaky =
        "chat.open ms=12 chat=ab12cd34 text=hello world /Users/someone/Secrets host=hermes.example.com ip=100.101.102.103 path=/Users/someone email=me@example.com key=sk-1234\"} ok"

    @Test func aLineKeepsOnlyNumbersFlagsAndTheAppsOwnWords() throws {
        let json = try #require(DiagnosticsLine.json(Self.leaky, at: .now, sinceLaunch: 5, session: "0000abcd"))
        let object = try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
        #expect(object["e"] as? String == "chat.open")
        #expect(object["ms"] as? Int == 12)
        #expect(object["chat"] as? String == "ab12cd34")
        #expect(object["r"] as? String == "ok")
        for word in ["world", "Users", "Secrets", "example", "100.101", "@", "sk-1234"] {
            #expect(!json.contains(word), "\(word) got in")
        }
        // One word on its own looks like the app's own (`reason=timedOut`): the line's guard can't
        // tell it from a name, so `Trace`'s rule for callers is what keeps names out. A sentence
        // can't get in whole.
        #expect(object["text"] as? String == "hello")
        #expect(object["host"] == nil && object["ip"] == nil && object["path"] == nil)
        #expect(object["email"] == nil && object["key"] == nil)
        #expect((object["dropped"] as? Int ?? 0) >= 6)
    }

    @Test func aLineThatIsntAnEventIsLeftOutWhole() {
        #expect(DiagnosticsLine.json("Hello there ms=1", at: .now, sinceLaunch: 0, session: "s") == nil)
        #expect(DiagnosticsLine.json("/Users/someone ms=1", at: .now, sinceLaunch: 0, session: "s") == nil)
        #expect(
            DiagnosticsLine.json("hermes.example.com.extra.words ms=1", at: .now, sinceLaunch: 0, session: "s") == nil)
    }

    @Test func listsOfNamesAndGapsStayWhole() throws {
        let json = try #require(
            DiagnosticsLine.json(
                "perf.stall ms=230 last=rpc,chat.open,turn.start method=session.history gaps=16.7,50.1",
                at: .now, sinceLaunch: 0, session: "s"))
        #expect(json.contains("\"last\":\"rpc,chat.open,turn.start\""))
        #expect(json.contains("\"method\":\"session.history\""))
        #expect(json.contains("\"gaps\":\"16.7,50.1\""))
        // Outside the named fields, dotted words are a host.
        let host = try #require(
            DiagnosticsLine.json("rpc other=session.history", at: .now, sinceLaunch: 0, session: "s"))
        #expect(!host.contains("session.history"))
    }

    /// The writer's only way in is `record`, and every line it writes goes through the same guard:
    /// the header's fields are its own.
    @Test func whatTheRecorderWritesHoldsNoWordsWhateverItWasGiven() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let recorder = DiagnosticsRecorder(folder: folder, header: { ["build": "1"] })
        recorder.start()
        recorder.record(Self.leaky, at: .now, sinceLaunch: 1)
        recorder.record("Some sentence someone typed", at: .now, sinceLaunch: 2)
        recorder.flush(wait: true)
        recorder.stop()
        recorder.flush(wait: true)
        let text = DiagnosticsRecorder.files(in: folder).compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
            .joined()
        for word in ["world", "Users", "Secrets", "example", "sentence", "typed", "sk-1234"] {
            #expect(!text.contains(word), "\(word) got in")
        }
        let lines = Self.lines(in: folder)
        #expect(lines.map { $0["e"] as? String } == ["session.start", "chat.open"])
        #expect(lines.allSatisfy { $0["s"] as? String == lines.first?["s"] as? String })
    }

    @Test func offItWritesNothing() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let recorder = DiagnosticsRecorder(folder: folder)
        recorder.record("chat.open ms=1", at: .now, sinceLaunch: 1)
        recorder.flush(wait: true)
        #expect(!FileManager.default.fileExists(atPath: folder.path(percentEncoded: false)))
        #expect(!recorder.isOn)

        // Stopped, lines after it go nowhere either.
        recorder.start()
        recorder.stop()
        recorder.flush(wait: true)
        let before = Self.lines(in: folder).count
        recorder.record("chat.open ms=2", at: .now, sinceLaunch: 2)
        recorder.flush(wait: true)
        #expect(Self.lines(in: folder).count == before)
    }

    @Test func filesOlderThanAWeekGoAndTheOldestGoFirstPastTheCap() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let now = Date.now
        func make(_ name: String, daysAgo: Double, bytes: Int) throws {
            let url = folder.appending(path: name)
            try Data(repeating: 0x61, count: bytes).write(to: url)
            try FileManager.default.setAttributes(
                [.modificationDate: now.addingTimeInterval(-daysAgo * 86_400)],
                ofItemAtPath: url.path(percentEncoded: false))
        }
        try make("a.jsonl", daysAgo: 8, bytes: 10)
        try make("b.jsonl", daysAgo: 3, bytes: 600)
        try make("c.json", daysAgo: 2, bytes: 600)
        try make("d.jsonl", daysAgo: 1, bytes: 600)
        let recorder = DiagnosticsRecorder(folder: folder, limits: .init(days: 7, bytes: 1_300))
        recorder.prune(now: now)
        let left = Set(DiagnosticsRecorder.files(in: folder).map(\.url.lastPathComponent))
        #expect(left == ["c.json", "d.jsonl"])
    }

    @Test func aLongLaunchGoesOnInANewFile() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let recorder = DiagnosticsRecorder(folder: folder, limits: .init(fileBytes: 400))
        recorder.start()
        recorder.flush(wait: true)
        let first = recorder.fileURL
        for index in 0..<10 { recorder.record("chat.open ms=\(index)", at: .now, sinceLaunch: index) }
        recorder.flush(wait: true)
        #expect(recorder.fileURL != first)
        recorder.stop()
        recorder.flush(wait: true)
        #expect(Self.lines(in: folder).filter { $0["e"] as? String == "chat.open" }.count == 10)
    }

    @Test func deletingEmptiesTheFolderAndRecordingGoesOn() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let recorder = DiagnosticsRecorder(folder: folder)
        recorder.start()
        recorder.record("chat.open ms=1", at: .now, sinceLaunch: 1)
        recorder.deleteAll()
        recorder.record("chat.open ms=2", at: .now, sinceLaunch: 2)
        recorder.stop()
        recorder.flush(wait: true)
        let events = Self.lines(in: folder).compactMap { $0["ms"] as? Int }
        #expect(events == [2])
    }

    @Test func aStallIsATurnOf100MillisecondsOrMore() {
        var detector = StallDetector()
        detector.woke(at: .milliseconds(1_000))
        #expect(detector.slept(at: .milliseconds(1_099)) == nil)
        detector.woke(at: .milliseconds(2_000))
        #expect(detector.slept(at: .milliseconds(2_100)) == .milliseconds(100))
        // Asleep without having woken (the observer started mid-turn): nothing to say.
        #expect(detector.slept(at: .milliseconds(3_000)) == nil)
    }

    @Test func theWatchdogTellsOfATurnPastASecondOnce() {
        var detector = StallDetector()
        #expect(detector.check(at: .seconds(5)) == nil)
        detector.woke(at: .seconds(10))
        #expect(detector.check(at: .milliseconds(10_900)) == nil)
        #expect(detector.check(at: .milliseconds(11_200)) == .milliseconds(1_200))
        #expect(detector.check(at: .seconds(13)) == nil)
        #expect(detector.slept(at: .seconds(14)) == .seconds(4))
        detector.woke(at: .seconds(20))
        #expect(detector.check(at: .seconds(22)) == .seconds(2))
    }

    @Test func apples_reportsLoseWhatCanCarryWords() throws {
        let payload: [String: Any] = [
            "crashDiagnostics": [
                [
                    "diagnosticMetaData": [
                        "exceptionReason": [
                            "composedMessage": "Tried to show “my secret plan”", "arguments": ["my secret plan"],
                            "exceptionName": "NSInvalidArgumentException",
                        ],
                        "virtualMemoryRegionInfo": "mapped file /Users/someone/Documents/x",
                    ]
                ]
            ]
        ]
        let scrubbed = try #require(MetricReports.scrub(try JSONSerialization.data(withJSONObject: payload)))
        let text = String(decoding: scrubbed, as: UTF8.self)
        #expect(!text.contains("secret"))
        #expect(!text.contains("/Users"))
        #expect(text.contains("NSInvalidArgumentException"))
    }
}
