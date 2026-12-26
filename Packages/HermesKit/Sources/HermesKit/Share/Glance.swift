import Foundation

/// Who is waiting on you and who is working, as the app last saw it: what the widgets show. The
/// app writes it to the App Group folder while it runs (`GlanceStore`); the widgets only read it.
/// It names Bots and says what they wait for, as a notification would, but holds no message text
/// and no command.
public struct Glance: Codable, Equatable, Sendable {
    /// One Bot or room, once.
    public struct Chat: Codable, Equatable, Sendable, Identifiable {
        public let id: Contact.ID
        public let name: String
        /// `#RRGGBB`, already resolved: the widget has no palette of its own.
        public let tint: String
        public let isRoom: Bool
        /// What it waits for, such as "Forge wants to run a command", or how it's working.
        public let status: String
        /// How many things it waits on you for; 0 while working.
        public let count: Int

        public init(id: Contact.ID, name: String, tint: String, isRoom: Bool, status: String, count: Int = 0) {
            self.id = id
            self.name = name
            self.tint = tint
            self.isRoom = isRoom
            self.status = status
            self.count = count
        }
    }

    public var isSignedIn: Bool
    /// Whether the app was connected to the gateway when it wrote this. Offline, what it shows is
    /// what the app last knew.
    public var isOnline: Bool
    public var waiting: [Chat]
    public var working: [Chat]
    public var updated: Date

    public init(
        isSignedIn: Bool, isOnline: Bool, waiting: [Chat] = [], working: [Chat] = [], updated: Date = .now
    ) {
        self.isSignedIn = isSignedIn
        self.isOnline = isOnline
        self.waiting = waiting
        self.working = working
        self.updated = updated
    }

    /// Everything you're waited on for, across chats.
    public var waitingCount: Int { waiting.reduce(0) { $0 + max($1.count, 1) } }

    /// The same apart from when it was written, so nothing is written or reloaded for nothing.
    public func sameContent(as other: Glance?) -> Bool {
        guard var other else { return false }
        other.updated = updated
        return self == other
    }

    /// What a widget too small for rows opens while anything waits: the whole list (`AppLink.waiting`).
    public var openLink: URL? { waitingCount > 0 ? URL(string: "usualbot://waiting") : nil }

    /// The link a widget row opens: the chat, as a notification's does.
    public static func link(to id: Contact.ID) -> URL? {
        var parts = URLComponents()
        parts.scheme = "usualbot"
        parts.host = "chat"
        parts.path = "/" + id
        return parts.url
    }
}

/// Where the app leaves the `Glance` for its widgets: one small file in the App Group folder.
/// Readable after the first unlock, not only while unlocked, because Lock Screen widgets draw
/// while the iPhone is locked; it holds what a notification would show there anyway. Left out of
/// backups. Written whole each time, without a lock (see the known issues on App Group locks).
public struct GlanceStore: Sendable {
    let file: URL

    public init(directory: URL) {
        file = directory.appending(path: "glance.json")
    }

    /// The App Group's, or `nil` in a build that has none (`ShareContainer.appGroup`).
    public static func appGroup(bundle: Bundle = .main) -> GlanceStore? {
        guard let group = ShareContainer.groupIdentifier(bundle: bundle),
            let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return nil }
        return GlanceStore(directory: url.appending(path: "Glance", directoryHint: .isDirectory))
    }

    public func read() -> Glance? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(Glance.self, from: data)
    }

    public func write(_ glance: Glance) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(glance)
        var directory = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? directory.setResourceValues(values)
        #if os(iOS)
            try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
            try data.write(to: file, options: .atomic)
        #endif
    }

    public func clear() {
        try? FileManager.default.removeItem(at: file)
        try? FileManager.default.removeItem(at: pictures)
    }

    // MARK: - Pictures

    /// Bots' avatars as the app draws them, for the widgets, which can't draw them: one PNG for light and one for dark per Bot, beside the glance.
    var pictures: URL { file.deletingLastPathComponent().appending(path: "Pictures", directoryHint: .isDirectory) }

    public func pictureFile(for id: Contact.ID, dark: Bool) -> URL {
        let name = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "bot"
        return pictures.appending(path: "\(name)-\(dark ? "dark" : "light").png")
    }

    public func picture(for id: Contact.ID, dark: Bool) -> Data? {
        try? Data(contentsOf: pictureFile(for: id, dark: dark))
    }

    public func writePicture(_ png: Data, for id: Contact.ID, dark: Bool) throws {
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        #if os(iOS)
            try png.write(
                to: pictureFile(for: id, dark: dark),
                options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
            try png.write(to: pictureFile(for: id, dark: dark), options: .atomic)
        #endif
    }

    /// Removes the pictures of Bots other than `ids`. The gateway tag, share key and picture
    /// appearance beside them stay.
    public func keepPictures(of ids: Set<Contact.ID>) {
        var kept = Set(ids.flatMap { id in [false, true].map { pictureFile(for: id, dark: $0).lastPathComponent } })
        kept.insert(Self.gatewayFileName)
        kept.insert(Self.shareKeyFileName)
        kept.insert(Self.appearanceFileName)
        let files = (try? FileManager.default.contentsOfDirectory(at: pictures, includingPropertiesForKeys: nil)) ?? []
        for file in files where !kept.contains(file.lastPathComponent) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    /// Which gateway's Bots the pictures are of (`SavedGateway.id`). The notification extension
    /// reads a picture only when this matches the push.
    static let gatewayFileName = "gateway"

    public func writeGateway(_ id: String) throws {
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        let file = pictures.appending(path: Self.gatewayFileName)
        #if os(iOS)
            try Data(id.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
            try Data(id.utf8).write(to: file, options: .atomic)
        #endif
    }

    public func gatewayTag() -> String? {
        (try? String(contentsOf: pictures.appending(path: Self.gatewayFileName), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines).nonBlank
    }

    /// `ShareTargets.key` of the gateway whose pictures these are, so a push can name the same
    /// conversation the share sheet does. The notification extension reads it beside the pictures.
    static let shareKeyFileName = "share-key"

    public func writeShareKey(_ key: String) throws {
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        let file = pictures.appending(path: Self.shareKeyFileName)
        #if os(iOS)
            try Data(key.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
            try Data(key.utf8).write(to: file, options: .atomic)
        #endif
    }

    public func shareKey() -> String? {
        (try? String(contentsOf: pictures.appending(path: Self.shareKeyFileName), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines).nonBlank
    }

    /// Whether a Bot's picture handed to the system is the dark one: one word, `dark` or `light`.
    /// The app writes it; the notification extension, which can't read the app's Theme, reads it.
    static let appearanceFileName = "appearance"

    public func writePictureAppearance(dark: Bool) throws {
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        let file = pictures.appending(path: Self.appearanceFileName)
        let word = dark ? "dark" : "light"
        #if os(iOS)
            try Data(word.utf8).write(
                to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
            try Data(word.utf8).write(to: file, options: .atomic)
        #endif
    }

    /// `nil` when the app hasn't written the word yet.
    public func pictureAppearanceIsDark() -> Bool? {
        switch (try? String(contentsOf: pictures.appending(path: Self.appearanceFileName), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        {
        case "dark": true
        case "light": false
        default: nil
        }
    }
}
