import HermesKit
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// What you can do to a message. Set by the chat or room; reactions exist only in chats with one
/// agent (rooms have no reaction call).
struct MessageActions: Equatable {
    /// The chat these act on. Two with the same one do the same, so a chat's messages aren't
    /// drawn again each time the pane hands down a new copy; without one, every copy is new.
    var owner: Owner?
    var canReact: (TranscriptItem) -> Bool = { _ in false }
    var react: (String?, TranscriptItem) -> Void = { _, _ in }
    var reply: (TranscriptItem) -> Void = { _ in }
    /// Quotes the words you selected in a message in your next one, with what you said to them.
    var quote: (TranscriptItem, String, String) -> Void = { _, _, _ in }
    /// Chats only: a message of yours, which can be edited.
    var canEdit: (TranscriptItem) -> Bool = { _ in false }
    /// Chats only: the Bot's last reply, which can be asked again.
    var canRetry: (TranscriptItem) -> Bool = { _ in false }
    /// Chats only: your last message, which can be taken back.
    var canRewind: (TranscriptItem) -> Bool = { _ in false }
    /// Why those can't run on this message right now; they show greyed out with it.
    var rewindUnavailable: (TranscriptItem) -> String? = { _ in nil }
    var edit: (TranscriptItem) -> Void = { _ in }
    var retry: (TranscriptItem) -> Void = { _ in }
    var undo: (TranscriptItem) -> Void = { _ in }
    /// Chats only: Mark as Unread from this message, which opening the chat again goes back to.
    /// `nil` hides it.
    var markUnread: ((TranscriptItem) -> Void)?
    /// Pin and Unpin, kept on this device; `nil` hides them.
    var pins: MessagePins?
    /// Copy Link: a `usualbot://` link to the message (`ChatLink`); `nil` hides it.
    var copyLink: ((TranscriptItem) -> Void)?

    struct Owner: Hashable {
        let chatID: String
        /// Quotes carry the name.
        let name: String
        let thread: ObjectIdentifier
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.owner != nil && lhs.owner == rhs.owner && (lhs.markUnread == nil) == (rhs.markUnread == nil)
            && (lhs.pins == nil) == (rhs.pins == nil) && (lhs.copyLink == nil) == (rhs.copyLink == nil)
    }
}

extension EnvironmentValues {
    @Entry var messageActions: MessageActions?
    /// Quotes words selected in the message around it in the next message, with your reply to
    /// them; `nil` where a message can't be replied to.
    @Entry var quoteSelection: QuoteSelection?
}

/// Quotes words selected in `item`. A value, not a closure: SwiftUI can't tell one closure from
/// the next, so any change above a message ran every paragraph's text again, in every kept chat.
#if os(macOS)
    /// A message's right-click menu, for what draws a menu of its own inside the message (a table
    /// card) to end with. Equal while the message and its actions are, so a row running again
    /// doesn't change it for every view inside.
    struct MessageMenu: Equatable {
        let item: TranscriptItem
        let actions: MessageActions
        let items: () -> AnyView

        static func == (a: MessageMenu, b: MessageMenu) -> Bool { a.item == b.item && a.actions == b.actions }
    }

    extension EnvironmentValues {
        @Entry var messageMenu: MessageMenu? = nil
    }
#endif

struct QuoteSelection: Equatable {
    let actions: MessageActions
    let item: TranscriptItem

    func callAsFunction(_ words: String, _ reply: String) {
        actions.quote(item, words, reply)
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.actions == rhs.actions && lhs.item.id == rhs.item.id
    }
}

/// The quick reactions, as in Messages and Grok Bot, and the rest behind + (or More Reactions).
let quickReactions = ["👍", "👎", "❤️", "😂", "🎉"]
let moreReactions = [
    "🙏", "👀", "🔥", "✅", "💯", "🤔", "😮", "😢", "👏", "🚀", "💡", "⚠️", "🙌", "😅", "🤝", "⭐️", "🧐", "❌",
]

