import HermesKit
import SwiftUI

/// Sending from the quick message panel: text, held text, and files (pictures from the screen and
/// long pastes).
extension QuickMessageView {
    // MARK: - Sending

    /// One message waits for its chat at a time. What you added from the screen can go alone.
    var canSubmit: Bool {
        let clips = screen?.clips.isEmpty == false
        let words = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return (clips || words || !pastes.isEmpty) && queued == nil && !uploading
    }

    func submit() {
        // Selected text is quoted into the message; pictures go as attachments.
        let (quoted, pictures) = ScreenContext.message(text, clips: screen?.clips ?? [])
        var message = quoted
        guard canSubmit, !message.isEmpty || !pictures.isEmpty || !pastes.isEmpty,
            let contact = sent.flatMap({ sent in contacts.first { $0.id == sent.contactID } }) ?? recipient
        else { return }
        problem = nil
        if model.room(for: contact) == nil { model.openThread(for: contact) }
        // Long pastes alone that can't go up now go as their text, which can wait or steer.
        let inlined = pictures.isEmpty && !pastes.isEmpty && !pastesGoAsFiles(to: contact)
        if inlined { message = PastedText.inline(message, pastes) }
        // Pictures and long pastes go up as files. A chat still opening (the first message after
        // launch) has them wait with the message; otherwise they go now or not at all.
        guard pictures.isEmpty, pastes.isEmpty || inlined else {
            let files = pictures + pastes
            if case .opening = readiness(of: contact) {
                queued = Queued(contactID: contact.id, text: message, files: files)
            } else {
                sendPictures(message, files, to: contact)
            }
            return
        }
        switch readiness(of: contact) {
        case .ready: send(message, to: contact)
        case .opening: queued = Queued(contactID: contact.id, text: message)
        case .holds: guard hold(message, for: contact) else { return }
        case .blocked(let reason):
            problem = reason
            AccessibilityNotification.Announcement(reason).post()
            return
        }
        recipientID = contact.id
        text = ""
        screen?.clear()
        if inlined {
            pastes = []
            longPaste.forgetUndo()
        }
    }

    /// The panel's recipient: a room on a gateway older than Hermes 0.22.7 takes no files, so a
    /// long paste to it stays in the box, as in the main window.
    var takesPastes: Bool {
        let contact = sent.flatMap { sent in contacts.first { $0.id == sent.contactID } } ?? recipient
        return contact.flatMap(model.room(for:))?.takesFiles ?? true
    }

    /// Whether long pastes can go up as files now: the chat is open and connected, and takes them.
    func pastesGoAsFiles(to contact: Contact) -> Bool {
        guard case .ready = readiness(of: contact) else { return false }
        return picturesProblem(pastes, room: model.room(for: contact), contact: contact) == nil
    }

    func send(_ message: String, to contact: Contact) {
        if let room = model.room(for: contact) {
            if sent == nil { sent = Sent(contactID: contact.id, start: room.state.items.count) }
            room.send(message)
        } else {
            let thread = model.thread(for: contact)
            if sent == nil { sent = Sent(contactID: contact.id, start: thread.state.items.count) }
            thread.send(message)
        }
    }

