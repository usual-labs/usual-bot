import Foundation
import HermesKit
import Observation
import SwiftUI

/// Push-to-talk from anywhere on the Mac: while the key is held the microphone listens, as
/// dictation does (On-device or the gateway, from Settings › Voice), and letting go sends what it
/// heard to one Bot or room. The reply comes as any other: in the chat, the ⌥Space panel and a
/// notification, and read aloud if Settings asks. The app shell owns the key and the floating
/// pill (`PushToTalkPill`); this owns the listening and the sending.
@MainActor
@Observable
public final class PushToTalk {
    public enum Phase: Equatable {
        case idle
        case listening
        /// Let go: the last words are coming, or the chat is opening.
        case sending
        /// Sent, or left in the chat to send once Usual Bot reconnects (`note`).
        case sent(note: String)
        /// Nothing went, and why.
        case problem(String)
    }

    public private(set) var phase = Phase.idle {
        didSet { if phase != oldValue { phaseChanged(phase) } }
    }
    /// What was heard so far.
    public private(set) var words = ""
    /// Who it goes to, as the pill names them.
    public private(set) var recipientName = ""
    /// The microphone's recent loudness, for the pill's waveform.
    public var levels: [Double] { dictation.levels }
    /// Why it can't hear you, while the key is still held: the microphone or speech recognition is
    /// off, or the recognizer failed. Letting go then sends nothing.
    public var listeningProblem: String? {
        switch dictation.state {
        case .failed(let message), .denied(let message): message
        default: nil
        }
    }
    /// The pill shows and hides with this.
    @ObservationIgnored public var phaseChanged: (Phase) -> Void = { _ in }

    /// The Bot or room Settings picked; empty follows the ⌥Space panel's last recipient. Also in
    /// `AppModel.rememberedKeys`, as a literal: each gateway keeps its own.
    nonisolated public static let recipientKey = "pushToTalkRecipient"
    /// Read the reply aloud when it's done (chats only).
    nonisolated public static let readsReplyKey = "pushToTalkReadsReply"

    @ObservationIgnored private let model: AppModel
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let dictation = Dictation()
    @ObservationIgnored private var recipient: Contact?
    /// Counts presses, so a late step of an old one leaves the next alone.
    @ObservationIgnored private var press = 0
    @ObservationIgnored private var fade: Task<Void, Never>?
    @ObservationIgnored private var reply: Task<Void, Never>?

    public init(model: AppModel, defaults: UserDefaults = .standard) {
        self.model = model
        self.defaults = defaults
    }

    /// Agents and rooms, in sidebar order: what Settings offers to send to.
    public static func recipients(in model: AppModel) -> [Contact] {
        model.sections.ordered(model.sidebarContacts)
    }

