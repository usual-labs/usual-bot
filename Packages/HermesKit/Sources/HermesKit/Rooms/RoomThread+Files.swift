import Foundation
import UniformTypeIdentifiers

/// Files in rooms (Hermes 0.22.7 and later): each goes up on its own (`groups.attachment.upload`),
/// then the message names them (`groups.send`'s `attachments`). They come back from the gateway,
/// not from a path: a room's members are other profiles, perhaps on other machines.
extension RoomThread {
    /// The gateway's limits (`session_rules/hosted_attachments.py`).
    nonisolated static let maxFiles = 8
    nonisolated public static let maxFileBytes = 15_000_000
    nonisolated public static let maxMessageBytes = 25_000_000

    /// Whether files can go with a message here: the gateway lists both calls.
    public var takesFiles: Bool {
        methods.contains("groups.attachment.upload") && methods.contains("groups.attachment.download")
    }

    /// Whether files sent here can be opened.
    public var opensFiles: Bool { methods.contains("groups.attachment.download") }

    /// Why `files` can't go with a message, in the room's words; `nil` when they can.
    nonisolated public static func filesProblem(_ files: [Attachment]) -> String? {
        if files.count > maxFiles {
            return String(localized: "A message takes up to \(maxFiles) files. Remove some.")
        }
        if let large = files.first(where: { $0.data.count > maxFileBytes }) {
            return String(localized: "“\(large.name)” is over the 15 MB limit.")
        }
        if files.reduce(0, { $0 + $1.data.count }) > maxMessageBytes {
            return String(
                localized: "Together these are over 25 MB. Send them in parts.")
        }
        return nil
    }

    /// Sends `text` with `files`. Every file goes up first; if one doesn't, nothing is sent and
    /// both stay in the message box, which is why this answers whether it sent.
    public func send(_ text: String, files: [Attachment]) async -> Bool {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !files.isEmpty else {
            send(text)
            return true
        }
        if let problem = Self.filesProblem(files) {
            addNotice(problem)
            return false
        }
        if isSample {
            noteSent()
            postSample(text, files: files)
            return true
        }
        guard canSend, takesFiles, let channel = channel() else { return false }
        let clientID = UUID().uuidString.lowercased()
        let eventID = Self.userEventID(clientID)
        pending.append(PendingMessage(id: clientID, text: text, eventID: eventID, files: files.map(\.name)))
        noteSent()
        do {
            var sent: [RoomFile] = []
            for file in files {
                sent.append(try await upload(file, on: channel))
            }
            _ = try await channel.call(
                "groups.send",
                params: [
                    "room_id": .string(roomID), "event_id": .string(clientID),
                    "payload": [
                        "text": .string(text), "thread_id": .string(clientID),
                        "attachments": .array(sent.map(\.manifest)),
                    ],
                ])
            // What you sent is on this device already: it shows without being read back.
            for (file, room) in zip(files, sent) {
                downloaded[room.attachmentID] = file.data
                uploadIDs[file.id] = nil
            }
            Task { await sync() }
            return true
        } catch {
            pending.removeAll { $0.id == clientID }
            addNotice(
                String(
                    localized:
                        "Didn't send. It's back in the message box: \(AppModel.describe(error))"
                ))
            return false
        }
    }

    private func upload(_ file: Attachment, on channel: JSONRPCChannel) async throws -> RoomFile {
        let shape = RoomUpload(file)
        let uploadID = uploadIDs[file.id] ?? "up-\(UUID().uuidString.lowercased())"
        uploadIDs[file.id] = uploadID
        let result = try await channel.call(
            "groups.attachment.upload",
            params: [
                "room_id": .string(roomID), "upload_id": .string(uploadID),
                "kind": .string(shape.kind.rawValue), "name": .string(shape.name), "mime": .string(shape.mime),
                "data_base64": .string(file.data.base64EncodedString()),
            ], timeout: Self.transferTimeout(file.data.count))
        guard let id = result["attachment_id"]?.stringValue else { throw GatewayError.invalidResponse }
        // As the gateway filed it, which the message must name exactly.
        let kind = result["kind"]?.stringValue.flatMap(RoomFile.Kind.init(rawValue:)) ?? shape.kind
        return RoomFile(
            attachmentID: id, eventID: "", kind: kind, name: result["name"]?.stringValue ?? shape.name,
            size: result["size"]?.intValue ?? file.data.count, mime: result["mime"]?.stringValue ?? shape.mime)
    }

    /// Time for a file to go up or come down: a chat's upload allowance (`ChatThread.upload`),
    /// roughly 100 KB/s at worst.
    nonisolated static func transferTimeout(_ bytes: Int) -> Duration { .seconds(30 + bytes / 100_000) }

