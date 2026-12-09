import Foundation

extension AppModel {
    func makePhoneAccess() -> PhoneAccess {
        #if os(iOS)
            let device: (any PhoneDevice)? = NativePhone()
        #else
            // The Mac answers nothing: a Bot's phone tools reach the iPhone.
            let device: (any PhoneDevice)? = nil
        #endif
        let phone = PhoneAccess(device: device, auth: { [weak self] in self?.auth }, defaults: defaults)
        phone.isForeground = { [weak self] in self?.isForeground ?? false }
        phone.pushDevice = { [weak self] in self?.phoneWakeDevice }
        return phone
    }

    /// This device's ID in the usual-bot plugin, when it pushes here and can wake it for a Bot's
    /// phone tools.
    private var phoneWakeDevice: String? {
        guard push.isActive, push.path == UsualPlugin.path,
            !UsualPlugin.isOlder(push.pluginVersion, than: UsualPlugin.phoneWakeVersion)
        else { return nil }
        return relay.registration?.id
    }

    /// Answers what Bots asked of this phone: `profile`'s, or every Bot's with access. The app
    /// calls it when it comes to the front.
    public func answerPhone(_ profile: String? = nil) async {
        await phone.answer(profile)
    }

    /// The silent push a Bot's phone tool sent (`PushRelay.phoneWake`): answered now, in the time
    /// iOS gives a woken app. Only the gateway in use: another's sign-in isn't loaded.
    public func phoneWoken(_ wake: PushRelay.PhoneWake) async -> Bool {
        // Launched just for this, the saved sign-in isn't read yet.
        await restore()
        guard wake.gateway == nil || wake.gateway == activeGateway?.id, auth != nil,
            !phone.choices(for: wake.profile).isEmpty
        else { return false }
        await phone.answer(wake.profile)
        return true
    }

    /// A chat showed a `mobile_*` tool starting: its Bot is waiting on this phone, so answer now
    /// rather than at the next wake-up.
    func phoneToolStarted(in chat: Contact.ID) {
        guard phone.isAvailable, isForeground else { return }
        let profile = (contacts + hiddenBots).first { $0.id == chat }?.details?.profile ?? chat
        Task { await phone.answer(profile) }
    }

    #if DEBUG
        /// Scout reads your calendar (`DemoPhone`), and its chat shows an answer from it.
        func showDemoPhone() {
            #if os(iOS)
                // The Mac's demo has no phone either: no Phone pages there.
                phone.device = DemoPhone()
            #endif
            phone.showDemo([
                "scout": PhoneChoices(
                    readsCalendar: true, calendars: DemoPhone.calendars.prefix(2).map(\.id))
            ])
        }
    #endif
}
