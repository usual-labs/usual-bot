import Foundation
import Intents
import UserNotifications

/// A message notification as a communication: the Bot's picture and name, from this device.
///
/// The picture is never in the push. `updating(from:)` needs the Communication Notifications
/// entitlement; without it the call throws or the system keeps the app icon. Either way the
/// caller posts the content built here, which without a picture is today's look.
public enum NotificationPictures {
    /// Who spoke: a Bot, in a chat of its own or in a room.
    public struct Sender: Equatable, Sendable {
        /// The Bot's contact ID (its profile name).
        public var id: String
        public var name: String
        /// `ShareTargets.conversationID` of the Bot, for `customIdentifier`.
        public var conversationID: String

        public init(id: String, name: String, conversationID: String) {
            self.id = id
            self.name = name
            self.conversationID = conversationID
        }
    }

    /// The intent to donate, and the content to post. Without a picture, `intent` is `nil` and
    /// `content` is a copy of what was given.
    public struct Prepared {
        public var intent: INSendMessageIntent?
        public var content: UNMutableNotificationContent
    }

    /// Applies the title rule when there is a picture, then builds a one-to-one
    /// `INSendMessageIntent` with `content: nil`, so the donated interaction doesn't carry the words.
    /// Rooms use that shape too, so the system keeps the Bot as the title.
    ///
    /// `gatewayName` is the two-gateway prefix already on the subtitle today; with a picture it
    /// stays in front of the room's name.
    public static func prepare(
        content: UNMutableNotificationContent, sender: Sender, conversationID: String, roomName: String?,
        picture: Data?, gatewayName: String? = nil
    ) -> Prepared {
        let prepared = (content.mutableCopy() as? UNMutableNotificationContent) ?? content
        guard let picture else { return Prepared(intent: nil, content: prepared) }
        prepared.title = sender.name
        if let roomName {
            prepared.subtitle = [gatewayName, roomName].compactMap { $0 }.filter { !$0.isEmpty }
                .joined(separator: " · ")
            let prefix = sender.name + ": "
            if prepared.body.hasPrefix(prefix) {
                prepared.body = String(prepared.body.dropFirst(prefix.count))
            }
        }
        let handle = INPersonHandle(value: conversationID, type: .unknown)
        let person = INPerson(
            personHandle: handle, nameComponents: nil, displayName: sender.name, image: INImage(imageData: picture),
            contactIdentifier: nil, customIdentifier: sender.conversationID)
        let intent = INSendMessageIntent(
            recipients: nil, outgoingMessageType: .outgoingMessageText, content: nil,
            speakableGroupName: nil, conversationIdentifier: conversationID, serviceName: nil, sender: person,
            attachments: nil)
        return Prepared(intent: intent, content: prepared)
    }
}

/// The saved Bot pictures the notification extension reads, and whether they belong to this push.
public enum NotificationPictureLookup {
    /// `GlanceStore.pictureFile`: percent-encoded contact ID, then `-light` or `-dark`.
    public static func fileName(for id: String, dark: Bool) -> String {
        let name = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "bot"
        return "\(name)-\(dark ? "dark" : "light").png"
    }

    /// The PNG at `directory`/`fileName`, or `nil` on any miss.
    ///
    /// All three must hold: a non-empty App Group, the signature carrying it (macOS), and the
    /// saved pictures belonging to the push's gateway. A push with no gateway uses them only
    /// when one gateway is saved.
    public static func picture(
        speaker: String, dark: Bool, group: String?, signatureHasGroup: Bool, pictures: URL,
        pushGateway: String?, savedGatewayIDs: [String]
    ) -> Data? {
        guard let group, !group.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, signatureHasGroup
        else { return nil }
        let tag = (try? String(contentsOf: pictures.appending(path: "gateway"), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard picturesBelong(tag: tag, pushGateway: pushGateway, savedGatewayIDs: savedGatewayIDs) else {
            return nil
        }
        return try? Data(contentsOf: pictures.appending(path: fileName(for: speaker, dark: dark)))
    }

    public static func picturesBelong(tag: String?, pushGateway: String?, savedGatewayIDs: [String]) -> Bool {
        guard let tag, !tag.isEmpty else { return false }
        if let pushGateway { return tag == pushGateway }
        return savedGatewayIDs.count == 1 && savedGatewayIDs[0] == tag
    }

    /// The word the app writes beside the pictures (`GlanceStore.appearanceFileName`): `dark` or
    /// `light`. Missing, as on an install that hasn't run the app since the update: `fallback`.
    public static func isDark(pictures: URL, fallback: Bool) -> Bool {
        switch (try? String(contentsOf: pictures.appending(path: "appearance"), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        {
        case "dark": true
        case "light": false
        default: fallback
        }
    }
}
