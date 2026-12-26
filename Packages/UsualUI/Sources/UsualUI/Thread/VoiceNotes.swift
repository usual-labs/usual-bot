import AVFoundation
import Foundation
import HermesKit
import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// Records a voice note for the message box, separate from dictation: the recording itself goes
/// to the Bot, as a file, and the Bot's own speech-to-text writes down what it says
/// (`VoiceNote`). Recorded on the device as 16 kHz AAC, as gateway dictation is.
@MainActor @Observable final class VoiceNoteRecorder {
    enum Phase: Equatable { case idle, starting, recording }

    /// What the Bot's speech-to-text made of a note waiting in the box.
    enum Transcript: Equatable {
        case pending
        case heard(String)
        /// Nothing was said in it: it goes as audio alone.
        case silent
        /// The gateway couldn't transcribe it, and why. Sending tries once more, as the reason may
        /// be gone by then (a note recorded offline).
        case failed(String)
    }

    struct Problem: Equatable {
        let message: String
        let showsSettings: Bool
    }

    /// A short note: five minutes, then it stops by itself and goes in the box.
    nonisolated static let limit: Double = 300

    private(set) var phase = Phase.idle
    /// Microphone levels, newest last, for the bars.
    private(set) var levels: [Double] = []
    private(set) var seconds: Double = 0
    var problem: Problem?
    private(set) var transcripts: [Attachment.ID: Transcript] = [:]
    private(set) var durations: [Attachment.ID: Double] = [:]
    /// A message is waiting for its note's transcript before it goes.
    private(set) var isSending = false

    @ObservationIgnored private var recording: GatewayRecording?
    @ObservationIgnored private var ticker: Task<Void, Never>?
    @ObservationIgnored private var jobs: [Attachment.ID: Task<String?, Never>] = [:]
    @ObservationIgnored private var add: (([Attachment]) -> Void)?
    @ObservationIgnored private var transcriber: GatewayTranscriber?
    @ObservationIgnored private var profile: String?
    /// iPhone: a call or the app leaving the screen stops the microphone (there's no background
    /// audio), so the note stops there and keeps what it has.
    @ObservationIgnored private var observers: [any NSObjectProtocol] = []

    var isRecording: Bool { phase != .idle }

    /// Asks for the microphone the first time, then records. `add` takes the note when it stops.
    func start(transcriber: GatewayTranscriber?, profile: String?, add: @escaping ([Attachment]) -> Void) {
        guard phase == .idle else { return }
        problem = nil
        phase = .starting
        self.add = add
        self.transcriber = transcriber
        self.profile = profile
        Task {
            let denied = await Dictation.permissionProblem(speech: false)
            // Cancelled while the system asked.
            guard phase == .starting else { return }
            if let denied {
                phase = .idle
                problem = Problem(message: denied, showsSettings: true)
                return
            }
            begin()
        }
    }

    private func begin() {
        do {
            recording = try GatewayRecording(onPCM: { _ in }, onLevel: { [weak self] level in self?.heard(level) })
        } catch {
            phase = .idle
            let message =
                (error as? GatewayRecording.Problem)?.message
                ?? String(localized: "The microphone didn't start: \(error.localizedDescription)")
            problem = Problem(message: message, showsSettings: false)
            return
        }
        levels = []
        seconds = 0
        phase = .recording
        AccessibilityNotification.Announcement(String(localized: "Recording a voice note")).post()
        watchForInterruptions()
        ticker = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(250))
                guard let self, let recording = self.recording else { return }
                if !recording.keepListening() {
                    stopEarly(String(localized: "The microphone stopped. The recording is kept."))
                    return
                }
                seconds = recording.seconds
                if seconds >= Self.limit {
                    finish()
                    return
                }
            }
        }
    }

    private func watchForInterruptions() {
        #if os(iOS)
            let center = NotificationCenter.default
            observers = [
                center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) {
                    [weak self] note in
                    let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                    guard type == AVAudioSession.InterruptionType.began.rawValue else { return }
                    MainActor.assumeIsolated {
                        self?.stopEarly(
                            String(localized: "Stopped for a call or another app. The recording is kept."))
                    }
                },
                center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) {
                    [weak self] _ in
                    MainActor.assumeIsolated {
                        self?.stopEarly(
                            String(
                                localized: "Stopped when Usual Bot left the screen. The recording is kept."))
                    }
                },
            ]
        #endif
    }

    private func stopWatching() {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers = []
    }

    /// Keeps what was recorded before the microphone was taken, and says why it stopped.
    private func stopEarly(_ why: String) {
        guard phase == .recording else { return }
        finish()
        if problem == nil { problem = Problem(message: why, showsSettings: false) }
        AccessibilityNotification.Announcement(why).post()
    }

    private func heard(_ level: Double) {
        levels.append(level)
        if levels.count > 240 { levels.removeFirst(levels.count - 240) }
    }

    /// Stops and puts the note in the box, where it waits for Send.
    func finish() {
        guard phase == .recording, let recording else { return cancel() }
        stopWatching()
        ticker?.cancel()
        ticker = nil
        recording.stop()
        self.recording = nil
        phase = .idle
        let length = recording.seconds
        defer { try? FileManager.default.removeItem(at: recording.file) }
        guard length >= 0.5, let data = try? Data(contentsOf: recording.file) else {
            problem = Problem(
                message: String(localized: "Too short to keep. Record a little more."),
                showsSettings: false)
            add = nil
            return
        }
        let note = Attachment(name: VoiceNote.fileName, data: data)
        durations[note.id] = length
        transcribe(note)
        add?([note])
        add = nil
        AccessibilityNotification.Announcement(String(localized: "Voice note added")).post()
    }

    /// Stops and throws the recording away.
    func cancel() {
        stopWatching()
        ticker?.cancel()
        ticker = nil
        if let recording {
            recording.stop()
            try? FileManager.default.removeItem(at: recording.file)
        }
        recording = nil
        phase = .idle
        add = nil
    }

    /// Starts on the Bot's speech-to-text as soon as the note is made, so it's usually back by Send.
    private func transcribe(_ note: Attachment) {
        guard let transcriber else {
            transcripts[note.id] = .failed(String(localized: "No gateway to transcribe it."))
            return
        }
        let id = note.id
        let data = note.data
        let profile = profile
        transcripts[id] = .pending
        jobs[id] = Task { [weak self] in
            do {
                let words = try await transcriber.transcribe(
                    data, mimeType: GatewayRecording.mimeType, profile: profile)
                self?.transcripts[id] = words.isEmpty ? .silent : .heard(words)
                return words.isEmpty ? nil : words
            } catch {
                self?.transcripts[id] = .failed(AppModel.describe(error))
                return nil
            }
        }
    }

    /// The message to send with `files`: with its voice note's transcript, once that's back.
    func message(_ text: String, with files: [Attachment]) async -> String {
        guard let note = files.first(where: { VoiceNote.isVoiceNote($0.name) }), jobs[note.id] != nil else {
            return text
        }
        isSending = true
        defer { isSending = false }
        if case .failed = transcripts[note.id] { transcribe(note) }
        guard let job = jobs[note.id] else { return text }
        return VoiceNote.message(text, transcript: await job.value)
    }

    /// Whether `files` already hold a note: a message takes one.
    static func hasNote(_ files: [Attachment]) -> Bool {
        files.contains { VoiceNote.isVoiceNote($0.name) }
    }

    /// "1:05": minutes and seconds.
    nonisolated static func clock(_ seconds: Double) -> String {
        let whole = max(0, Int(seconds.rounded(.down)))
        return String(format: "%d:%02d", whole / 60, whole % 60)
    }
}

