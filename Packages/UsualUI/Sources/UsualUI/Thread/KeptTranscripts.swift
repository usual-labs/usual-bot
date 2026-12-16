import HermesKit
import SwiftUI

/// The chats you were in last, kept built out of sight, so going back to one shows it at once
/// instead of building and laying out its messages again: most of a switch (see the known issues).
struct RecentChats: Equatable {
    /// On the Mac, the chat shown and the seven before it. Going back to one takes about three
    /// quarters of the time of building it again; each one kept holds its messages' views (about
    /// 15 MB) and adds a millisecond or two to every switch (see the known issues). iPhone pushes
    /// a pane for each chat, so it keeps none.
    #if os(macOS)
        static let limit = 8
    #else
        static let limit = 1
    #endif

    let limit: Int
    /// In the order they were first kept: a chat's place doesn't move as you go back to it, so its
    /// view stays where it is.
    private(set) var ids: [Contact.ID] = []
    /// The least recently shown first.
    private var uses: [Contact.ID] = []

    init(limit: Int = Self.limit) {
        self.limit = max(limit, 1)
    }

    /// Shows `id`, letting go of the chat shown longest ago when there are too many.
    mutating func use(_ id: Contact.ID) {
        if !ids.contains(id) { ids.append(id) }
        uses.removeAll { $0 == id }
        uses.append(id)
        while ids.count > limit, let oldest = uses.first {
            uses.removeFirst()
            ids.removeAll { $0 == oldest }
        }
    }

    /// What's kept once `id` is shown, before `use` has run: the first layout of a switch comes
    /// before `onChange`.
    func showing(_ id: Contact.ID) -> [Contact.ID] {
        var next = self
        next.use(id)
        return next.ids
    }
}

/// A chat kept out of sight: the contact and the chat behind it.
struct KeptChat {
    let contact: Contact
    let thread: ChatThread
}

/// One chat's transcript in `ThreadPane`, shown or kept out of sight (`ConversationSight`). Equal
/// while what it shows is: `jumped` is a new closure on every update of the pane, and comparing it
/// would build every kept transcript again each time. Nor does it count what changes as the Bot
/// works (`Contact.inItsConversation`).
///
/// What's the chat's own in the environment is set here and nowhere above: a value set on the
/// pane changes with each switch, and with it the environment of every kept conversation.
struct KeptTranscript: View, @MainActor Equatable {
    let chat: KeptChat
    let sight: ConversationSight
    let jump: MessageJump?
    let actions: MessageActions
    let editing: TranscriptItem.ID?
    let jumped: () -> Void

    var body: some View {
        TranscriptView(thread: chat.thread, agentName: chat.contact.name, jump: jump, jumped: jumped)
            .equatable()
            .environment(\.sentImages, chat.thread.sentImages)
            .environment(\.mediaProfile, chat.contact.details?.profile ?? chat.contact.id)
            .environment(\.chatContact, chat.contact.inItsConversation)
            .environment(\.messageActions, actions)
            .environment(\.editingFrom, editing)
            .environment(\.conversationSight, sight)
            .leavesRoomForComposer(of: chat.contact.id)
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.chat.contact.inItsConversation == rhs.chat.contact.inItsConversation && lhs.chat.thread === rhs.chat.thread
            && lhs.sight === rhs.sight && lhs.jump == rhs.jump && lhs.actions == rhs.actions
            && lhs.editing == rhs.editing
    }
}

/// Whether a conversation is the one on screen. A kept conversation (`RecentChats`) has one for
/// as long as it's kept, and a switch changes what two of these say and nothing else: not the
/// conversations' views, their order or their environment. SwiftUI answered a change to any of
/// those by going through every message of both chats and putting both scroll views into the
/// window again, which was most of a switch, and more the more of a chat was loaded (see the
/// known issues). A conversation kept out of sight is still laid out, so it shows at once, but
/// isn't drawn, clicked, read by VoiceOver or acting for the chat on screen: its widgets stop,
/// secrets typed into a card go, and what it would announce stays quiet.
@MainActor @Observable final class ConversationSight {
    private(set) var shown: Bool
    /// The conversation's scroll view on the Mac, which hides itself (`TranscriptScrollView`).
    /// Told there and then: a view that reads `shown` hears an update later.
    @ObservationIgnored var heard: ((Bool) -> Void)?

