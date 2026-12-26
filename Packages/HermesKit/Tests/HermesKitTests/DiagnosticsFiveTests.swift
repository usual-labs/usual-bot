import Foundation
import Testing

@testable import HermesKit

/// The five questions a diagnostics export answers: how the last run ended, what a freeze was
/// doing, how things moved, what the new features did, and one health line a session.
@Suite(.serialized) struct DiagnosticsFiveTests {
    private static func folder() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "DiagnosticsFiveTests-\(UUID().uuidString)")
            .appending(path: "Diagnostics")
    }

    private static func lines(in folder: URL) -> [[String: Any]] {
        DiagnosticsRecorder.files(in: folder).filter { $0.url.pathExtension == "jsonl" }
            .flatMap { file in
                (try? String(contentsOf: file.url, encoding: .utf8))?.split(separator: "\n").compactMap { line in
                    try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
                } ?? []
            }
            .sorted { ($0["t"] as? String ?? "") < ($1["t"] as? String ?? "") }
    }

    @Test func aStallSaysWhatTheFreezeWasDoing() {
        Diagnostics.showing("chat")
        Diagnostics.work("idle")
        let context = Diagnostics.context
        let fields = Set(context.split(separator: " ").map { $0.split(separator: "=").first.map(String.init) ?? "" })
        #expect(fields.contains("phase"), "\(context)")
        #expect(fields.contains("ages"), "\(context)")
        #expect(fields.contains("built") && fields.contains("row_bodies"), "\(context)")
        #expect(context.contains("phase=idle"), "\(context)")
    }

    @MainActor @Test func aLaunchRecordsHowTheLastRunEnded() throws {
        let suite = "HermesKitTests.DiagnosticsFive.\(UUID().uuidString)"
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
        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        Diagnostics.recorder.flush(wait: true)
        let names = Self.lines(in: folder).compactMap { $0["e"] as? String }
        #expect(names.filter { $0 == "launch.this" }.count == 1, "\(names)")
        #expect(names.contains("launch.previous"), "\(names)")
        #expect(names.contains("launch.this"), "\(names)")
        let previous = try #require(Self.lines(in: folder).first { $0["e"] as? String == "launch.previous" })
        #expect(previous["phase"] as? String == "none")
        #expect(previous["crash"] != nil)
    }

    /// Ended in the background, after a memory warning, after an update: each survives a relaunch.
    @MainActor @Test func thePreviousRunSurvivesARelaunch() throws {
        let suite = "HermesKitTests.DiagnosticsFiveRun.\(UUID().uuidString)"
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

        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        #expect(Diagnostics.isRecording)
        Diagnostics.phase("background")
        Diagnostics.memoryWarning()
        let kept = try #require(PreviousRun.read(beside: folder))
        #expect(kept.phase == "background")
        #expect(kept.memoryWarning)
        // A relaunch leaves the file; turning recording off deletes it.
        Diagnostics.recorder.stop()
        Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
        defaults.set(true, forKey: Diagnostics.recordKey)
        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        Diagnostics.recorder.flush(wait: true)
        let previous = try #require(
            Self.lines(in: folder).last { $0["e"] as? String == "launch.previous" })
        #expect(previous["phase"] as? String == "background")
        #expect(previous["memory_warning"] as? Bool == true)

        Diagnostics.askedToTerminate()
        var planted = try #require(PreviousRun.read(beside: folder))
        planted.build = "1"
        PreviousRun.write(planted, beside: folder)
        Diagnostics.recorder.stop()
        Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        Diagnostics.recorder.flush(wait: true)
        let updated = try #require(
            Self.lines(in: folder).last { $0["e"] as? String == "launch.previous" })
        #expect(updated["build_then"] as? String == "1" || (updated["build_then"] as? Int) == 1)
        #expect(updated["terminate"] as? Bool == true)
    }

    @Test func aMadeUpSessionSummaryHasItsNumbers() {
        var health = SessionHealth(build: "14")
        health.addForeground(120)
        health.stall(100)
        health.stall(200)
        health.stall(400)
        health.hang()
        health.noteBuilt(10)
        health.noteBuilt(40)
        health.noteMemory(50)
        health.noteMemory(80)
        health.chat()
        health.reply()
        health.reply()
        let fields = Diagnostics.summaryFields(health)
        #expect(fields.contains("fg_min=2.0"))
        #expect(fields.contains("stalls=3"))
        #expect(fields.contains("stall_p50=200"))
        #expect(fields.contains("stall_worst=400"))
        #expect(fields.contains("hangs=1"))
        #expect(fields.contains("built_max=40"))
        #expect(fields.contains("chats=1"))
        #expect(fields.contains("replies=2"))
        #expect(fields.contains("build=14"))
    }

    @Test func newEventFieldsStayNumbersAndTheAppsWords() throws {
        let lines = [
            "launch.previous phase=background since_hb_ms=120 memory_warning=true terminate=false build_then=12 build_now=14 os_then=26.1 os_now=26.2 boot_same=true mem_mb=80.5 crash=unclean",
            "launch.this opener=person state=active",
            "perf.stall ms=230 phase=opening built=36 row_bodies=12 last=chat.open,ui.chat_open ages=12,40",
            "ui.keyboard kind=show stage=start ms=250 height=336",
            "ui.box from=40 to=72 animating=true",
            "ui.jump pt=80 dir=up since_ms=16",
            "call.began engine=gpt_live",
            "call.ended reason=silence",
            "dictation.phase phase=audio ms=12",
            "chat.earlier stage=press",
            "chat.earlier stage=placed rows=72 ms=40",
            "draft.editor state=open",
            "picture.pile n=3",
            "session.summary fg_min=2.0 stalls=3 stall_p50=200 hangs=1 chats=1 replies=2 build=14",
        ]
        for line in lines {
            let json = try #require(DiagnosticsLine.json(line, at: .now, sinceLaunch: 0, session: "s"), "\(line)")
            #expect(!json.contains("dropped"), "\(line) -> \(json)")
        }
        let leaky = try #require(
            DiagnosticsLine.json(
                "call.began engine=gpt_live name=Alice path=/Users/x host=hermes.example.com",
                at: .now, sinceLaunch: 0, session: "s"))
        // One word still fits (`name=Alice`): `Trace`'s rule for callers keeps names out.
        #expect(!leaky.contains("Users") && !leaky.contains("example") && !leaky.contains("/Users"))
    }

    /// Off, none of the new recording runs: no previous-run file, no summary, no observers' writes.
    @MainActor @Test func offNothingNewRuns() throws {
        let suite = "HermesKitTests.DiagnosticsFiveOff.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let folder = Self.folder()
        defer { try? FileManager.default.removeItem(at: folder.deletingLastPathComponent()) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
        defer { Diagnostics.recorder = before }
        defaults.set(false, forKey: Diagnostics.recordKey)
        Diagnostics.restore(defaults: defaults)
        #expect(!Diagnostics.isRecording)
        Diagnostics.phase("background")
        Diagnostics.memoryWarning()
        Diagnostics.askedToTerminate()
        var built = false
        Diagnostics.note("call.began", "engine=\({ built = true; return "gateway" }())")
        Diagnostics.work("call")
        #expect(!built)
        #expect(!FileManager.default.fileExists(atPath: folder.path(percentEncoded: false)))
        #expect(
            !FileManager.default.fileExists(
                atPath: PreviousRun.url(beside: folder).path(percentEncoded: false)))
    }

    /// Turning recording off deletes the run file, so turning it on later is not a death.
    @MainActor @Test func turningRecordingOffDeletesTheRunFile() throws {
        let suite = "HermesKitTests.DiagnosticsFiveStop.\(UUID().uuidString)"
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
        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        #expect(FileManager.default.fileExists(atPath: PreviousRun.url(beside: folder).path(percentEncoded: false)))
        Diagnostics.setRecording(false, defaults: defaults)
        #expect(!FileManager.default.fileExists(atPath: PreviousRun.url(beside: folder).path(percentEncoded: false)))
        Diagnostics.setRecording(true, defaults: defaults)
        Diagnostics.recorder.flush(wait: true)
        let names = Self.lines(in: folder).compactMap { $0["e"] as? String }
        #expect(names.filter { $0 == "launch.previous" }.count == 1, "\(names)")
    }

    /// A minute sample rewrites the live file and does not add another jsonl summary.
    @MainActor @Test func aMinuteKeepsOneSummary() throws {
        let suite = "HermesKitTests.DiagnosticsFiveSummary.\(UUID().uuidString)"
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
        Diagnostics.restore(defaults: defaults)
        Diagnostics.launched(defaults: defaults)
        Diagnostics.sample("minute")
        Diagnostics.sample("minute")
        Diagnostics.recorder.flush(wait: true)
        let summaries = Self.lines(in: folder).filter { $0["e"] as? String == "session.summary" }
        #expect(summaries.isEmpty, "\(summaries)")
        #expect(
            FileManager.default.fileExists(
                atPath: SessionHealth.liveURL(beside: folder).path(percentEncoded: false)))
        Diagnostics.phase("background")
        Diagnostics.recorder.flush(wait: true)
        let written = Self.lines(in: folder).filter { $0["e"] as? String == "session.summary" }
        #expect(written.count == 1, "\(written)")
    }
}