    /// A file's bytes: from this device when it has them, else from the gateway. Files of 4 MB or
    /// less are kept for the run.
    public func data(of file: RoomFile) async throws -> Data {
        if let data = downloaded[file.attachmentID] { return data }
        guard let channel = channel() else { throw GatewayError.disconnected }
        let result = try await channel.call(
            "groups.attachment.download",
            params: [
                "room_id": .string(roomID), "event_id": .string(file.eventID),
                "attachment_id": .string(file.attachmentID),
            ], timeout: Self.transferTimeout(file.size))
        guard let encoded = result["data_base64"]?.stringValue, let data = Data(base64Encoded: encoded) else {
            throw GatewayError.invalidResponse
        }
        // Images are what's shown again; the cache holds the small ones a scroll comes back to.
        if data.count <= 4_000_000 { downloaded[file.attachmentID] = data }
        return data
    }

    /// The demo has no gateway: your message shows at once, files and all, and the lead answers.
    /// A waiting approval stays, as a chat's card does when you write while it waits.
    func postSample(_ text: String, files: [Attachment]) {
        let eventID = "demo-\(UUID().uuidString.lowercased())"
        let manifest: [JSONValue] = files.map { file in
            let shape = RoomUpload(file)
            let id = "att_" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
            downloaded[id] = file.data
            return [
                "attachment_id": .string(id), "kind": .string(shape.kind.rawValue), "name": .string(shape.name),
                "size": .number(Double(file.data.count)), "mime": .string(shape.mime),
            ]
        }
        var payload: [String: JSONValue] = ["text": .string(text), "thread_id": .string(eventID)]
        if !manifest.isEmpty { payload["attachments"] = .array(manifest) }
        let event: JSONValue = [
            "seq": .number(Double(cursor + 1)), "event_id": .string(eventID), "kind": "message.user",
            "actor": ["kind": "user", "id": "you"], "payload": .object(payload),
            "created_at": .number(Date.now.timeIntervalSince1970),
        ]
        if let event = RoomEvent(event) { state.apply([event]) }
        let member = settings?.leadID ?? state.members.first?.id ?? "forge"
        let reply: JSONValue = [
            "seq": .number(Double(cursor + 1)), "event_id": .string("demo-reply-\(eventID)"),
            "kind": "message.member",
            "actor": ["kind": "member", "id": .string(member)],
            "payload": [
                "text":
                    "Got it. Staging is still waiting on your OK for the migration, and nothing else has moved.",
                "thread_id": .string(eventID), "member_id": .string(member),
                "discussion_event_id": .string(eventID),
            ],
            "created_at": .number(Date.now.timeIntervalSince1970),
        ]
        if let reply = RoomEvent(reply) { state.apply([reply]) }
    }
}

/// How the gateway files an upload. It checks the bytes: an image must really be one of its image
/// types and a PDF a PDF, and anything it calls text must read as text. Whatever doesn't match
/// goes as a plain file, which it takes as it is.
struct RoomUpload: Equatable {
    let kind: RoomFile.Kind
    let name: String
    let mime: String

    init(_ file: Attachment) {
        self.init(name: file.name, data: file.data)
    }

    init(name: String, data: Data) {
        // A bare name, as the gateway wants: no slashes or line breaks.
        let cleaned = name.components(separatedBy: CharacterSet(charactersIn: "/\\\n\r\0")).joined(separator: "-")
            .trimmingCharacters(in: .whitespaces)
        self.name = cleaned.isEmpty || cleaned == "." || cleaned == ".." ? "file" : String(cleaned.prefix(255))
        if let image = Self.imageType(data) {
            (kind, mime) = (.image, image)
        } else if data.starts(with: Array("%PDF-".utf8)) {
            (kind, mime) = (.pdf, "application/pdf")
        } else {
            kind = .file
            let ext = (self.name as NSString).pathExtension
            let declared = UTType(filenameExtension: ext)?.preferredMIMEType?.lowercased()
            switch declared {
            case let type? where type.hasPrefix("image/") || type == "application/pdf":
                mime = "application/octet-stream"
            case let type? where type.hasPrefix("text/"):
                mime = Self.readsAsText(data) ? type : "application/octet-stream"
            case let type?:
                mime = type
            case nil:
                mime = Self.readsAsText(data) ? "text/plain" : "application/octet-stream"
            }
        }
    }

    /// The image types the gateway recognises from their first bytes (`_sniff_known_mime`).
    static func imageType(_ data: Data) -> String? {
        let bytes = [UInt8](data.prefix(12))
        if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return "image/png" }
        if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
        if bytes.starts(with: Array("GIF87a".utf8)) || bytes.starts(with: Array("GIF89a".utf8)) { return "image/gif" }
        if bytes.starts(with: Array("BM".utf8)) { return "image/bmp" }
        if bytes.count >= 12, bytes.starts(with: Array("RIFF".utf8)), Array(bytes[8..<12]) == Array("WEBP".utf8) {
            return "image/webp"
        }
        return nil
    }

    static func readsAsText(_ data: Data) -> Bool {
        !data.contains(0) && String(data: data, encoding: .utf8) != nil
    }
}
