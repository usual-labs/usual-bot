import HermesKit

/// What a picture that stands alone shows for its chat: on its rim, beside its name, and whether
/// the name is bold. The rail puts one mark on the rim: needs you, else the count, else working,
/// else marked unread. Pinned tiles put the count (or the marked-unread dot) beside the name, where
/// a picture's line art can't swallow it, so the rim keeps only the status and both show at once.
/// On the Mac a name that can't share its line with the count keeps the count on the rim.
struct UnreadMarks: Equatable {
    enum Rim: Equatable { case needsYou, count(Int), working, markedUnread }
    enum BesideName: Equatable { case count(Int), dot }

    var rim: Rim?
    var besideName: BesideName?
    var nameIsBold: Bool
}

extension UnreadMarks {
    init(activity: Contact.Activity, unreadCount: Int, isMarkedUnread: Bool, countBesideName: Bool) {
        let unread: BesideName? = unreadCount > 0 ? .count(unreadCount) : isMarkedUnread ? .dot : nil
        nameIsBold = unread != nil
        switch (activity, countBesideName) {
        case (.needsYou, _): rim = .needsYou
        case (.working, true): rim = .working
        case (_, true): rim = nil
        case (_, false) where unreadCount > 0: rim = .count(unreadCount)
        case (.working, false): rim = .working
        case (.idle, false): rim = isMarkedUnread ? .markedUnread : nil
        }
        besideName = countBesideName ? unread : nil
    }

    init(_ contact: Contact, countBesideName: Bool) {
        self.init(
            activity: contact.activity, unreadCount: contact.unreadCount, isMarkedUnread: contact.isMarkedUnread,
            countBesideName: countBesideName)
    }
}