/// A message in a transcript with its actions: a bar on hover and a right-click menu (Mac), a
/// touch-and-hold sheet (iPhone), VoiceOver actions on both, and its reactions underneath.
struct MessageRow<Content: View>: View {
    let item: TranscriptItem
    /// The text Copy takes.
    let text: String
    /// Who wrote it, which VoiceOver says first: "You", the agent or a room member.
    let author: String
    /// The chat's agent, who reacts to messages.
    let agentName: String
    /// Your own messages sit on the right, so their reactions do too.
    let isMine: Bool
    /// A Bot's words can be read aloud; your own messages and command output can't.
    var readsAloud = false
    /// How far the bubble starts from the row's edge: a room member's avatar sits before it.
    var bubbleInset: CGFloat = 0
    /// Dates, places, phone numbers and file paths in `text` act on a tap or click. Off while a
    /// reply is still coming in, and for what isn't a message's words.
    var detectsText = false
    /// A reply still coming in, which has no time yet.
    var isWriting = false
    @ViewBuilder let content: Content

    @Environment(\.messageActions) private var actions
    @Environment(\.selectText) private var selectText
    @Environment(\.chatContact) private var chatContact
    @Environment(\.playbackScope) private var playbackScope
    @Environment(\.conversationSight) private var sight
    /// The pointer is over the message, or left it a moment ago (on its way to the bar).
    @State private var overMessage = false
    @State private var overBar = false
    @Environment(\.colorScheme) private var colorScheme
    @State private var leaving: Task<Void, Never>?
    @State private var picking = false
    /// The bar's Copy says Copied for a moment, as a table card's does.
    @State private var copied = false
    /// What detection found in `text`, once it has run.
    @State private var detected: DetectedTextFound?
    #if os(macOS)
        @Environment(\.windowZoom) private var zoom
    #endif
    #if os(iOS)
        @State private var menuShown = false
        @State private var pressing = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        /// What was picked in the menu, run once it has closed.
        @State private var afterMenu: (() -> Void)?
        @State private var tableHold = TableHoldRegistry()
        /// The table the hold landed on, if any: its Copy Table and Expand use that card's sort.
        @State private var heldTable: TableHoldRegistry.Card?
    #endif

