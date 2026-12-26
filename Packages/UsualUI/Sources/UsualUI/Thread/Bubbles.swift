import Foundation
import HermesKit
import SwiftUI

/// Sizes to its content, up to `maximum`. `frame(maxWidth:)` would fill the width it's offered
/// instead, and a bubble's background would run past short text.
struct UpToWidth: Layout {
    var maximum = Theme.bubbleWidth

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(narrowed(proposal)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: narrowed(proposal))
    }

    private func narrowed(_ proposal: ProposedViewSize) -> ProposedViewSize {
        ProposedViewSize(width: min(proposal.width ?? maximum, maximum), height: proposal.height)
    }
}

/// Whether a reply is drawn in a bubble. The Mac chat is plain text; the ⌥Space panel and iPhone
/// keep bubbles. iPhone's rule is laid out on the Mac in tests (`tablesMatchBubbles` off).
enum ReplyLook {
    static func drawsBubble(onGlass: Bool, matchesBubbles: Bool) -> Bool {
        #if os(macOS)
            onGlass || !matchesBubbles
        #else
            true
        #endif
    }

    /// A reply that is only one pile of pictures has no bubble, wherever a bubble would be drawn.
    /// A reply with words, or a single picture alone, keeps today's bubble.
    static func drawsBubble(for blocks: [MarkdownBlock], onGlass: Bool, matchesBubbles: Bool) -> Bool {
        drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles) && !PictureRun.isBarePile(blocks)
    }
}

/// An agent's message: as wide as its text. Messages in a row share a corner where they meet.
/// On the Mac chat the words sit on the pane, the column's width.
struct AgentBubble<Content: View>: View {
    var joinsAbove = false
    var joinsBelow = false
    /// The message's item when search just jumped to it, to outline the bubble.
    var found: Int? = nil
    /// The jump lands here: a reply split around a table outlines each part holding the phrase
    /// and scrolls to one (`SplitReply`).
    var jumpsHere = true
    @ViewBuilder let content: Content
    @Zoomed private var maximum = Theme.bubbleWidth
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.tablesMatchBubbles) private var matchesBubbles

    var body: some View {
        if ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles) {
            UpToWidth(maximum: maximum) {
                content
                    .padding(.horizontal, Theme.bubblePadding)
                    .padding(.vertical, 9)
                    // In a reply split around a table, as wide as its widest part.
                    .fillsReplyWidth()
                    .background(
                        // On the ⌥Space panel's glass the bubble's grey is the glass's own, so a reply
                        // read as bare text: a fill there, as the panel's field has.
                        onGlass ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Theme.bubble),
                        in: UnevenRoundedRectangle(
                            topLeadingRadius: joinsAbove ? 6 : 18, bottomLeadingRadius: joinsBelow ? 6 : 18,
                            bottomTrailingRadius: 18, topTrailingRadius: 18)
                    )
                    .background {
                        if let found { FoundHighlight(item: found, cornerRadius: 24, jumpsHere: jumpsHere) }
                    }
            }
            .padding(.trailing, Theme.agentSideRoom)
        } else {
            content
                .frame(maxWidth: .infinity, alignment: .leading)
                .fillsReplyWidth()
                .background {
                    if let found { FoundHighlight(item: found, cornerRadius: 8, jumpsHere: jumpsHere) }
                }
        }
    }
}

extension View {
    /// A card in a conversation: on the agent's side, as wide as a message can be. The system's
    /// fill for large areas holding other controls, so it sits on the pane in both appearances
    /// and its buttons keep their own look; no shadow, as it doesn't float.
    func cardSurface() -> some View {
        modifier(CardSurface())
    }

    /// A card's button: the system's bordered one, prominent for what the card expects you to
    /// choose. Large on the Mac, where regular is a toolbar's size; on iPhone, large only when
    /// stacked full width (`fill`), as an action sheet's are.
    @ViewBuilder func cardButton(prominent: Bool = false, fill: Bool = false) -> some View {
        let sized = controlSize(cardButtonSize(fill: fill))
        if prominent {
            sized.buttonStyle(.inkProminent)
        } else {
            sized.buttonStyle(.clickable(.bordered))
        }
    }

    /// A faint fill under the pointer, on the Mac.
    func hoverHighlight(in shape: some Shape) -> some View {
        modifier(HoverHighlight(shape: shape))
    }
}

/// A card in a conversation. The Mac chat outlines it at the column's width; iPhone and the
/// ⌥Space panel keep the filled card.
private struct CardSurface: ViewModifier {
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.tablesMatchBubbles) private var matchesBubbles

    func body(content: Content) -> some View {
        let outlined = !ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles)
        content
            .padding(16)
            // Leading, or a card with short lines floats towards its middle.
            .modifier(CardWidth(outlined: outlined))
            .background {
                if outlined {
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .strokeBorder(Theme.border, lineWidth: 1)
                } else {
                    RoundedRectangle(cornerRadius: 20, style: .continuous).fill(.fill.quaternary)
                }
            }
            .padding(.trailing, Theme.agentSideRoom)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
    }
}

private struct CardWidth: ViewModifier {
    let outlined: Bool

    func body(content: Content) -> some View {
        if outlined {
            content.frame(maxWidth: .infinity, alignment: .leading)
        } else {
            content.zoomedFrame(maxWidth: Theme.bubbleWidth, alignment: .leading)
        }
    }
}

private func cardButtonSize(fill: Bool) -> ControlSize {
    #if os(iOS)
        fill ? .large : .regular
    #else
        .large
    #endif
}

private struct HoverHighlight<Highlight: Shape>: ViewModifier {
    let shape: Highlight
    @State private var isHovering = false