    init(shown: Bool) {
        self.shown = shown
    }

    func show(_ shown: Bool) {
        guard shown != self.shown else { return }
        self.shown = shown
        heard?(shown)
    }
}

/// The kept chats' sights, one each for as long as its chat is kept.
@MainActor final class KeptSights {
    private var sights: [Contact.ID: ConversationSight] = [:]

    /// A chat's, made as the chat is first kept, so its first layout is already shown or not.
    func sight(of chat: Contact.ID, shown: Bool) -> ConversationSight {
        if let sight = sights[chat] { return sight }
        let sight = ConversationSight(shown: shown)
        sights[chat] = sight
        return sight
    }

    /// Shows one chat and hides the rest, letting go of those no longer kept.
    func show(_ chat: Contact.ID, of kept: [Contact.ID]) {
        sights = sights.filter { kept.contains($0.key) }
        for (id, sight) in sights { sight.show(id == chat) }
    }
}

extension EnvironmentValues {
    /// The conversation these views are in; `nil` outside a kept one, which is always shown.
    @Entry var conversationSight: ConversationSight? = nil
}

extension ConversationSight? {
    /// `false` in a conversation kept out of sight.
    @MainActor var isShown: Bool { self?.shown ?? true }
}

/// Its content only while the conversation it's in is on screen. A view of its own, so a switch
/// runs this body and not the conversation's.
struct WhileShown<Content: View>: View {
    @Environment(\.conversationSight) private var sight
    @ViewBuilder let content: Content

    var body: some View {
        if sight.isShown { content }
    }
}

/// How tall a chat's message box is, drawn over the bottom of its conversation (`chatBars`). An
/// object, as `ConversationSight` is: a switch, or a box growing a line, changes what it says
/// and not every kept conversation's environment.
@MainActor @Observable final class ComposerRoom {
    var chat: Contact.ID?
    var height: CGFloat = 0
}

extension EnvironmentValues {
    @Entry var composerRoom: ComposerRoom? = nil
}

extension View {
    /// Leaves room under a conversation for its own chat's message box. Boxes differ in height
    /// from chat to chat (a notice, a goal, queued messages), and the kept conversations share
    /// one box: a conversation keeps the height its box last had, so a switch lays out again only
    /// one whose box changed, not every kept one. Mac only: iPhone keeps none, and its box is a
    /// bar of its own.
    func leavesRoomForComposer(of chat: Contact.ID) -> some View {
        #if os(macOS)
            modifier(ComposerRoomKeeping(chat: chat))
        #else
            self
        #endif
    }
}

#if os(macOS)
    private struct ComposerRoomKeeping: ViewModifier {
        let chat: Contact.ID
        @Environment(\.composerRoom) private var room
        @State private var kept: CGFloat = 0

        /// The box's height while it's this chat's.
        private var own: CGFloat? { room?.chat == chat ? room?.height : nil }

        func body(content: Content) -> some View {
            let own = own
            let _ = ComposerRoomLog.note(
                "keeper \(chat): room is \(room?.chat ?? "nil")'s, own \(ComposerRoomLog.points(own)), "
                    + "kept \(ComposerRoomLog.points(kept)), leaves \(ComposerRoomLog.points(own ?? kept))")
            return
                content
                .safeAreaBar(edge: .bottom, spacing: 0) {
                    Color.clear.frame(height: (own ?? kept) + ComposerFloor.clearance)
                }
                .onChange(of: own, initial: true) {
                    if let own {
                        ComposerRoomLog.note("keeper \(chat) keeps \(ComposerRoomLog.points(own))")
                        kept = own
                    }
                }
        }
    }
#endif