    /// The key went down: start listening for the chosen recipient.
    public func begin() {
        guard phase != .listening, phase != .sending else { return }
        press += 1
        fade?.cancel()
        words = ""
        // A call, or the message box's dictation, has the microphone; it would hear you twice.
        if ReadAloud.shared.inCall {
            return show(.problem(String(localized: "You're in a call, so push to talk waits until it ends.")))
        }
        if !Dictation.active.subtracting([ObjectIdentifier(dictation)]).isEmpty {
            return show(.problem(String(localized: "You're dictating in a message box. Finish that first.")))
        }
        let contact: Contact
        switch chosenRecipient() {
        case .found(let found): contact = found
        case .missing:
            return show(
                .problem(
                    String(
                        localized:
                            "The Bot chosen for Push to Talk isn't here any more. Choose another in Settings › General."
                    )))
        case .noBots:
            return show(.problem(String(localized: "There's no Bot to talk to yet. Add one in Usual Bot first.")))
        }
        let throughGateway = defaults.string(forKey: DictationSettings.engineKey) == DictationSettings.gateway
        if Dictation.permissionsUndecided(speech: !throughGateway) {
            // The alerts come up while the key is held; this hold sends nothing.
            Task { _ = await Dictation.permissionProblem(speech: !throughGateway) }
            return show(.problem(String(localized: "Allow the microphone, then hold the key again.")))
        }
        recipient = contact
        recipientName = contact.name
        let isRoom = model.room(for: contact) != nil
        dictation.start(
            after: "", transcriber: throughGateway ? model.transcriber : nil,
            profile: isRoom ? nil : contact.details?.profile ?? contact.id,
            current: { [weak self] in self?.words ?? "" }, update: { [weak self] in self?.words = $0 })
        phase = .listening
        let press = press
        let name = contact.name
        // Only once the microphone is really on: a hold that turns into a shortcut leaves
        // read-aloud and VoiceOver alone.
        Task { [weak self] in
            for _ in 0..<100 {
                guard let self, self.press == press, phase == .listening else { return }
                if dictation.state == .listening {
                    // The microphone would hear a reply being read.
                    ReadAloud.shared.stop()
                    AccessibilityNotification.Announcement(String(localized: "Listening for \(name)")).post()
                    return
                }
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }

    /// The key came up: send what was heard once its last words are in.
    public func release() {
        guard phase == .listening else { return }
        phase = .sending
        let press = press
        dictation.stop { [weak self] in
            guard let self, self.press == press, phase == .sending else { return }
            finish()
        }
    }

    /// Escape, another key, or a press too short to mean it: nothing is sent.
    public func cancel() {
        guard phase == .listening || phase == .sending else { return }
        press += 1
        dictation.cancel()
        words = ""
        phase = .idle
    }

    /// Demo and screenshots: the pill listening, with made-up words, then sent.
    public func showSample(words: String, to name: String) {
        press += 1
        fade?.cancel()
        recipientName = name
        self.words = words
        phase = .listening
        fade = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled else { return }
            self?.show(.sent(note: String(localized: "Sent to \(name)")))
        }
    }

    enum Recipient {
        case found(Contact)
        /// The one Settings picked has gone: say so rather than talk to someone else.
        case missing
        case noBots
    }

    private func chosenRecipient() -> Recipient {
        let contacts = Self.recipients(in: model)
        if let id = defaults.string(forKey: Self.recipientKey), !id.isEmpty {
            let contact = contacts.first { $0.id == model.currentID(for: id) }
            return contact.map(Recipient.found) ?? .missing
        }
        if let id = defaults.string(forKey: AppModel.quickRecipientKey), !id.isEmpty,
            let contact = contacts.first(where: { $0.id == model.currentID(for: id) })
        {
            return .found(contact)
        }
        return (contacts.first { $0.kind == .agent } ?? contacts.first).map(Recipient.found) ?? .noBots
    }

    /// Settings' pick is set, and isn't among `recipients` any more.
    public func pickIsMissing(_ id: String) -> Bool {
        !id.isEmpty && !Self.recipients(in: model).contains { $0.id == model.currentID(for: id) }
    }

    private func finish() {
        switch dictation.state {
        case .failed(let message), .denied(let message):
            dictation.dismissProblem()
            return show(.problem(message))
        default: break
        }
        let message = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty, let contact = recipient else {
            return show(.problem(String(localized: "Nothing was heard, so nothing was sent.")))
        }
        if model.room(for: contact) == nil { model.openThread(for: contact) }
        let press = press
        Task { [weak self] in
            // A chat still opening, or the app still connecting: wait a little for it.
            for _ in 0..<40 {
                guard let self, self.press == press else { return }
                if readiness(of: contact) != .opening { break }
                try? await Task.sleep(for: .milliseconds(250))
            }
            guard let self, self.press == press else { return }
            send(message, to: contact)
        }
    }

    private func send(_ message: String, to contact: Contact) {
        switch readiness(of: contact) {
        case .ready:
            if let room = model.room(for: contact) {
                room.send(message)
            } else {
                let thread = model.thread(for: contact)
                let start = thread.state.items.count
                thread.send(message)
                if defaults.bool(forKey: Self.readsReplyKey) { readReply(in: thread, after: start) }
            }
            show(.sent(note: String(localized: "Sent to \(contact.name)")))
        case .holds:
            model.thread(for: contact).send(message)
            let name = contact.name
            let note = String(
                localized: "You're offline, so it waits in \(name)'s chat and sends once Usual Bot reconnects.")
            show(.sent(note: note))
        case .opening:
            show(.problem(String(localized: "\(contact.name)'s chat didn't open in time, so this didn't send.")))
        case .blocked(let reason):
            show(.problem(reason))
        }
    }

    private func readiness(of contact: Contact) -> QuickSend {
        if let room = model.room(for: contact) {
            return QuickSend.readiness(
                canSend: room.canSend, link: model.link, failure: room.phase.failure,
                roomServiceStopped: !room.driverRunning)
        }
        let thread = model.thread(for: contact)
        // A command can't wait for the gateway, but speech is never one.
        return QuickSend.readiness(
            canSend: thread.canSend, link: model.link, failure: thread.phase.failure, canHold: thread.canHold)
    }

    /// Shows a result for a few seconds, then the pill goes.
    private func show(_ result: Phase) {
        phase = result
        switch result {
        case .sent(let note), .problem(let note): AccessibilityNotification.Announcement(note).post()
        default: break
        }
        fade?.cancel()
        let seconds: Double = if case .problem = result { 5 } else { 2 }
        fade = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self, phase == result else { return }
            phase = .idle
        }
    }

    /// Reads the reply aloud once it's finished, unless you've talked again since.
    private func readReply(in thread: ChatThread, after start: Int) {
        reply?.cancel()
        let press = press
        reply = Task { [weak self] in
            // Up to ten minutes; a longer reply is there to read in the chat.
            for _ in 0..<1200 {
                try? await Task.sleep(for: .milliseconds(500))
                guard !Task.isCancelled, let self, self.press == press else { return }
                guard !thread.state.isRunning, let reply = Self.reply(in: thread.state.items, after: start)
                else { continue }
                ReadAloud.shared.read(
                    reply.text, key: ReadAloud.key(scope: "pushToTalk", chat: thread.contactID, item: reply.item))
                return
            }
        }
    }

    /// The last thing the Bot said after `start`, with its item's id.
    nonisolated static func reply(in items: [TranscriptItem], after start: Int) -> (item: Int, text: String)? {
        guard start < items.count else { return nil }
        for item in items[start...].reversed() {
            if case .assistant(let text) = item.content, !text.isEmpty { return (item: item.id, text: text) }
        }
        return nil
    }
}
