import Foundation

/// Backing up a Bot to one file, and restoring one as a new Bot (`BotBackupRoutes`).
extension AppModel {
    /// `contact` saved to one file, named for it and today. Changes nothing on the gateway.
    public func backUpBot(_ contact: Contact) async throws -> BotBackupFile {
        let filename = BotBackupFile.filename(for: contact.name, on: .now)
        let profile = contact.details?.profile ?? contact.id
        #if DEBUG
            if isDemo {
                try await Task.sleep(for: .seconds(1))
                let data = DemoBackupArchive.make(profile: profile, name: contact.name)
                return BotBackupFile(data: data, filename: filename)
            }
        #endif
        guard let auth else { throw GatewayError.disconnected }
        return BotBackupFile(data: try await BotBackupRoutes.backUp(profile: profile, on: auth), filename: filename)
    }

    /// Makes a new Bot called `name` from a backup, and lists it at once. Never touches a Bot that's
    /// there: a name in use is refused here, and Hermes refuses it too.
    public func restoreBot(from archive: Data, as name: BotName) async throws -> NewBot {
        if let problem = name.problem(taken: takenBotNames) { throw GatewayError.rpc(code: 0, message: problem) }
        var contact = Contact(id: name.profile, name: name.title, details: AgentDetails(profile: name.profile))
        var canReply = true
        if isDemo {
            #if DEBUG
                try await Task.sleep(for: .seconds(1))
                addDemoBot(contact)
            #endif
        } else {
            guard let auth, let channel else { throw GatewayError.disconnected }
            let profile = try await BotBackupRoutes.restore(archive, as: name.profile, on: auth)
            contact = Contact(id: profile, name: name.title, details: AgentDetails(profile: profile))
            // The Bot exists from here on, so nothing below undoes it.
            try? await BotMetaWrite.setTitle(name.title, profile: profile, on: channel)
            // A backup holds no keys, so the model it names may have none here.
            canReply = await BotProfiles.canReply(profile: profile, on: channel) ?? true
            Task { await installPlugin(into: profile, on: channel) }
        }
        listNewBot(contact)
        return NewBot(id: contact.id, canReply: canReply)
    }
}