    func body(content: Content) -> some View {
        content
            .background {
                // A window behind others still tracks the pointer passing over it.
                if isHovering { WhileActive { shape.fill(Theme.selection.opacity(0.5)) } }
            }
            .animation(.easeOut(duration: 0.1), value: isHovering)
            .onHover { isHovering = $0 }
    }
}

/// Shows `content` only while the window is active, or `always`. Only this view reads whether the
/// window is active: read by every row, a ⌘-Tab away or back ran every message's body in every
/// kept chat, and the sidebar's rows, before the window's next frame.
struct WhileActive<Content: View>: View {
    var always = false
    var animation: Animation?
    @ViewBuilder let content: Content
    @Environment(\.appearsActive) private var appearsActive

    var body: some View {
        let shown = always || appearsActive
        ZStack {
            if shown { content.transition(.opacity) }
        }
        .animation(animation, value: shown)
    }
}

extension AnyTransition {
    /// Your message rising out of the message box (Mac; on iPhone it's there at once).
    static var rise: AnyTransition {
        asymmetric(
            insertion: .opacity.combined(with: .offset(y: 12))
                .combined(with: .scale(scale: 0.94, anchor: .bottomTrailing)),
            removal: .identity)
    }

    /// A reply or card settling in under the last message.
    static var settle: AnyTransition {
        asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity)
    }
}

/// What the agent is doing, under the last message: its avatar with the working dot, and the words.
struct WorkingRow: View {
    /// The words, and what VoiceOver reads when that differs: it leaves Hermes's faces out.
    /// `since`: when the reply began, for how long it has gone (`ReplyElapsed`); `nil` when unknown.
    struct Words: Equatable {
        let text: String
        var spoken: String?
        var since: Date?
    }

    let words: Words
    /// Tests look for a drawn row. The Mac chat's transcript keeps the row for VoiceOver only.
    var drawn = true
    @Environment(\.chatContact) private var contact

    init(text: String) { words = Words(text: text) }
    init(_ words: Words, drawn: Bool = true) {
        self.words = words
        self.drawn = drawn
    }

    var body: some View {
        HStack(spacing: 8) {
            if let contact {
                AgentAvatar(contact: contact.with(activity: .working), size: 24)
            }
            WorkingWords(text: words.text)
                .accessibilityLabel(words.spoken ?? words.text)
            if let since = words.since { ReplyElapsed(since: since) }
        }
        .padding(.leading, 8)
        .zoomedFrame(minHeight: 28)
        .modifier(WorkingRowFrame(drawn: drawn))
    }

    /// Shown while the reply's words come in: the reply itself shows whole when it's done.
    nonisolated static var typing: String { String(localized: "Typing…") }

    nonisolated static func text(for state: ThreadState) -> String { words(for: state).text }

    /// What the turn is doing, for a chat that shows no reply being written: a wait or the
    /// agent's reasoning first, then the kind of tool running, then the face and verb Hermes
    /// picked for this model call.
    nonisolated static func words(for state: ThreadState) -> Words {
        var words = activity(in: state)
        words.since = state.replyBegan
        return words
    }

    private nonisolated static func activity(in state: ThreadState) -> Words {
        if !state.draft.isEmpty { return Words(text: typing) }
        if let said = state.live.status ?? state.live.thought { return Words(text: said) }
        if case .activity(let steps) = state.items.last?.content,
            let step = steps.last(where: { $0.state == .running })
        {
            // ellipsis: a step still running ("Reading a file…").
            return Words(text: String(localized: "\(ActivitySummary.doing(step.name))…"))
        }
        if let mood = state.live.mood {
            // ellipsis: still going on, Hermes's verb ("pondering…").
            let verb = String(localized: "\(mood.verb)…")
            return Words(text: [mood.face, verb].compactMap(\.self).joined(separator: " "), spoken: verb)
        }
        return Words(text: String(localized: "Thinking…"))
    }
}

private struct WorkingRowFrame: ViewModifier {
    let drawn: Bool

    func body(content: Content) -> some View {
        if drawn { content.testFrame("working") } else { content }
    }
}

/// What a Bot is doing, in grey. Still: the dot beside it says the Bot is at work
/// (`WorkingPulse`).
struct WorkingWords: View {
    let text: String

    var body: some View {
        Text(text).scaledFont(size: 13).lineLimit(1, accessibility: 3).foregroundStyle(Theme.secondaryInk)
    }
}

#if os(macOS)
    /// Mac chat: while a reply runs, what the Bot is doing, with Stop at the end. The words wrap
    /// rather than cut; VoiceOver still hears them from the transcript's working row.
    struct ReplyLine: View {
        let words: WorkingRow.Words
        /// Today's Stop hint: the box named who it stops.
        let hint: String
        let stop: () -> Void

        var body: some View {
            HStack(alignment: .center, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(words.text)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                    if let since = words.since { ReplyElapsed(since: since) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityHidden(true)
                Button(action: stop) {
                    Text("Stop")
                        .scaledFont(size: 13, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .zoomedFrame(width: 62, height: 24)
                        .overlay {
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .strokeBorder(Theme.secondaryInk, lineWidth: 1)
                        }
                }
                .buttonStyle(.clickable)
                .accessibilityLabel(Text("Stop"))
                .tip("Stop", shortcut: .stop, hint: false)
                .accessibilityHint(Text(verbatim: TipShortcut.said(hint, .stop.spoken())))
                .testFrame("stop")
            }
            .zoomedFrame(minHeight: 32)
            .testFrame("replyLine")
        }
    }
#endif

extension EnvironmentValues {
    /// The conversation sits on glass (the ⌥Space panel) rather than on the chat's pane.
    @Entry var bubblesOnGlass = false
}