    /// Pictures and long pastes don't wait for the gateway or a running reply, as text can: they go
    /// now, or stay in the box with why. They leave the box once they're up.
    func sendPictures(_ message: String, _ pictures: [Attachment], to contact: Contact) {
        let room = model.room(for: contact)
        let reason: String? =
            switch readiness(of: contact) {
            case .ready: picturesProblem(pictures, room: room, contact: contact)
            case .opening:
                String(localized: "The chat with \(contact.name) is still opening. Send again in a moment.")
            case .holds:
                String(localized: "You're offline, so it didn't send. Send it again once Usual Bot reconnects.")
            case .blocked(let reason): reason
            }
        if let reason {
            report(reason)
            return
        }
        let thread = room == nil ? model.thread(for: contact) : nil
        let start = room?.state.items.count ?? thread?.state.items.count ?? 0
        let typed = text
        let clipIDs = screen?.clips.map(\.id) ?? []
        let pasteIDs = pastes.map(\.id)
        uploading = true
        Task {
            let went: Bool
            if let room {
                went = await room.send(message, files: pictures)
            } else if let thread {
                went = await thread.send(message, attachments: pictures)
            } else {
                went = false
            }
            uploading = false
            guard went else {
                report(String(localized: "It didn't send. It's still here, so you can try again."))
                return
            }
            if sent == nil { sent = Sent(contactID: contact.id, start: start) }
            recipientID = contact.id
            // What you typed while it went up stays.
            if text == typed { text = "" }
            for id in clipIDs { screen?.remove(id) }
            pastes.removeAll { pasteIDs.contains($0.id) }
        }
    }

    /// Why pictures or long pastes can't go to `contact` now; `nil` when they can. Like text, they don't queue
    /// behind a running reply here.
    func picturesProblem(_ pictures: [Attachment], room: RoomThread?, contact: Contact) -> String? {
        if let room {
            guard room.takesFiles else {
                return String(
                    localized:
                        "This gateway's rooms take text only. Remove the picture or pasted text to send to \(contact.name)."
                )
            }
            return RoomThread.filesProblem(pictures)
        }
        let thread = model.thread(for: contact)
        if thread.canSendAttachments { return nil }
        return thread.state.isRunning
            ? String(localized: "Files wait for \(contact.name)'s reply to finish. Send again once it has.")
            : String(localized: "\(contact.name) can't take files right now. Send again in a moment.")
    }

    func report(_ reason: String) {
        problem = reason
        AccessibilityNotification.Announcement(reason).post()
    }

    /// Offline: the message waits in the chat, which shows it, and no answer is coming here yet.
    /// A command can't wait, so it stays in the box, with why. `false` when it didn't go.
    func hold(_ message: String, for contact: Contact) -> Bool {
        let held = !message.hasPrefix("/")
        if held { model.thread(for: contact).send(message) }
        let note =
            held
            ? String(
                localized: "You're offline, so it waits in \(contact.name)'s chat and sends once Usual Bot reconnects.")
            : String(
                localized: "You're offline, and commands need the gateway. Send it again once Usual Bot reconnects.")
        problem = note
        AccessibilityNotification.Announcement(note).post()
        return held
    }

    func readiness(of contact: Contact) -> QuickSend {
        if let room = model.room(for: contact) {
            return QuickSend.readiness(
                canSend: room.canSend, link: model.link, failure: room.phase.failure,
                roomServiceStopped: !room.driverRunning)
        }
        let thread = model.thread(for: contact)
        return QuickSend.readiness(
            canSend: thread.canSend, link: model.link, failure: thread.phase.failure, canHold: thread.canHold)
    }

    var queuedContact: Contact? {
        queued.flatMap { queued in contacts.first { $0.id == queued.contactID } }
    }

    /// Watched while a message waits, so it goes as soon as its chat opens.
    var queuedReadiness: QuickSend? {
        queuedContact.map(readiness(of:))
    }

    func sendQueued(_ readiness: QuickSend?) {
        guard let queued, let contact = queuedContact, let readiness else { return }
        if !queued.files.isEmpty {
            if case .opening = readiness { return }
            self.queued = nil
            // Still in the box: they go now, or it says why.
            sendPictures(queued.text, queued.files, to: contact)
            return
        }
        switch readiness {
        case .opening: return
        case .ready: send(queued.text, to: contact)
        case .holds:
            if !hold(queued.text, for: contact), text.isEmpty { text = queued.text }
        case .blocked(let reason):
            // Back in the box, with why.
            if text.isEmpty { text = queued.text }
            problem = reason
            AccessibilityNotification.Announcement(reason).post()
        }
        self.queued = nil
    }
}