// MARK: - Recording row

/// The ✕ that starts the row while a voice note records: the recording goes.
struct VoiceNoteCancelButton: View {
    let recorder: VoiceNoteRecorder

    var body: some View {
        Button {
            recorder.cancel()
            AccessibilityNotification.Announcement(String(localized: "Voice note discarded")).post()
        } label: {
            ComposerGlyph(systemImage: "xmark", scale: 12)
        }
        .composerGlass()
        .tip("Discard voice note", hint: false)
        .accessibilityLabel(Text("Discard voice note"))
    }
}

/// How long the note is so far, and how loud, between the ✕ and Stop.
struct VoiceNoteLevels: View {
    let recorder: VoiceNoteRecorder
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 8) {
            Circle()
                .fill(Color.red)
                .frame(width: 8, height: 8)
                .opacity(recorder.phase == .recording ? 1 : 0.3)
            Text(VoiceNoteRecorder.clock(recorder.seconds))
                .scaledFont(size: 13).monospacedDigit()
                .foregroundStyle(Theme.ink)
            DictationWaveform(levels: reduceMotion ? [] : recorder.levels)
                .accessibilityHidden(true)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Recording a voice note"))
        .accessibilityValue(Text(VoiceNoteRecorder.clock(recorder.seconds)))
    }
}

/// Stops the recording and puts the note in the box, to send with Send.
struct VoiceNoteStopButton: View {
    let recorder: VoiceNoteRecorder

    var body: some View {
        Button {
            recorder.finish()
        } label: {
            ComposerGlyph(systemImage: "stop.fill", scale: 11)
        }
        .composerGlass()
        .disabled(recorder.phase != .recording)
        .tip("Stop recording", hint: false)
        .accessibilityLabel(Text("Stop recording"))
        .accessibilityHint(Text("Adds it to your message"))
    }
}

// MARK: - The chip

/// A voice note waiting in the box: its length, and what the Bot's speech-to-text heard in it.
struct VoiceNoteTile: View {
    let attachment: Attachment
    let recorder: VoiceNoteRecorder?

    var body: some View {
        let length = recorder?.durations[attachment.id].map(VoiceNoteRecorder.clock)
        let transcript = recorder?.transcripts[attachment.id]
        HStack(spacing: 8) {
            Image(systemName: "waveform")
                .scaledFont(size: 15)
                .foregroundStyle(Theme.secondaryInk)
            VStack(alignment: .leading, spacing: 1) {
                Text(length.map { String(localized: "Voice note, \($0)") } ?? String(localized: "Voice note"))
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                if let line = Self.line(for: transcript) {
                    Text(line)
                        .scaledFont(size: 11)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: 220, alignment: .leading)
            .fixedSize(horizontal: true, vertical: false)
        }
        .padding(.leading, 12)
        .padding(.trailing, 20)
        .padding(.vertical, 6)
        .zoomedFrame(minHeight: 40)
        .background(Theme.selection, in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            Text(length.map { String(localized: "Voice note, \($0)") } ?? String(localized: "Voice note"))
        )
        .accessibilityValue(Text(Self.line(for: transcript) ?? ""))
    }

    static func line(for transcript: VoiceNoteRecorder.Transcript?) -> String? {
        switch transcript {
        case .pending: String(localized: "Transcribing…")
        case .heard(let words): "\u{201C}\(words)\u{201D}"
        case .silent: String(localized: "No words heard. It goes as audio only.")
        case .failed(let why): String(localized: "Not transcribed: \(why) Send tries again.")
        case nil: nil
        }
    }
}
