import HermesKit
import SwiftUI

/// The iPhone's taps in the chat or room on screen: a crisp one as your message goes, and a
/// rounder, heavier one as a Bot's message lands (`ReplyTaps` says which). Two kinds, so you can
/// tell them apart with the phone in a pocket. Not on the Mac, where a trackpad tap under a
/// resting hand would be a surprise. Both follow the system's haptics setting.
struct ConversationHaptics: ViewModifier {
    /// The messages you've sent here (`ChatThread.sends`).
    let sends: Int
    /// The Bots' messages so far.
    let replies: Int
    /// A reply is running, or a room's members are at work.
    let running: Bool
    /// A reloaded transcript counts afresh: its messages aren't arriving.
    var load = 0

    #if os(iOS)
        @Environment(\.conversationSight) private var sight
        @Environment(\.scenePhase) private var phase
        @State private var taps = ReplyTaps()
        @State private var replyTaps = 0

        /// On screen, in an app you're looking at: a change seen as the app comes back, such as a
        /// notification's Reply, isn't one you'd feel then.
        private var felt: Bool { sight.isShown && phase == .active }

        func body(content: Content) -> some View {
            content
                .sensoryFeedback(.impact(flexibility: .rigid), trigger: sends) { old, new in felt && new > old }
                .sensoryFeedback(.impact(weight: .medium), trigger: replyTaps)
                .onChange(of: ReplyTaps.Seen(load: load, replies: replies, running: running), initial: true) {
                    _, seen in
                    if taps.update(seen), felt { replyTaps += 1 }
                }
        }
    #else
        func body(content: Content) -> some View { content }
    #endif
}

extension TranscriptItem {
    /// A Bot's message to you: in a chat, or a member's in a room.
    var isBotReply: Bool {
        switch content {
        case .assistant, .member: true
        default: false
        }
    }
}
