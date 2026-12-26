import SwiftUI

/// What a chat's pane shows on request: a call, Find, the export and What You've Allowed. The pane
/// keeps its own, or, on the Mac, takes the one its side panel shares (`ProfileSide`): the Bot's
/// profile starts a call and opens Find in the chat beside it.
@MainActor @Observable final class ChatControls {
    var calling = false
    var showsExport = false
    var showsAllowed = false
    /// Find, pins and the other ways through the chat.
    let finder = ChatFinder()
}

extension EnvironmentValues {
    @Entry var chatControls: ChatControls? = nil
}
