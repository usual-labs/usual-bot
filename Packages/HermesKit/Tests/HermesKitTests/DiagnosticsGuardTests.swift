import CryptoKit
import Foundation
import Testing
import os

@testable import HermesKit

/// The diagnostics file's guards: a full disk, addresses, tags, time away, and lines meant for the
/// file alone.
@Suite(.serialized) struct DiagnosticsGuardTests {
    private static func folder() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "DiagnosticsGuardTests-\(UUID().uuidString)")
            .appending(path: "Diagnostics")  // the key goes beside it, in the test's own folder
    }

    private struct WriteFailed: Error {}

    /// A disk that refuses every write: one try, then none until a minute has passed, and nothing
    /// left behind.
    @Test func aFullDiskTriesAgainOnceAMinuteAndNeverLoops() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let clock = OSAllocatedUnfairLock(initialState: Date(timeIntervalSince1970: 1_000_000))
        let failing = OSAllocatedUnfairLock(initialState: true)
        let recorder = DiagnosticsRecorder(
            folder: folder,
            writer: { handle, data in
                if failing.withLock({ $0 }) { throw WriteFailed() }
                try handle.write(contentsOf: data)
            },
            clock: { clock.withLock { $0 } })
        recorder.start()
        for index in 0..<50 {
            recorder.record("chat.open ms=\(index)", at: .now, sinceLaunch: index)
            recorder.flush(wait: true)
        }
        #expect(recorder.fileOpens == 1)
        #expect(DiagnosticsRecorder.files(in: folder).isEmpty, "a file that failed stays")

        clock.withLock { $0 += 59 }
        recorder.record("chat.open ms=50", at: .now, sinceLaunch: 50)
        recorder.flush(wait: true)
        #expect(recorder.fileOpens == 1)

        // A minute on, the disk has room again: a new file, saying how many lines were lost.
        clock.withLock { $0 += 2 }
        failing.withLock { $0 = false }
        recorder.record("chat.open ms=51", at: .now, sinceLaunch: 51)
        recorder.flush(wait: true)
        recorder.stop()
        recorder.flush(wait: true)
        #expect(recorder.fileOpens == 2)
        let text = DiagnosticsRecorder.files(in: folder).compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
            .joined()
        #expect(text.contains("\"e\":\"diag.lost\",\"lines\":51"))
        #expect(text.contains("\"ms\":51"))
    }

    /// A part that fills while the next can't be opened: nothing writes to the closed part, and
    /// the full part stays.
    @Test func aRolloverThatCantOpenTheNextPartKeepsTheFullOne() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let opened = OSAllocatedUnfairLock(initialState: 0)
        let lateWrites = OSAllocatedUnfairLock(initialState: 0)
        let recorder = DiagnosticsRecorder(
            folder: folder, limits: .init(fileBytes: 300),
            writer: { handle, data in
                if opened.withLock({ $0 }) > 1 { lateWrites.withLock { $0 += 1 } }
                try handle.write(contentsOf: data)
            },
            opener: { url in
                let count = opened.withLock {
                    $0 += 1
                    return $0
                }
                if count > 1 { throw WriteFailed() }
                return try FileHandle(forWritingTo: url)
            })
        recorder.start()
        for index in 0..<10 { recorder.record("chat.open ms=\(index)", at: .now, sinceLaunch: index) }
        recorder.flush(wait: true)
        #expect(opened.withLock { $0 } == 2, "the full part, then a next that failed")
        recorder.record("chat.open ms=10", at: .now, sinceLaunch: 10)
        recorder.flush(wait: true)
        recorder.stop()
        recorder.flush(wait: true)
        #expect(lateWrites.withLock { $0 } == 0)
        let files = DiagnosticsRecorder.files(in: folder)
        #expect(files.count == 1)
        let text = try String(contentsOf: try #require(files.first).url, encoding: .utf8)
        #expect(text.contains("\"ms\":9"))
    }

    /// A write that fails after lines are in keeps the file, and counts the failing batch as lost.
    @Test func aFailedWriteKeepsWhatWasRecorded() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let clock = OSAllocatedUnfairLock(initialState: Date(timeIntervalSince1970: 1_000_000))
        let failing = OSAllocatedUnfairLock(initialState: false)
        let recorder = DiagnosticsRecorder(
            folder: folder,
            writer: { handle, data in
                if failing.withLock({ $0 }) { throw WriteFailed() }
                try handle.write(contentsOf: data)
            },
            clock: { clock.withLock { $0 } })
        recorder.start()
        recorder.record("chat.open ms=1", at: .now, sinceLaunch: 1)
        recorder.flush(wait: true)
        failing.withLock { $0 = true }
        recorder.record("chat.open ms=2", at: .now, sinceLaunch: 2)
        recorder.record("chat.open ms=3", at: .now, sinceLaunch: 3)
        recorder.flush(wait: true)
        let kept = DiagnosticsRecorder.files(in: folder)
        #expect(kept.count == 1, "the file with a line in it stays")
        let first = try String(contentsOf: try #require(kept.first).url, encoding: .utf8)
        #expect(first.contains("\"ms\":1"))

        clock.withLock { $0 += 61 }
        failing.withLock { $0 = false }
        recorder.record("chat.open ms=4", at: .now, sinceLaunch: 4)
        recorder.flush(wait: true)
        recorder.stop()
        recorder.flush(wait: true)
        let text = DiagnosticsRecorder.files(in: folder).compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
            .joined()
        #expect(text.contains("\"e\":\"diag.lost\",\"lines\":2"))
    }

    /// A launch that recorded and never reached its first frame: the next comes back with
    /// recording off, says why once, and turning it on again clears that.
    @MainActor @Test func aLaunchThatNeverFinishedStartingTurnsRecordingOff() throws {
        let suite = "HermesKitTests.DiagnosticsLaunch.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
        defer {
            Diagnostics.setRecording(false, defaults: defaults)
            Diagnostics.recorder = before
        }
        defaults.set(true, forKey: Diagnostics.recordKey)
        defaults.set(true, forKey: Diagnostics.startingKey)

        Diagnostics.restore(defaults: defaults)
        #expect(!Diagnostics.isRecording)
        #expect(!defaults.bool(forKey: Diagnostics.recordKey))
        #expect(defaults.bool(forKey: Diagnostics.turnedOffKey))
        #expect(!defaults.bool(forKey: Diagnostics.startingKey), "one launch off, not every one after")

        Diagnostics.setRecording(true, defaults: defaults)
        #expect(Diagnostics.isRecording)
        #expect(!defaults.bool(forKey: Diagnostics.turnedOffKey))
    }

    @Test func noAddressOrHostInPartsGetsIn() throws {
        let line = "rpc a=fe80::1 b=10.0.1 c=10.0.0.1 d=::1 e=host.local f=27.5 g=2001:db8::1"
        let json = try #require(DiagnosticsLine.json(line, at: .now, sinceLaunch: 0, session: "s"))
        for leaked in ["fe80", "10.0.1", "10.0.0.1", "::1", "host.local", "db8"] {
            #expect(!json.contains(leaked), "\(leaked) got in")
        }
        #expect(json.contains("\"f\":27.5"))
        #expect(json.contains("\"dropped\":6"))
        // One word stays: a host name without dots can't be told from the app's own words.
        let word = try #require(DiagnosticsLine.json("rpc host=mymac", at: .now, sinceLaunch: 0, session: "s"))
        #expect(word.contains("mymac"))
    }

    /// A host, a hex key or a base64 token is refused in every field that holds a word; the app's
    /// own names, a gateway method with two dots and a turn's UUID still get in.
    @Test func noHostOrTokenInAWordField() throws {
        let fields = [
            "method", "last", "sheet", "name", "screen", "kind", "link", "origin", "status", "via", "reason", "error",
        ]
        let refused = [
            "hermes.example.com", "3f9a1c0be47d2a85f6c19e0b7d3a4f52c8e1b06d",
            "Qm9iX2tleV8xMjM0NTY3ODkwYWJjZGVmZ2hpamtsbW5",
        ]
        #expect(refused[1].count == 40 && refused[2].count == 43)
        for field in fields {
            for value in refused {
                let line = "rpc \(field)=\(value)"
                let json = try #require(DiagnosticsLine.json(line, at: .now, sinceLaunch: 0, session: "s"))
                #expect(!json.contains(value), "\(value) got into \(field)")
                #expect(json.contains("\"dropped\":1"))
            }
        }
        let kept = [
            "method=session.events.since", "last=chat.open,ui.chat_open", "reason=timed_out",
            "id=6F9619FF-8B86-D011-B42D-00C04FC964FF",
        ]
        for part in kept {
            let json = try #require(DiagnosticsLine.json("rpc \(part)", at: .now, sinceLaunch: 0, session: "s"))
            #expect(!json.contains("dropped"), "\(part) was dropped")
        }
    }

    /// A chat's tag in the file is hashed again with the device's key: the same chat gives the same
    /// tag, and the tag `Trace.tag` gives, which anyone can work out from a name, isn't there.
    @Test func tagsInTheFileCantBeWorkedOutFromAName() throws {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let saltFile = folder.appending(path: "key")
        let recorder = DiagnosticsRecorder(folder: folder.appending(path: "Diagnostics"), saltFile: saltFile)
        let tag = Trace.tag("atlas")
        recorder.start()
        recorder.record("chat.open chat=\(tag) ms=1", at: .now, sinceLaunch: 1)
        recorder.record("ui.chat_open chat=\(tag) from=\(Trace.tag("forge"))", at: .now, sinceLaunch: 2)
        recorder.stop()
        recorder.flush(wait: true)
        let text = DiagnosticsRecorder.files(in: folder.appending(path: "Diagnostics"))
            .compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }.joined()
        #expect(!text.contains(tag))
        let key = SymmetricKey(data: try Data(contentsOf: saltFile))
        let salted = DiagnosticsLine.salted(tag, with: key)
        #expect(text.components(separatedBy: salted).count == 3, "the same chat, the same tag")
        // The key stays beside the folder, never in it.
        #expect(DiagnosticsRecorder.files(in: folder.appending(path: "Diagnostics")).allSatisfy { $0.url != saltFile })
        #expect(DiagnosticsRecorder.salt(at: saltFile).map { $0 == key } == true, "the same key next launch")
    }

    @Test func aTurnAcrossGoingAwayIsNoStall() {
        var detector = StallDetector()
        detector.woke(at: .seconds(10))
        detector.dropTurn()
        #expect(detector.slept(at: .seconds(3_610)) == nil)
        #expect(detector.check(at: .seconds(3_611)) == nil)
        detector.woke(at: .seconds(4_000))
        #expect(detector.slept(at: .milliseconds(4_000_150)) == .milliseconds(150))
    }

    /// An iPhone app that isn't active may be suspended mid-turn: its turns aren't stalls.
    @Test func awayTurnsAreNotTimed() {
        var detector = StallDetector()
        detector.isAway = true
        detector.woke(at: .seconds(1))
        #expect(detector.check(at: .seconds(900)) == nil)
        #expect(detector.slept(at: .seconds(901)) == nil)
        detector.isAway = false
        detector.woke(at: .seconds(1_000))
        #expect(detector.slept(at: .milliseconds(1_000_120)) == .milliseconds(120))
    }

    @Test func busyTimeAndTurnsAddUpUntilTaken() {
        var detector = StallDetector()
        detector.woke(at: .milliseconds(0))
        _ = detector.slept(at: .milliseconds(30))
        detector.woke(at: .milliseconds(100))
        _ = detector.slept(at: .milliseconds(250))
        let taken = detector.takeBusy()
        #expect(taken.busy == .milliseconds(180) && taken.turns == 2)
        #expect(detector.takeBusy().turns == 0)
    }

    /// `verbose` lines go to the file alone: not the system log's ring a problem report reads.
    @Test func verboseLinesGoOnlyToTheFile() {
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let before = Diagnostics.recorder
        let recorder = DiagnosticsRecorder(folder: folder)
        Diagnostics.recorder = recorder
        defer { Diagnostics.recorder = before }
        recorder.start()
        let marker = "n=\(Int.random(in: 1_000_000...9_999_999))"
        Trace.verbose("ui.verbose_test", marker)
        recorder.stop()
        recorder.flush(wait: true)
        #expect(!Trace.recent(within: 60).contains { $0.text.contains(marker) })
        let text = DiagnosticsRecorder.files(in: folder).compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
            .joined()
        #expect(text.contains("ui.verbose_test"))
    }
}
