import Foundation

/// How a chat is exported. Hermes renders each (`session.export`, its `/save`).
public enum ChatExportFormat: String, CaseIterable, Identifiable, Sendable {
    case markdown, html, json

    public var id: Self { self }

    /// What `session.export` calls it.
    var wire: String {
        switch self {
        case .markdown: "md"
        case .html: "html"
        case .json: "json"
        }
    }

    public var fileExtension: String { wire }
}

/// A chat as Hermes rendered it, for the app to save: the gateway writes nothing.
public struct ChatExport: Equatable, Sendable {
    public let format: ChatExportFormat
    public let content: String

    public init(format: ChatExportFormat, content: String) {
        self.format = format
        self.content = content
    }

    /// A file name with the Bot's name and today's date, such as "Atlas chat 2026-12-08.md".
    public func fileName(botName: String, on date: Date = .now, in timeZone: TimeZone = .current) -> String {
        // The day where you are: ISO 8601's default is UTC, a day ahead some evenings.
        let day = date.formatted(Date.ISO8601FormatStyle(timeZone: timeZone).year().month().day())
        // A name can't hold the path separators.
        let name = botName.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        return "\(name) chat \(day).\(format.fileExtension)"
    }
}

extension ChatThread {
    /// Export can be offered: the gateway's own listener has `session.export` (Hermes 0.22.7 and
    /// later); the dashboard only saves on the gateway's disk, so it isn't. Known once the chat has
    /// opened, so it's hidden before.
    public var offersExport: Bool {
        if isDemo { return true }
        return queuesOnGateway && !exportUnsupported
    }

    /// Why Export can't run now, in words; `nil` when it can.
    public var exportUnavailable: String? {
        if isDemo || liveSessionID != nil { return nil }
        return String(localized: "Connect to the gateway to export this chat.")
    }

    /// The chat rendered by Hermes as `format`. `hidingSecrets` asks Hermes to replace keys,
    /// tokens and passwords it recognises, everywhere in the file (`redact`).
    public func export(_ format: ChatExportFormat, hidingSecrets: Bool) async throws -> ChatExport {
        #if DEBUG
            if isDemo { return DemoExport.render(state.items, format: format, hidingSecrets: hidingSecrets) }
        #endif
        guard let sessionID = liveSessionID, let channel = channel() else { throw GatewayError.disconnected }
        let params: JSONValue = [
            "session_id": .string(sessionID), "format": .string(format.wire), "redact": .bool(hidingSecrets),
        ]
        do {
            let result = try await channel.call("session.export", params: params, timeout: .seconds(60))
            guard let content = result["content"]?.stringValue else { throw GatewayError.invalidResponse }
            return ChatExport(format: format, content: content)
        } catch GatewayError.rpc(let code, _) where code == -32601 {
            exportUnsupported = true
            throw ExportUnsupported()
        }
    }

    struct ExportUnsupported: LocalizedError {
        var errorDescription: String? {
            String(localized: "This gateway's Hermes can't export chats. Update Hermes on it to export.")
        }
    }
}

#if DEBUG
    /// The demo's stand-in for Hermes's renderers: the chat's own words, as each format.
    enum DemoExport {
        static func render(_ items: [TranscriptItem], format: ChatExportFormat, hidingSecrets: Bool) -> ChatExport {
            let messages = items.compactMap { item -> (role: String, text: String)? in
                switch item.content {
                case .user(let text): return (role: "user", text: text)
                case .assistant(let text): return (role: "assistant", text: text)
                default: return nil
                }
            }
            let content: String
            switch format {
            case .markdown:
                content = messages.map { "## \($0.role == "user" ? "You" : "Bot")\n\n\($0.text)" }
                    .joined(separator: "\n\n")
            case .html:
                let escape = { (text: String) in
                    text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
                }
                content =
                    "<!doctype html><meta charset=\"utf-8\"><body>"
                    + messages.map { "<h2>\($0.role)</h2><pre>\(escape($0.text))</pre>" }.joined() + "</body>"
            case .json:
                let rows = messages.map { ["role": $0.role, "content": $0.text] }
                let data = (try? JSONSerialization.data(withJSONObject: ["messages": rows], options: .prettyPrinted))
                content = data.map { String(decoding: $0, as: UTF8.self) } ?? "{}"
            }
            // The demo's chats hold no secrets, so there's nothing for `hidingSecrets` to hide.
            return ChatExport(format: format, content: content)
        }
    }
#endif
