import Foundation

extension AppModel {
    /// `contact`'s computer. Call `BotScreen.refresh()` to learn whether it has one.
    public func screen(for contact: Contact) -> BotScreen {
        if let screen = screens[contact.id] { return screen }
        let profile = contact.details?.profile ?? contact.id
        #if DEBUG
            if isDemo {
                let screen = BotScreen.demo(profile: profile)
                screens[contact.id] = screen
                wireHandoff(of: screen, id: contact.id)
                return screen
            }
        #endif
        let screen = BotScreen(
            profile: profile, channel: { [weak self] in self?.channel },
            gateway: { [weak self] in self?.auth?.gateway },
            makeSocket: makeScreenSocket)
        screens[contact.id] = screen
        wireHandoff(of: screen, id: contact.id)
        return screen
    }

    /// Keeps the Bot's chat told whether its computer can be opened, for the "needs you" card.
    private func wireHandoff(of screen: BotScreen, id: Contact.ID) {
        screen.handoffChanged = { [weak self] ready in self?.threads[id]?.computerReady = ready }
        threads[id]?.computerReady = screen.offersHandoff
    }

    /// A reply asked you to the Bot's computer: learn whether it has one to open, and a still.
    func lookAtComputer(of id: Contact.ID) {
        guard let contact = contacts.first(where: { $0.id == id }), contact.kind == .agent else { return }
        let screen = screen(for: contact)
        Task { await screen.refreshWithStill() }
    }
}
