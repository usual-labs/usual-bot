import Foundation
import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// A long paste goes as a text file rather than into the box, where it would bury what you write
/// around it. The Bot still reads all of it: Hermes puts a text file's contents in the message, or
/// for a very long one says where it is to read.
enum PastedText {
    /// Hermes's own desktop app makes a file of a paste over 3,000 characters
    /// (`large-paste.ts`), so the same paste goes the same way from both.
    nonisolated static let characterLimit = 3_000
    /// The box shows 8 lines; 40 short ones, such as a log, bury it under 3,000 characters.
    nonisolated static let lineLimit = 40

    nonisolated static func isLong(_ text: String) -> Bool {
        if text.count > characterLimit { return true }
        var lines = 1
        for character in text where character.isNewline {
            lines += 1
            if lines > lineLimit { return true }
        }
        return false
    }

    /// Hermes's desktop app names a paste `pasted_content_<stamp>.txt` and shows it as pasted, so
    /// one sent from either app reads as one in both. The gateway may add `-2` for a second.
    nonisolated static func isPasted(_ path: String) -> Bool {
        let name = (path as NSString).lastPathComponent.lowercased()
        return name.hasPrefix("pasted_content_") && name.hasSuffix(".txt")
    }

    nonisolated static func attachment(_ text: String, at date: Date = .now) -> Attachment {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        let stamp = formatter.string(from: date)
        let tag = UUID().uuidString.prefix(4).lowercased()
        return Attachment(name: "pasted_content_\(stamp)_\(tag).txt", data: Data(text.utf8))
    }

    /// `message` with pastes back in it as text, after what you wrote, for when they can't go as
    /// files now.
    nonisolated static func inline(_ message: String, _ pastes: [Attachment]) -> String {
        let texts = pastes.map { String(decoding: $0.data, as: UTF8.self) }
        let words = message.trimmingCharacters(in: .whitespacesAndNewlines)
        return ((words.isEmpty ? [] : [message]) + texts).joined(separator: "\n\n")
    }

    /// What one change to the box added, and where: `nil` unless it only grew or replaced a stretch.
    struct Insertion: Equatable {
        let text: String
        /// Characters into the old text where it went.
        let offset: Int
    }

    nonisolated static func insertion(from old: String, to new: String) -> Insertion? {
        guard new.count > old.count else { return nil }
        let before = Array(old)
        let after = Array(new)
        var prefix = 0
        while prefix < before.count, before[prefix] == after[prefix] { prefix += 1 }
        var suffix = 0
        while suffix < before.count - prefix, before[before.count - 1 - suffix] == after[after.count - 1 - suffix] {
            suffix += 1
        }
        return Insertion(text: String(after[prefix..<(after.count - suffix)]), offset: prefix)
    }

    /// The first line with words on it, and how big it is, for its chip.
    nonisolated static func summary(of data: Data) -> (firstLine: String, size: String) {
        let text = String(decoding: data, as: UTF8.self)
        let first =
            text.split(whereSeparator: \.isNewline).lazy
            .map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty } ?? ""
        let lines = text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).count
        let bytes = ByteCountFormatter.string(fromByteCount: Int64(data.count), countStyle: .file)
        return (String(first.prefix(120)), String(localized: "\(lines) lines, \(bytes)"))
    }
}

/// Watches the message box for a long paste, and keeps what ⌘Z needs to put it back inline.
@MainActor @Observable final class LongPaste {
    struct Undo: Equatable {
        let attachmentID: Attachment.ID
        /// The box before the paste, as it's left once the paste is a file.
        let before: String
        /// The box with the paste in it.
        let after: String
    }

    struct Pasted {
        let attachment: Attachment
        /// What the box goes back to.
        let restore: String
        /// Where the cursor goes, in characters.
        let cursor: Int
    }

    /// Set right after a long paste; anything typed since ends it.
    private(set) var undo: Undo?
    /// Text the app put in the box itself (a draft, a prefill, dictation), which isn't a paste.
    @ObservationIgnored private var expected: String?
    /// The conversation (and whether it's an edit) the box last showed: its text arriving isn't a paste.
    @ObservationIgnored private var owner: String?

    /// Starts over for a conversation, or an edit in it.
    func begin(_ owner: String) {
        self.owner = owner
        expected = nil
        if undo != nil { undo = nil }
    }

    /// The app is about to put `text` in the box.
    func expect(_ text: String) { expected = text }

    func forgetUndo() {
        if undo != nil { undo = nil }
    }

    /// The box changed from `old` to `new`. A long paste comes back as a file to attach, with the
    /// text to put back in the box. `typing`: the box has focus and nothing else is writing to it.
    func changed(from old: String, to new: String, owner: String, typing: Bool) -> Pasted? {
        if let expected, expected == new {
            self.expected = nil
            return nil
        }
        expected = nil
        guard self.owner == owner else {
            begin(owner)
            return nil
        }
        forgetUndo()
        guard typing, let insertion = PastedText.insertion(from: old, to: new), PastedText.isLong(insertion.text)
        else { return nil }
        let attachment = PastedText.attachment(insertion.text)
        undo = Undo(attachmentID: attachment.id, before: old, after: new)
        expected = old
        return Pasted(attachment: attachment, restore: old, cursor: insertion.offset)
    }

    /// ⌘Z right after a paste: the text to put back, while the box and the file are as the paste left them.
    func takeUndo(text: String, attachments: [Attachment]) -> Undo? {
        guard let undo, text == undo.before, attachments.contains(where: { $0.id == undo.attachmentID }) else {
            forgetUndo()
            return nil
        }
        self.undo = nil
        expected = undo.after
        return undo
    }
}

// MARK: - The chip

