import HermesKit

#if os(macOS)
    /// What the Mac's hover bar shows for a message, left to right, and what its "…" menu holds.
    /// Under a reply, Copy and Read Aloud are icons of their own and leave the menu (December
    /// 2026, the developer's call); beside your bubble the bar is as it was. The right-click menu
    /// keeps everything.
    enum MessageBarItems {
        enum Icon: Hashable { case react, reply, copy, readAloud, more }
        enum MenuItem: Hashable { case copy, copyLink, readAloud, markUnread, pin, unpin, edit, tryAgain, undo }

        /// `canRead`: Read Aloud is offered (`MessageRow.canRead`), only for words and not in a call.
        static func icons(_ item: TranscriptItem, _ actions: MessageActions, isMine: Bool, canRead: Bool) -> [Icon] {
            var icons: [Icon] = actions.canReact(item) ? [.react] : []
            icons.append(.reply)
            if !isMine {
                icons.append(.copy)
                if canRead { icons.append(.readAloud) }
            }
            icons.append(.more)
            return icons
        }

        static func menu(_ item: TranscriptItem, _ actions: MessageActions, isMine: Bool, canRead: Bool)
            -> [MenuItem]
        {
            var items: [MenuItem] = isMine ? [.copy] : []
            if actions.copyLink != nil, item.isLinkable { items.append(.copyLink) }
            if isMine, canRead { items.append(.readAloud) }
            if actions.markUnread != nil { items.append(.markUnread) }
            if let pins = actions.pins, pins.canPin(item) { items.append(pins.isPinned(item) ? .unpin : .pin) }
            if actions.canEdit(item) { items.append(.edit) }
            if actions.canRetry(item) { items.append(.tryAgain) }
            if actions.canRewind(item) { items.append(.undo) }
            return items
        }
    }
#endif
