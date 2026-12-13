import HermesKit
import SwiftUI

/// Picking a chat in the sidebar, from its pinned tile or ⌘K. Another chat opens; the chat already
/// open is opened again, as Messages does: that reads it, so a mark from Mark as Unread goes, and
/// the app is told again it's the chat on screen.
enum ChatPicking {
    static func binding(_ selection: Binding<Contact.ID?>, reopen: @escaping (Contact.ID) -> Void)
        -> Binding<Contact.ID?>
    {
        Binding(
            get: { selection.wrappedValue },
            set: { picked in
                if let picked, picked == selection.wrappedValue {
                    reopen(picked)
                } else {
                    selection.wrappedValue = picked
                }
            })
    }
}
