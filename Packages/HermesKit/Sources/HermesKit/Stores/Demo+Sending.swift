#if DEBUG
    import Foundation

    /// More ways to send, already sent: a long paste in Forge's chat and a voice note in Tutor's.
    enum DemoSending {
        static let pastePath = "/home/hermes/.hermes/profiles/forge/attachments/pasted_content_20261207-221804_4f2a.txt"
        static let voiceNotePath = "/home/hermes/.hermes/profiles/tutor/attachments/Voice note.m4a"
        static let voiceNoteWords = "Ik wil graag een koffie met melk, alstublieft."

        /// Last night's build log, pasted: long enough to go as a file.
        static let pastedLog = (1...46).map { line in
            switch line {
            case 41: "error: No signing certificate \"Apple Distribution\" found (expired 2026-12-06)"
            case 42: "error: Signing for \"UsualBot\" requires a development team."
            case 46: "** ARCHIVE FAILED ** (exit 65)"
            default:
                "[22:\(String(format: "%02d", line)):0\(line % 10)] CompileSwift normal arm64 Sources/Feature\(line).swift"
            }
        }.joined(separator: "\n")

        /// You pasted the log and asked; Forge read it whole.
        static var pasteTurn: [HistoryMessage] {
            [
                HistoryMessage(
                    role: "user",
                    text: "Why did last night's archive fail?\n\n" + AttachmentRef(kind: .file, path: pastePath).line),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        Everything compiled; the archive failed at signing. The **Apple Distribution** \
                        certificate expired on 6 December (line 41). Renew it in your developer account, \
                        then run the nightly again.
                        """),
            ]
        }

        /// You said a sentence for Tutor to check; the Bot's speech-to-text wrote it down.
        static var voiceNoteTurn: [HistoryMessage] {
            [
                HistoryMessage(
                    role: "user",
                    text: VoiceNote.message("Did I say this right?", transcript: voiceNoteWords) + "\n"
                        + AttachmentRef(kind: .file, path: voiceNotePath).line),
                HistoryMessage(
                    role: "assistant",
                    text: """
                        Very close! *Melk* was perfect. Say **alstublieft** as *al-stu-bleeft*, with the \
                        stress on *bleeft*, and it's spot on.
                        """),
            ]
        }

        /// The voice note's sound, spoken on this device the first time it's played.
        static var makers: [String: @Sendable () async -> Data?] {
            [voiceNotePath: { await DemoMedia.voiceMemo(voiceNoteWords) }]
        }
    }
#endif
