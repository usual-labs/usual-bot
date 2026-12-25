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

/// Mac: while a side panel opens or closes, the chats kept out of sight keep the width they had
/// (`width`), so the first frame lays out only the chat on screen. The first `released` of them,
/// in the order they're kept, have taken the new width since.
struct PanelHold: Equatable {
    let width: CGFloat
    let released: Int
}

extension EnvironmentValues {
    @Entry var panelHold: PanelHold? = nil
}

#if os(macOS)
    extension EnvironmentValues {
        /// The zooms of a pane's kept chats (`KeptZooms`).
        @Entry var keptZooms: KeptZooms? = nil
    }
#endif

/// A kept transcript at the width a side panel's slide holds it to (`PanelHold`), or at the
/// pane's, and on the Mac at the zoom it was laid out at until it's let go (`KeptZooms`).
/// `order` is its place among the chats kept out of sight; `nil` on screen, which is never
/// held. A view of its own, so a change to a hold runs this body and not the pane's.
struct HeldWidth<Content: View>: View {
    let chat: Contact.ID
    let order: Int?
    @ViewBuilder let content: Content
    @Environment(\.panelHold) private var hold
    #if os(macOS)
        @Environment(\.keptZooms) private var zooms
        @Environment(\.windowZoom) private var zoom
    #endif

    var body: some View {
        #if os(macOS)
            WidthHold(width: width) {
                content.modifier(AtZoom(zoom: zoom, held: zooms?.held(chat, shown: order == nil, at: zoom)))
            }
        #else
            WidthHold(width: width) { content }
        #endif
    }

    private var width: CGFloat? {
        guard let order, let hold, order >= hold.released else { return nil }
        return hold.width
    }
}

/// Offers its one view `width`, or its own width with none, and takes the room it's offered
/// either way: a held chat wider than the pane mustn't widen the pane.
private struct WidthHold: Layout {
    let width: CGFloat?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard width != nil else { return subviews.first?.sizeThatFits(proposal) ?? .zero }
        return proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin, anchor: .topLeading,
            proposal: ProposedViewSize(width: width ?? bounds.width, height: bounds.height))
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
    /// Mac: how tall this chat's message box was when last measured (`ComposerRooms`).
    let composerRoom: CGFloat?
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
            .leavesRoomForComposer(composerRoom)
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.chat.contact.inItsConversation == rhs.chat.contact.inItsConversation && lhs.chat.thread === rhs.chat.thread
            && lhs.sight === rhs.sight && lhs.composerRoom == rhs.composerRoom && lhs.jump == rhs.jump
            && lhs.actions == rhs.actions && lhs.editing == rhs.editing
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

    /// `shown`, read without a view that reads it hearing a change: for counting only.
    var quietlyShown: Bool { _shown }
    #if DEBUG
        /// Tests: how often each of this conversation's message rows ran its body, by item ID.
        /// `PerfCounts`' counts are the whole process's, and other tests' windows lay out rows,
        /// the demo's same items among them, while a test spins the run loop.
        @ObservationIgnored var rowBodiesByItem: [Int: Int] = [:]
    #endif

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

/// How tall the message box on screen is, with the bars over it, drawn over the bottom of its
/// conversation (`chatBars`). For what follows the chat on screen, as the chat rail does. The kept
/// conversations take their room from `ComposerRooms` instead.
@MainActor @Observable final class ComposerRoom {
    var height: CGFloat = 0
}

extension EnvironmentValues {
    @Entry var composerRoom: ComposerRoom? = nil
}

/// The message box and its bars, measured, with the chat they were built for. Measured as one
/// value: the box's height and the chat it belongs to can't come apart.
struct ComposerMeasure: Equatable {
    let chat: Contact.ID
    let height: CGFloat
    /// The bars over the box report this chat (`ShowsOverComposer`). Until they do, after a
    /// switch, the room above the box is still the last chat's, so the height may be wrong. Such
    /// a measure is dropped; nothing is lost, as the settled one that follows has the full height.
    let settled: Bool
}

/// The room each kept conversation leaves for its own chat's message box. Boxes differ in height
/// from chat to chat (a notice, a goal, queued messages), and the kept chats share one box. So
/// each chat keeps the height its box last had, filed under the chat it was measured for: no chat
/// can take another chat's height. A switch changes nothing here unless the chat's box has changed
/// since, and then only that chat's room.
///
/// A value in the pane's state, not an observed object. When kept conversations read the height
/// from an observed object, a Debug log showed their bodies running inside the write of a new
/// height and reading the old one. Why nothing ran them again after is a reading, not known (see
/// the known issues).
struct ComposerRooms: Equatable {
    /// Every chat measured, kept or not: a few numbers, and a chat that comes back into the kept
    /// ones has its room at once.
    private var heights: [Contact.ID: CGFloat] = [:]

    func room(for chat: Contact.ID) -> CGFloat? { heights[chat] }

    /// Files a measure under its chat. `false` when it changes nothing, so the pane's state is
    /// left alone.
    mutating func take(_ measure: ComposerMeasure) -> Bool {
        guard measure.settled, heights[measure.chat] != measure.height else { return false }
        heights[measure.chat] = measure.height
        return true
    }
}

extension View {
    /// Leaves room under a conversation for its own chat's message box (`ComposerRooms`), which
    /// is drawn over it. `nil` before the box has been measured. Mac only: iPhone keeps no chats,
    /// and its box is a bar of its own.
    @ViewBuilder func leavesRoomForComposer(_ height: CGFloat?) -> some View {
        #if os(macOS)
            safeAreaBar(edge: .bottom, spacing: 0) {
                Color.clear.frame(height: (height ?? 0) + ComposerFloor.clearance)
            }
        #else
            self
        #endif
    }
}