/// A paste waiting in the box: its first line and size. It opens to read or change the text, or
/// to put it back in the message.
struct PastedTextTile: View {
    let attachment: Attachment
    /// New text for the file; empty removes it.
    let save: (String) -> Void
    let putBack: (String) -> Void
    @State private var open = false

    var body: some View {
        let summary = PastedText.summary(of: attachment.data)
        Button {
            open = true
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "text.alignleft")
                    .scaledFont(size: 15)
                    .foregroundStyle(Theme.secondaryInk)
                VStack(alignment: .leading, spacing: 1) {
                    Text(summary.firstLine.isEmpty ? String(localized: "Pasted text") : summary.firstLine)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                    Text("Pasted text, \(summary.size)")
                        .scaledFont(size: 11)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                }
                .frame(maxWidth: 200, alignment: .leading)
                .fixedSize(horizontal: true, vertical: false)
            }
            .padding(.leading, 12)
            .padding(.trailing, 20)
            .zoomedFrame(minHeight: 40)
            .background(Theme.selection, in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.clickable)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Pasted text, \(summary.size): \(summary.firstLine)"))
        .accessibilityHint(Text("Opens it to read, change or put back"))
        .sheet(isPresented: $open) {
            PastedTextSheet(text: String(decoding: attachment.data, as: UTF8.self), save: save, putBack: putBack)
        }
    }
}

extension AttachmentChips {
    /// A long paste and a voice note get chips of their own; other files show as they're sent.
    @ViewBuilder func chipTile(_ attachment: Attachment) -> some View {
        if let putBack, PastedText.isPasted(attachment.name) {
            PastedTextTile(
                attachment: attachment,
                save: { text in
                    guard let index = attachments.firstIndex(where: { $0.id == attachment.id }) else { return }
                    if text.isEmpty {
                        attachments.remove(at: index)
                    } else {
                        attachments[index] = Attachment(name: attachment.name, data: Data(text.utf8))
                    }
                },
                putBack: { putBack(attachment, $0) })
        } else if VoiceNote.isVoiceNote(attachment.name) {
            VoiceNoteTile(attachment: attachment, recorder: voiceNotes)
        } else if let video = videos?.ready[attachment.id] {
            VideoChip(
                name: attachment.name, still: video.still, seconds: video.seconds,
                state: .ready(bytes: attachment.data.count))
        } else {
            AttachmentTile(
                kind: attachment.kind, name: attachment.name, imageData: attachment.data, view: viewing(attachment))
        }
    }
}

/// The pasted text, to read or change before it goes, or to put back in the message.
private struct PastedTextSheet: View {
    @State var text: String
    let save: (String) -> Void
    let putBack: (String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .textInputTint()
                .font(.system(.callout, design: .monospaced))
                .scrollContentBackground(.hidden)
                .padding(8)
                .background(Theme.window)
                .navigationTitle("Pasted Text")
                #if os(iOS)
                    .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") {
                            save(text)
                            dismiss()
                        }
                    }
                }
                .safeAreaInset(edge: .bottom) {
                    HStack {
                        Button("Put Back in Message", systemImage: "arrow.uturn.backward") {
                            putBack(text)
                            dismiss()
                        }
                        .buttonStyle(.clickable(.bordered))
                        Spacer(minLength: 0)
                    }
                    .padding(12)
                }
        }
        #if os(macOS)
            .frame(minWidth: 560, idealWidth: 640, minHeight: 420, idealHeight: 520)
        #endif
    }
}

// MARK: - ⌘Z

extension View {
    /// ⌘Z right after a long paste puts it back in the box. The Mac's Edit menu takes ⌘Z before the
    /// field sees it, so this watches the key itself, as `pastesAttachments` does for ⌘V.
    func undoesLongPaste(enabled: Bool, undo: @escaping () -> Bool) -> some View {
        #if os(macOS)
            background(
                UndoPasteMonitor(enabled: enabled, undo: undo)
                    .frame(width: 0, height: 0).accessibilityHidden(true))
        #else
            background {
                if enabled {
                    Button(String(localized: "Put Back Pasted Text")) { _ = undo() }
                        .keyboardShortcut("z", modifiers: .command)
                        .opacity(0)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
        #endif
    }
}

#if os(macOS)
    extension PastedText {
        /// ⌘Z, with no other modifier.
        static func isUndo(_ event: NSEvent) -> Bool {
            event.modifierFlags.intersection([.command, .shift, .option, .control]) == .command
                && event.shortcutCharacters?.lowercased() == "z"
        }
    }

    private struct UndoPasteMonitor: NSViewRepresentable {
        let enabled: Bool
        let undo: () -> Bool

        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            context.coordinator.view = view
            updateNSView(view, context: context)
            context.coordinator.start()
            return view
        }

        func updateNSView(_ view: NSView, context: Context) {
            context.coordinator.enabled = enabled
            context.coordinator.undo = undo
        }

        static func dismantleNSView(_ view: NSView, coordinator: Coordinator) {
            coordinator.stop()
        }

        func makeCoordinator() -> Coordinator { Coordinator() }

        @MainActor final class Coordinator {
            weak var view: NSView?
            var enabled = false
            var undo: () -> Bool = { false }
            private var monitor: Any?

            func start() {
                monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                    let handled = MainActor.assumeIsolated { self?.handle(event) ?? false }
                    return handled ? nil : event
                }
            }

            func stop() {
                if let monitor { NSEvent.removeMonitor(monitor) }
                monitor = nil
            }

            private func handle(_ event: NSEvent) -> Bool {
                guard enabled, let window = view?.window, event.window === window,
                    PastedText.isUndo(event)
                else { return false }
                return undo()
            }
        }
    }
#endif
