import HermesKit
import SwiftUI

extension Glance {
    /// Who waits on you and who works, from the same rows as "Waiting on you" and the sidebar's
    /// working dots, for the widgets and the menu bar. One entry per chat, in sidebar order. It
    /// keeps each row's title, which names the Bot and what it wants, and leaves out its detail
    /// (an approval's command).
    @MainActor public static func of(_ model: AppModel, now: Date = .now) -> Glance {
        guard model.isSignedIn else { return Glance(isSignedIn: false, isOnline: false, updated: now) }
        let contacts = model.sections.ordered(model.sidebarContacts)
        let rows = WaitingOnYou.rows(model: model, contacts: contacts)
        var waiting: [Chat] = []
        for contact in contacts {
            let own = rows.filter { $0.contact.id == contact.id }
            guard let first = own.first else { continue }
            waiting.append(chat(contact, status: first.title, count: own.count))
        }
        let working = contacts.filter { $0.activity == .working }.map { contact in
            chat(
                contact,
                status: contact.kind == .agent
                    ? String(localized: "\(contact.name) is working")
                    : String(localized: "Replying in \(contact.name)"))
        }
        return Glance(isSignedIn: true, isOnline: model.isOnline, waiting: waiting, working: working, updated: now)
    }

    private static func chat(_ contact: Contact, status: String, count: Int = 0) -> Chat {
        Chat(
            id: contact.id, name: contact.name, tint: contact.tintHex, isRoom: contact.kind != .agent, status: status,
            count: count)
    }
}

extension Contact {
    /// The colour its avatar wears, as `#RRGGBB`, for places without the app's palette.
    public var tintHex: String {
        let style = AvatarStyle(seed: id, paletteCount: Theme.agentColors.count)
        let rgb = tint.flatMap(RGB.init(css:)) ?? Theme.agentColors[style.paletteIndex]
        func byte(_ value: Double) -> Int { Int((min(max(value, 0), 1) * 255).rounded()) }
        return String(format: "#%02X%02X%02X", byte(rgb.red), byte(rgb.green), byte(rgb.blue))
    }
}