    var body: some View {
        let _ = PerfCounts.rowBodyRan(item.id, in: sight)
        row
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text(author))
    }

    @ViewBuilder private var row: some View {
        #if os(macOS)
            // The bar sits left of your bubble, in a slot beside it, and under a reply, which has
            // the column's full width: in the gap to what comes next, which the reply makes sure
            // is tall enough. Never over words. The room is always there, so nothing moves when
            // the bar appears. Padding and an overlay rather than a stack with a spacer: a stack
            // measures each message several ways to share out the room, which made opening a long
            // chat slow.
            // The room grows with the zoom, as the bar does: at a fixed width a zoomed-in bar
            // spilled over the bubble.
            let slot: CGFloat = actions == nil || !isMine ? 0 : barWidth + 6
            // The whole rectangle answers a right-click, from a background: a content shape on the
            // message itself would also stop clicks on what reaches past it, as Reply over a
            // selection's first line does.
            message
                .background { Color.clear.contentShape(Rectangle()) }
                .contextMenu { if let actions { menu(actions) } }
                .padding(.leading, slot)
                .overlay(alignment: barAlignment) { placedBar }
                // Near the message shows the bar: where the bar goes, hidden bar and all, and a
                // margin on the outer side. No further above or below, where it would reach the
                // next message and show two bars at once.
                .background {
                    Color.clear
                        .padding(isMine ? .trailing : .leading, -Self.nearMargin)
                        .padding(.bottom, isMine ? 0 : -(barGap + barHeight))
                        .onPointer(hoverMessage)
                }
                .padding(.bottom, actions == nil || isMine ? 0 : Theme.replyBarRoom(for: zoom))
                .padding(isMine ? .leading : .trailing, isMine ? 70 : 0)
                // A two-finger swipe to the left shows every message's time (`TimeSwipe`).
                .modifier(RevealSlide(moves: isMine))
                // A two-finger swipe to the right replies to this message (`ReplySwipe`).
                .modifier(ReplySwipeIfAble(item: item, actions: actions))
                .frame(maxWidth: .infinity, alignment: isMine ? .trailing : .leading)
                .overlay(alignment: Alignment(horizontal: .trailing, vertical: .firstTextBaseline)) {
                    if let date = item.date, !isWriting { StripTime(date: date) }
                }
        #else
            message
                // Your bubbles leave the agent's side clear, as in any messenger.
                .padding(.leading, isMine ? 48 : 0)
                .frame(maxWidth: .infinity, alignment: isMine ? .trailing : .leading)
                // Pulling the conversation left shows it.
                .overlay(alignment: .trailing) { if let date = item.date { RevealedTime(date: date) } }
                .scaleEffect(pressing && !reduceMotion ? 0.97 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: pressing)
                .environment(\.selectsTextInPlace, false)
                .environment(\.tableHold, tableHold)
                .coordinateSpace(.named(TableHold.space))
                .gesture(
                    MessageLongPress { down in
                        pressing = down && actions != nil
                    } began: { point in
                        if actions != nil {
                            heldTable = tableHold.card(at: point)
                            menuShown = true
                        }
                    }
                )
                .sensoryFeedback(.impact(weight: .medium), trigger: menuShown) { _, shown in shown }
                .sheet(isPresented: $menuShown, onDismiss: runAfterMenu) {
                    if let actions { menuSheet(actions) }
                }
                .sheet(isPresented: $picking) {
                    if let actions {
                        picker(actions)
                            .presentationDetents([.height(280)])
                            .presentationDragIndicator(.visible)
                    }
                }
                // Outside the hold, so the row's whole width swipes but only the message holds.
                .modifier(SwipeToReplyIfAble(item: item, actions: actions))
        #endif
    }

    private var message: some View {
        let found = foundText
        return VStack(alignment: isMine ? .trailing : .leading, spacing: 4) {
            content
                .environment(\.quoteSelection, actions.map { QuoteSelection(actions: $0, item: item) })
                .environment(\.detectedText, found)
                #if os(macOS)
                    // A table card's own menu ends with the message's, so a right-click on it can reply.
                    .environment(
                        \.messageMenu,
                        actions.map { actions in
                            MessageMenu(item: item, actions: actions) { AnyView(menu(actions)) }
                        })
                #endif
                // A reply split around a table marks its first text bubble's middle (`SplitReply`).
                .alignmentGuide(.messageMiddle) { $0[explicit: .messageMiddle] ?? $0[VerticalAlignment.center] }
            if isReading { stopReadingPill.padding(.leading, bubbleInset) }
            if !item.reactions.isEmpty { reactionPills }
        }
        // On each part of the message, so VoiceOver offers them wherever it lands.
        .accessibilityActions {
            if let actions { accessibilityActions(actions) }
            ForEach(found?.items ?? []) { entry in
                ForEach(entry.actions()) { action in
                    Button("\(action.title): \(entry.text)") { action.run() }
                }
            }
        }
        .task(id: detectionKey) {
            guard let key = detectionKey else { return }
            let items = await DetectedText.detect(key)
            let found = DetectedTextFound(text: key.text, items: items)
            if detected != found { detected = found }
        }
    }

    // MARK: Detected text

    private var detectionKey: DetectedText.Key? {
        detectsText ? DetectedText.Key(id: item.id, text: text) : nil
    }

    /// The items found in `text`: from detection once it has run here, or from what an earlier
    /// row for the same message found, so a row drawn again shows them straight away.
    private var foundText: DetectedTextFound? {
        guard let key = detectionKey else { return nil }
        if let detected, detected.text == key.text { return detected }
        return DetectedText.cached(key).map { DetectedTextFound(text: key.text, items: $0) }
    }

    /// The menu's actions, for VoiceOver.
    @ViewBuilder private func accessibilityActions(_ actions: MessageActions) -> some View {
        if canReact(actions) { Button("React") { picking = true } }
        Button("Reply") { actions.reply(item) }
        Button("Copy", action: copy)
        if let copyLink = actions.copyLink, item.isLinkable { Button("Copy Link") { copyLink(item) } }
        if canRead { Button(readLabel, action: readAloud) }
        if actions.markUnread != nil { Button("Mark as Unread") { markUnread(actions) } }
        if let pins = actions.pins, pins.canPin(item) {
            Button(pins.isPinned(item) ? "Unpin" : "Pin") { pins.toggle(item) }
        }
        // VoiceOver can't grey an action out, so they're offered only while they'd run.
        if actions.rewindUnavailable(item) == nil {
            if actions.canEdit(item) { Button("Edit") { actions.edit(item) } }
            if actions.canRetry(item) { Button("Try Again") { actions.retry(item) } }
            if actions.canRewind(item) { Button("Undo") { actions.undo(item) } }
        }
    }

    private func canReact(_ actions: MessageActions) -> Bool { actions.canReact(item) }

    /// An outlined face. macOS 26 swaps the face symbols with the appearance: `face.smiling` is
    /// filled in dark mode, and `.inverse` is the outline there.
    private var reactSymbol: String { colorScheme == .dark ? "face.smiling.inverse" : "face.smiling" }

    // MARK: Read aloud

    private var readingKey: String {
        ReadAloud.key(scope: playbackScope, chat: chatContact?.id ?? "", item: item.id)
    }

    private var isReading: Bool { readsAloud && ReadAloud.shared.key == readingKey }

    /// Not during a call, which speaks for itself, and not a reply that's only code or a file.
    private var canRead: Bool {
        readsAloud && (isReading || (!ReadAloud.shared.inCall && SpokenReply.hasWords(in: text)))
    }

    private var readLabel: String { isReading ? String(localized: "Stop Reading") : String(localized: "Read Aloud") }

    @ViewBuilder private var readButton: some View {
        if canRead {
            Button(readLabel, systemImage: isReading ? "stop.circle" : "speaker.wave.2", action: readAloud)
        }
    }

    private func readAloud() {
        if isReading { ReadAloud.shared.stop() } else { ReadAloud.shared.read(text, key: readingKey) }
    }

    /// Under the message being read, so you can see which one it is and stop it without the menu.
    private var stopReadingPill: some View {
        Button(action: readAloud) {
            Label("Stop Reading", systemImage: "stop.fill").scaledFont(size: 12, weight: .medium)
        }
        .buttonStyle(.clickable(.bordered))
        .buttonBorderShape(.capsule)
        .controlSize(.small)
        .tint(Theme.ink)
        .transition(.opacity)
    }

    // MARK: Reactions under the message

    /// Capsules on the reply bubble's grey, so they show on any background; yours ringed in the
    /// chat's colour, as your messages are. A tinted `.bordered` capsule was a faint wash of the
    /// tint, which all but vanished on the dark window.
    private var reactionPills: some View {
        HStack(spacing: 4) {
            ForEach(Array(item.reactions.enumerated()), id: \.offset) { _, reaction in
                Button {
                    actions?.react(reaction.emoji, item)
                } label: {
                    Text(reaction.emoji)
                        .scaledFont(size: 14)
                        .padding(.horizontal, 8)
                        .zoomedFrame(height: 24)
                        .background(Theme.bubble, in: Capsule())
                        .overlay {
                            if !reaction.byAgent {
                                Capsule().strokeBorder(chatContact?.accent ?? Theme.ink, lineWidth: 1.5)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.clickable)
                .disabled(actions.map { !$0.canReact(item) } ?? true)
                .tip(reaction.byAgent ? String(localized: "From \(agentName)") : String(localized: "Your reaction"))
                .accessibilityLabel(
                    Text(reaction.byAgent ? "\(agentName) reacted \(reaction.emoji)" : "You reacted \(reaction.emoji)"))
            }
        }
    }

    // MARK: Mac: the hover bar

    #if os(macOS)
        /// Beside your bubble: its slot's width.
        private static var defaultBarWidth: CGFloat { 164 }
        /// Under a reply, where the room isn't taken from the message: five buttons and the time.
        private static var replyBarWidth: CGFloat { 220 }
        @Zoomed private var barWidth: CGFloat = Self.defaultBarWidth
        /// Under a reply, from its words to the bar (`Theme.replyBarGap`).
        private var barGap: CGFloat { isMine ? 0 : Theme.zoomed(Theme.replyBarGap, for: zoom) }
        /// Under a reply, the gap's height; beside your bubble there's room for more.
        private var defaultBarHeight: CGFloat { isMine ? 28 : Theme.replyBarHeight }
        private var barHeight: CGFloat { Theme.zoomed(defaultBarHeight, for: zoom) }
        /// From a bar button's edge to its icon.
        @Zoomed private var barIconInset: CGFloat = 7
        /// Yours is level with the message's middle, not with its reactions' too.
        private var barAlignment: Alignment {
            isMine ? Alignment(horizontal: .leading, vertical: .messageMiddle) : .bottomLeading
        }

        /// A reply's starts where the message ends, its first icon on the words' edge.
        private var placedBar: some View {
            barSlot
                .padding(.top, barGap)
                .padding(.leading, isMine ? 0 : bubbleInset - barIconInset)
                .alignmentGuide(.bottom) { $0[isMine ? .bottom : .top] }
        }

        /// How far beside the message, away from the bar, the pointer still counts as on it.
        private static var nearMargin: CGFloat { 24 }

        @ViewBuilder private var barSlot: some View {
            if let actions {
                let hovered = picking || overMessage || overBar
                ZStack {
                    // Made only while shown: its menu and popover for every message held up
                    // opening a long chat. A window behind others still tracks the pointer passing
                    // over it, so the bar also waits for the window to be active; only the row
                    // under the pointer reads that (`WhileActive`).
                    if hovered {
                        // Not over the times a swipe shows.
                        HiddenWhileRevealed {
                            WhileActive(always: picking, animation: .easeOut(duration: 0.12)) {
                                bar(actions)
                                    .onPointer { overBar = $0 }
                                    .testFrame("messageBar")
                            }
                        }
                        .transition(.opacity)
                    }
                }
                .animation(.easeOut(duration: 0.12), value: hovered)
                // Room for all three buttons and the time. A fixed size, so the bar coming and
                // going as the pointer passes doesn't lay the conversation out again.
                .zoomedFrame(
                    width: isMine ? Self.defaultBarWidth : Self.replyBarWidth, height: defaultBarHeight,
                    alignment: .leading)
            }
        }

        /// Leaving the message hides the bar after a moment, so the pointer can cross the gap
        /// to it; reaching the bar keeps it up.
        private func hoverMessage(_ inside: Bool) {
            leaving?.cancel()
            if inside {
                overMessage = true
            } else {
                leaving = Task {
                    try? await Task.sleep(for: .milliseconds(250))
                    if !Task.isCancelled { overMessage = false }
                }
            }
        }

        /// Bare icons, as in Grok's app: glass circles beside every message read as clutter.
        private func bar(_ actions: MessageActions) -> some View {
            HStack(spacing: 2) {
                // Grok shows when a message was sent only while you point at it.
                if isMine, let date = item.date { sentTime(date) }
                ForEach(MessageBarItems.icons(item, actions, isMine: isMine, canRead: canRead), id: \.self) {
                    barIcon($0, actions)
                }
                if !isMine, let date = item.date { sentTime(date) }
            }
            .scaledFont(size: 13, weight: .medium)
            .foregroundStyle(Theme.secondaryInk)
        }

        @ViewBuilder private func barIcon(_ icon: MessageBarItems.Icon, _ actions: MessageActions) -> some View {
            switch icon {
            case .react:
                barButton(reactSymbol, String(localized: "React")) { picking = true }
                    .popover(isPresented: $picking, arrowEdge: .bottom) { picker(actions) }
            case .reply:
                barButton("arrowshape.turn.up.left", String(localized: "Reply")) { actions.reply(item) }
            case .copy:
                barButton(
                    copied ? "checkmark" : Self.copySymbol,
                    copied ? String(localized: "Copied") : String(localized: "Copy"), action: copyFromBar)
            case .readAloud:
                barButton(isReading ? "stop.circle" : "speaker.wave.2", readLabel, action: readAloud)
            case .more:
                Menu {
                    ForEach(MessageBarItems.menu(item, actions, isMine: isMine, canRead: canRead), id: \.self) {
                        menuItem($0, actions)
                    }
                    rewindButtons(actions)
                } label: {
                    Image(systemName: "ellipsis").zoomedFrame(width: 28, height: defaultBarHeight)
                }
                .menuStyle(.button)
                .buttonStyle(.bare)
                .clickable()
                .menuIndicator(.hidden)
                .tip("More")
                .testFrame("messageBar.more")
            }
        }

        /// Edit, Try Again and Undo come after, together with why they're greyed out (`rewindButtons`).
        @ViewBuilder private func menuItem(_ menuItem: MessageBarItems.MenuItem, _ actions: MessageActions)
            -> some View
        {
            switch menuItem {
            case .copy: Button("Copy", systemImage: "doc.on.doc", action: copy)
            case .copyLink: copyLinkButton(actions)
            case .readAloud: readButton
            case .markUnread: markUnreadButton(actions)
            case .pin, .unpin: pinButton(actions)
            case .edit, .tryAgain, .undo: EmptyView()
            }
        }

        private func sentTime(_ date: Date) -> some View {
            Text(DateLabels.time(of: date))
                .scaledFont(size: 11.5)
                .foregroundStyle(Theme.secondaryInk)
                .monospacedDigit()
                .fixedSize()
                .padding(.horizontal, 4)
                .tip(date.formatted(date: .complete, time: .shortened))
        }

        private func barButton(_ systemImage: String, _ label: String, action: @escaping () -> Void) -> some View {
            Button(action: action) {
                Image(systemName: systemImage)
                    // At 13 pt the two pages stand 17 pt tall and read heavier than the rest; at
                    // 9.5 they're the Reply arrow's 12.
                    .scaledFont(size: systemImage == Self.copySymbol ? 9.5 : 13, weight: .medium)
                    .zoomedFrame(width: 28, height: defaultBarHeight)
            }
            .buttonStyle(.bare)
            .tip(label)
            .accessibilityLabel(Text(label))
            .testFrame("messageBar.\(systemImage)")
        }

        private static var copySymbol: String { "doc.on.doc" }

        private func copyFromBar() {
            copy()
            copied = true
            AccessibilityNotification.Announcement(String(localized: "Copied")).post()
            Task {
                try? await Task.sleep(for: .seconds(1.5))
                copied = false
            }
        }

    #endif

    /// Every reaction: in a popover from the bar on the Mac, a sheet on iPhone.
    private func picker(_ actions: MessageActions) -> some View {
        #if os(macOS)
            let showsAll = false
        #else
            let showsAll = true
        #endif
        return ReactionPicker(showsAll: showsAll) { emoji in
            picking = false
            actions.react(emoji, item)
        }
    }

    // MARK: The right-click menu (Mac) and the touch-and-hold sheet (iPhone)

    #if os(macOS)
        @ViewBuilder private func menu(_ actions: MessageActions) -> some View {
            if canReact(actions) {
                // A row of emoji across the top, as in Grok Bot. A Mac menu's palette leaves out
                // buttons without an image, so each emoji is drawn into one.
                ControlGroup {
                    ForEach(quickReactions, id: \.self) { emoji in
                        Button {
                            actions.react(emoji, item)
                        } label: {
                            Label {
                                Text("React \(emoji)")
                            } icon: {
                                emojiImage(emoji)
                            }
                        }
                    }
                    Button("More Reactions", systemImage: "face.smiling") { picking = true }
                }
                .controlGroupStyle(.palette)
                Divider()
            }
            Button("Reply", systemImage: "arrowshape.turn.up.left") { actions.reply(item) }
            Button("Copy", systemImage: "doc.on.doc", action: copy)
            copyLinkButton(actions)
            readButton
            markUnreadButton(actions)
            pinButton(actions)
            rewindButtons(actions)
        }

        /// An emoji as an image, for a menu palette.
        private func emojiImage(_ emoji: String) -> Image {
            let font = NSFont.systemFont(ofSize: 17)
            let string = NSAttributedString(string: emoji, attributes: [.font: font])
            let size = string.size()
            let image = NSImage(size: size, flipped: false) { rect in
                string.draw(in: rect)
                return true
            }
            return Image(nsImage: image)
        }
    #endif

    #if os(iOS)
        /// The touch-and-hold menu: reactions, then Reply and Mark as Unread, as Grok groups them;
        /// Copy, Select Text and Read Aloud; then Edit, Try Again and Undo.
        private func menuSheet(_ actions: MessageActions) -> some View {
            var words: [MessageMenuItem] = [
                MessageMenuItem(title: Text("Copy"), systemImage: "doc.on.doc", action: copy)
            ]
            if let copyLink = actions.copyLink, item.isLinkable {
                words.append(MessageMenuItem(title: Text("Copy Link"), systemImage: "link") { copyLink(item) })
            }
            // The Mac selects within the message itself; iPhone shows its words in a sheet.
            if let selectText, !text.isEmpty {
                words.append(
                    MessageMenuItem(title: Text("Select Text"), systemImage: "selection.pin.in.out") {
                        selectText(SelectableText.plain(text)) { actions.quote(item, $0, $1) }
                    })
            }
            if canRead {
                words.append(
                    MessageMenuItem(
                        title: Text(readLabel), systemImage: isReading ? "stop.circle" : "speaker.wave.2",
                        action: readAloud))
            }
            let reason = actions.rewindUnavailable(item)
            var rewind: [MessageMenuItem] = []
            if actions.canEdit(item) {
                rewind.append(
                    MessageMenuItem(title: Text("Edit"), systemImage: "pencil", isDisabled: reason != nil) {
                        actions.edit(item)
                    })
            }
            if actions.canRetry(item) {
                rewind.append(
                    MessageMenuItem(title: Text("Try Again"), systemImage: "arrow.clockwise", isDisabled: reason != nil)
                    {
                        actions.retry(item)
                    })
            }
            if actions.canRewind(item) {
                rewind.append(
                    MessageMenuItem(
                        title: Text("Undo"), systemImage: "arrow.uturn.backward", isDestructive: true,
                        isDisabled: reason != nil
                    ) { actions.undo(item) })
            }
            let reply = MessageMenuItem(title: Text("Reply"), systemImage: "arrowshape.turn.up.left") {
                actions.reply(item)
            }
            var answer = [reply]
            if actions.markUnread != nil {
                answer.append(
                    MessageMenuItem(title: Text("Mark as Unread"), systemImage: "envelope.badge") {
                        markUnread(actions)
                    })
            }
            if let pins = actions.pins, pins.canPin(item) {
                let pinned = pins.isPinned(item)
                answer.append(
                    MessageMenuItem(
                        title: pinned ? Text("Unpin") : Text("Pin"), systemImage: pinned ? "pin.slash" : "pin"
                    ) { pins.toggle(item) })
            }
            var table: [MessageMenuItem] = []
            if let held = heldTable {
                table.append(
                    MessageMenuItem(title: Text("Copy Table"), systemImage: TableHold.copyTableSymbol) {
                        held.copy()
                    })
                if let expand = held.expand {
                    table.append(
                        MessageMenuItem(title: Text("Expand"), systemImage: TableHold.expandSymbol, action: expand))
                }
            }
            let groups: [[MessageMenuItem]] =
                TableHold.menuGroups(onTable: !table.isEmpty).map { name in
                    switch name {
                    case "table": table
                    case "answer": answer
                    case "words": words
                    default: rewind
                    }
                }
            return MessageMenuSheet(
                react: canReact(actions) ? { actions.react($0, item) } : nil,
                groups: groups,
                note: rewind.isEmpty ? nil : reason,
                date: item.date
            ) { action in
                afterMenu = action
                menuShown = false
            }
        }

        private func runAfterMenu() {
            let action = afterMenu
            afterMenu = nil
            action?()
        }
    #endif

    @ViewBuilder private func copyLinkButton(_ actions: MessageActions) -> some View {
        if let copyLink = actions.copyLink, item.isLinkable {
            Button("Copy Link", systemImage: "link") { copyLink(item) }
        }
    }

    @ViewBuilder private func markUnreadButton(_ actions: MessageActions) -> some View {
        if actions.markUnread != nil {
            Button("Mark as Unread", systemImage: "envelope.badge") { markUnread(actions) }
        }
    }

    @ViewBuilder private func pinButton(_ actions: MessageActions) -> some View {
        if let pins = actions.pins, pins.canPin(item) {
            if pins.isPinned(item) {
                Button("Unpin", systemImage: "pin.slash") { pins.toggle(item) }
            } else {
                Button("Pin", systemImage: "pin") { pins.toggle(item) }
            }
        }
    }

    private func markUnread(_ actions: MessageActions) {
        actions.markUnread?(item)
        AccessibilityNotification.Announcement(String(localized: "Marked as unread")).post()
    }

    /// Edit for your messages, Try Again for the Bot's last reply, Undo for your last message.
    /// Between replies and online; otherwise greyed out, with the reason under them.
    @ViewBuilder private func rewindButtons(_ actions: MessageActions) -> some View {
        let canEdit = actions.canEdit(item)
        let canRetry = actions.canRetry(item)
        let canUndo = actions.canRewind(item)
        if canEdit || canRetry || canUndo {
            let reason = actions.rewindUnavailable(item)
            Group {
                if canEdit { Button("Edit", systemImage: "pencil") { actions.edit(item) } }
                if canRetry { Button("Try Again", systemImage: "arrow.clockwise") { actions.retry(item) } }
                if canUndo {
                    Button("Undo", systemImage: "arrow.uturn.backward", role: .destructive) { actions.undo(item) }
                }
            }
            .disabled(reason != nil)
            if let reason { Text(reason) }
        }
    }

    private func copy() {
        #if canImport(AppKit)
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
        #else
            UIPasteboard.general.string = text
        #endif
    }
}

/// Five quick reactions and more behind +, or all of them at once.
private struct ReactionPicker: View {
    var showsAll = false
    let pick: (String) -> Void
    @State private var showsMore = false

    #if os(iOS)
        private static let size: CGFloat = 44
    #else
        private static let size: CGFloat = 36
    #endif

    var body: some View {
        if showsAll {
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(Self.size), spacing: 4), count: 6), spacing: 4) {
                ForEach(quickReactions + moreReactions, id: \.self, content: emojiButton)
            }
            .padding(12)
        } else {
            compact
        }
    }

    private var compact: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 2) {
                ForEach(quickReactions, id: \.self, content: emojiButton)
                Button {
                    showsMore.toggle()
                } label: {
                    Image(systemName: showsMore ? "chevron.up" : "plus")
                        .zoomedFont(size: 13, weight: .semibold)
                        .zoomedFrame(width: Self.size, height: Self.size)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(.secondary)
                .tip(showsMore ? "Fewer" : "More reactions")
                .accessibilityLabel(Text(showsMore ? "Fewer reactions" : "More reactions"))
            }
            if showsMore {
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(Self.size), spacing: 2), count: 6), spacing: 2) {
                    ForEach(moreReactions, id: \.self, content: emojiButton)
                }
            }
        }
        .padding(6)
    }

    private func emojiButton(_ emoji: String) -> some View {
        Button {
            pick(emoji)
        } label: {
            Text(emoji).scaledFont(size: 22).zoomedFrame(width: Self.size, height: Self.size)
                .contentShape(Rectangle())
        }
        .buttonStyle(.clickable(.borderless))
        .accessibilityLabel(Text("React \(emoji)"))
    }
}

extension VerticalAlignment {
    private enum MessageMiddle: AlignmentID {
        static func defaultValue(in context: ViewDimensions) -> CGFloat { context[VerticalAlignment.center] }
    }

    /// The middle of a message itself, leaving out the reactions and Stop Reading under it: where
    /// the Mac's hover bar lines up.
    static let messageMiddle = VerticalAlignment(MessageMiddle.self)
}
