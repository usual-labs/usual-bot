import Foundation

/// Which of Back Up and Restore the gateway in use has.
public struct BotBackupSupport: Equatable, Sendable {
    public var canBackUp: Bool
    public var canRestore: Bool

    public init(canBackUp: Bool = false, canRestore: Bool = false) {
        self.canBackUp = canBackUp
        self.canRestore = canRestore
    }
}

/// A Bot saved to one file, ready for wherever you put it.
public struct BotBackupFile: Sendable {
    public let data: Data
    /// "<Bot> backup <date>.tar.gz".
    public let filename: String

    public init(data: Data, filename: String) {
        self.data = data
        self.filename = filename
    }

    /// "Scout backup 2026-12-09.tar.gz". "backup" stays English in every language, so
    /// `BotBackupName.suggested(fromFile:)` can read the Bot's name back out of it.
    public static func filename(for botName: String, on date: Date) -> String {
        let unsafe = CharacterSet(charactersIn: "/\\:")
        let name = botName.components(separatedBy: unsafe).joined(separator: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let day = date.formatted(Date.ISO8601FormatStyle(timeZone: .current).year().month().day())
        return "\(name.isEmpty ? "Bot" : name) backup \(day).tar.gz"
    }
}

/// The name a restored Bot starts with, read from its backup's file name.
public enum BotBackupName {
    /// "Scout backup 2026-12-09.tar.gz" → "Scout"; Hermes's own "scout-20261209-101500.tar.gz" and
    /// "scout.tar.gz" → "scout". When a Bot has that name, "Scout 2", then "Scout 3".
    public static func suggested(fromFile filename: String, taken: Set<String>) -> String {
        var name = filename
        for suffix in [".tar.gz", ".tgz", ".gz"] where name.lowercased().hasSuffix(suffix) {
            name = String(name.dropLast(suffix.count))
            break
        }
        if let range = name.range(of: " backup", options: [.caseInsensitive, .backwards]) {
            name = String(name[..<range.lowerBound])
        }
        if let range = name.range(of: #"-\d{8}-\d{6}$"#, options: .regularExpression) {
            name = String(name[..<range.lowerBound])
        }
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if BotName(name).profile.isEmpty { name = String(localized: "Restored Bot") }
        guard taken.contains(BotName(name).profile) else { return name }
        for number in 2...99 where !taken.contains(BotName("\(name) \(number)").profile) {
            return "\(name) \(number)"
        }
        return name
    }
}

/// The routes Back Up and Restore use. Read from Hermes 1.0 source (`hermes_cli/web_routers/profiles.py`,
/// `hermes_cli/profiles.py`) and 0.23.6's, not run against a gateway:
/// - `POST /api/profiles/{name}/export/download` (1.0 only) streams the profile as a `.tar.gz`. Hermes
///   leaves out `.env`, `auth.json` and other sign-ins and scrubs secrets from text files.
/// - `POST /api/profiles/import` (0.23.6 and 1.0) takes a path on the gateway's own disk, so the file
///   goes up first through `/api/files/upload-stream`. It refuses a name a Bot already has.
enum BotBackupRoutes {
    /// Asks each route something it refuses with a 400 before doing anything: a reserved Bot name,
    /// an empty path. A gateway without the route answers 404, or 405 from the Webapp's page
    /// fallback. `nil` when the gateway couldn't be asked.
    static func support(on auth: AuthSession) async -> BotBackupSupport? {
        async let backUp = answers(auth, path: "/api/profiles/sudo/export/download", body: [:])
        async let restore = answers(auth, path: "/api/profiles/import", body: ["archive": ""])
        guard let backUp = await backUp, let restore = await restore else { return nil }
        return BotBackupSupport(canBackUp: backUp, canRestore: restore)
    }

    private static func answers(_ auth: AuthSession, path: String, body: [String: String]) async -> Bool? {
        do {
            _ = try await auth.json(JSONValue.self, path: path, method: "POST", body: body)
            return true
        } catch GatewayError.http(status: 400, _) {
            return true
        } catch GatewayError.http(status: let status, _) where [404, 405].contains(status) {
            return false
        } catch {
            return nil
        }
    }

    /// The Bot's backup. Hermes packs it before the first byte, so a large Bot is silent for a while.
    static func backUp(profile: String, on auth: AuthSession) async throws -> Data {
        let url = auth.gateway.url("/api/profiles/\(escaped(profile))/export/download")
        let data = try await auth.body { bearer in
            var request = URLRequest.json(url, method: "POST", body: [String: String](), bearer: bearer, timeout: 600)
            request.setValue(nil, forHTTPHeaderField: "Accept")
            return request
        }
        // A gzip file; anything else is a page the gateway served in its place.
        guard data.starts(with: [0x1f, 0x8b]) else { throw GatewayError.invalidResponse }
        return data
    }

    /// Makes a Bot named `profile` from `archive`, and answers the name Hermes gave it.
    static func restore(_ archive: Data, as profile: String, on auth: AuthSession) async throws -> String {
        struct Folder: Decodable, Sendable { let path: String }
        struct Imported: Decodable, Sendable { let name: String }
        // The Files page's own folder: home, or the hosted root a container locks it to.
        let folder = try await auth.json(Folder.self, path: "/api/files").path
        let separator = folder.contains("\\") && !folder.contains("/") ? "\\" : "/"
        let target =
            folder + (folder.hasSuffix(separator) ? "" : separator)
            + "usual-bot-restore-\(UUID().uuidString.lowercased()).tar.gz"
        let form = MultipartForm(
            fields: [("path", target), ("overwrite", "false")],
            file: (field: "file", name: "backup.tar.gz", type: "application/gzip", data: archive))
        let uploadURL = auth.gateway.url("/api/files/upload-stream")
        let written = try await auth.body { form.request(uploadURL, bearer: $0, timeout: 600) }
        let path = (try? JSONDecoder.gateway.decode(Folder.self, from: written))?.path ?? target
        do {
            let imported = try await auth.json(
                Imported.self, path: "/api/profiles/import", method: "POST",
                body: ["archive": path, "name": profile], timeout: 600)
            await remove(path, on: auth)
            return imported.name
        } catch {
            await remove(path, on: auth)
            throw error
        }
    }

    /// Deletes the uploaded copy. Hermes has made its own by now; one left behind is only clutter.
    private static func remove(_ path: String, on auth: AuthSession) async {
        _ = try? await auth.json(JSONValue.self, path: "/api/files", method: "DELETE", body: ["path": path])
    }

    private static func escaped(_ profile: String) -> String {
        profile.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? profile
    }
}

/// A `multipart/form-data` body: text fields, then one file.
struct MultipartForm: Sendable {
    let fields: [(String, String)]
    let file: (field: String, name: String, type: String, data: Data)
    let boundary = "usual-bot-\(UUID().uuidString)"

    var body: Data {
        var body = Data()
        for (name, value) in fields {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n".utf8))
            body.append(Data("\(value)\r\n".utf8))
        }
        body.append(
            Data(
                ("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(file.field)\"; "
                    + "filename=\"\(file.name)\"\r\nContent-Type: \(file.type)\r\n\r\n").utf8))
        body.append(file.data)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }

    func request(_ url: URL, bearer: String, timeout: TimeInterval) -> URLRequest {
        var request = URLRequest.json(url, method: "POST", bearer: bearer, timeout: timeout)
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        return request
    }
}
