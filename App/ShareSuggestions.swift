import Foundation
import HermesKit

#if os(iOS)
    import Intents
#endif

/// Tells the system each time you message a Bot or room, as a message sent, so the share sheet's
/// top row suggests the ones you message. Picking a suggestion opens the share extension with that
/// chat already picked (`ShareViewController`). iPhone only: macOS doesn't hand a share extension
/// the suggestion picked (`NSExtensionContext.intent` is unavailable there).
///
/// The donation stays on this device, in the system's own store: the chat's name, its picture
/// when it has one, and the conversation ID (`ShareTargets.conversationID`), never what you wrote.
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

    /// Signing out of the gateway `key` names.
    static func forget(gateway key: String) {
        #if os(iOS)
            INInteraction.delete(with: key) { _ in }
        #endif
    }
}
