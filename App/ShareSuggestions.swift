import Foundation
import HermesKit
import Intents

/// Tells the system each time you message a Bot or room, as a message sent, so the share sheet's
/// top row suggests the ones you message. Picking a suggestion opens the share extension with that
/// chat already picked (`ShareViewController`). iPhone only: macOS doesn't hand a share extension
/// the suggestion picked (`NSExtensionContext.intent` is unavailable there).
///
/// The donation stays on this device, in the system's own store: the chat's name, its picture
/// and the conversation ID (`ShareTargets.conversationID`), never what you wrote.
///
/// The picture (`SuggestionPictures`, a PNG of what the chat list shows) goes on the recipient,
/// which the sheet falls back to when the intent has no image of its own: a Bot's chat stays one
/// to one, with no group name. A room also carries it as its group's image, as Apple's sample does.
/// A suggestion's picture changes only with the next message sent there: donating without a send
/// would count as one and move the chat up the row.
enum ShareSuggestions {
    static func donate(_ contact: Contact, conversation: String, picture: Data?) {
        #if os(iOS)
            let image = picture.map { INImage(imageData: $0) }
            let isRoom = contact.kind != .agent
            let recipient = INPerson(
                personHandle: INPersonHandle(value: conversation, type: .unknown), nameComponents: nil,
                displayName: contact.name, image: image, contactIdentifier: nil, customIdentifier: conversation)
            let intent = INSendMessageIntent(
                recipients: [recipient], outgoingMessageType: .outgoingMessageText, content: nil,
                speakableGroupName: isRoom ? INSpeakableString(spokenPhrase: contact.name) : nil,
                conversationIdentifier: conversation, serviceName: nil, sender: nil, attachments: nil)
            if isRoom, let image { intent.setImage(image, forParameterNamed: \.speakableGroupName) }
            let interaction = INInteraction(intent: intent, response: nil)
            interaction.direction = .outgoing
            // By gateway, so signing out of one takes its suggestions away.
            interaction.groupIdentifier = String(conversation.prefix { $0 != "/" })
            interaction.donate { _ in }
        #endif
    }

    /// Signing out of the gateway `key` names: outgoing share suggestions and incoming
    /// notification donations both use that key as their group.
    static func forget(gateway key: String) {
        INInteraction.delete(with: key) { _ in }
    }
}
