import Foundation

extension AppModel {
    /// The Always-allow rules of `contact`'s profile. Call `AlwaysAllowList.refresh()` to load them.
    public func allowed(for contact: Contact) -> AlwaysAllowList {
        if let list = allowLists[contact.id] { return list }
        let list = AlwaysAllowList(profile: contact.details?.profile ?? contact.id, auth: { [weak self] in self?.auth })
        #if DEBUG
            if isDemo { list.showDemo(DemoApprovals.rules[contact.id] ?? []) }
        #endif
        allowLists[contact.id] = list
        return list
    }
}
