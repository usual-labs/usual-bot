import HermesKit
import SwiftUI

/// The iPhone's dictation bar, after Grok's: the keys go down, the words show grey above a row of
/// ✕, your voice, Stop and Send, and the box says when it's starting or sending. Its rules, kept
/// free of any platform so the Mac's tests cover them. `MessageBox.dictationBar` turns it on.
enum DictationBar {
    /// What the row between ✕ and Stop shows.
    enum Fill: Equatable {
        case bars
        /// After Stop, the gateway turning the recording into words: "Transcribing…" in the bars'
        /// place, as there's nothing to hear.
        case transcribing
        /// Send was pressed: "Sending…", until the words are in and it goes.
        case sending
    }

    /// `wordsIn`: the words have landed and the take waits for the keys (`Dictation.awaitsKeys`).
    static func fill(_ state: Dictation.State, sending: Bool, wordsIn: Bool = false) -> Fill {
        if sending { return .sending }
        switch state {
        case .transcribing: return wordsIn ? .bars : .transcribing
        default: return .bars
        }
    }

    /// What the box shows above the row.
    enum Words: Equatable {
        /// Nothing yet, or transcribing with no words yet: the field's empty line, kept from the tap.
        case none
        /// Before the microphone's first sound: "Preparing…", where the hint goes.
        case preparing
        /// A gateway that can't stream: "Listening. Your words appear when you stop."
        case hint
        /// iPhone, a tap take's first three: "Stop to edit. ✕ to discard."
        case stopHint
        case words
        /// Hold to talk: what letting go does.
        case hold(Hold)
    }

    /// How many tap takes have shown the Stop hint. A seen counter, not a setting, never synced.
    static let stopHintTakesKey = "dictationStopHintTakes"
    static let stopHintLimit = 3

    /// Whether a take with this many already seen still offers the hint. Count in, shown or not out.
    static func offersStopHint(seen: Int) -> Bool { seen < stopHintLimit }

    /// What letting go of a hold does, for the caption.
    enum Hold: Equatable {
        case send
        case cancel
    }

    static func words(_ text: String, state: Dictation.State, live: Bool?) -> Words {
        words(text, state: state, live: live, talking: false, slidAway: false)
    }

    /// A hold says what letting go does, from the first frame, and never goes empty. A tap
    /// keeps Preparing, the listening hint, and the empty line between them. The Stop hint
    /// is iPhone's first tap takes only: a gateway that can't stream keeps its own line.
    static func words(
        _ text: String, state: Dictation.State, live: Bool?, talking: Bool, slidAway: Bool,
        takesSeen: Int = stopHintLimit, bar: Bool = false
    ) -> Words {
        if !text.isEmpty { return .words }
        if talking { return .hold(slidAway ? .cancel : .send) }
        switch state {
        case .starting: return .preparing
        default:
            if live == false && state == .listening { return .hint }
            if bar, state == .listening, offersStopHint(seen: takesSeen) { return .stopHint }
            return .none
        }
    }

    /// The hold caption, or `nil` outside a hold.
    static func holdCaption(talking: Bool, slidAway: Bool) -> String? {
        guard talking else { return nil }
        return slidAway
            ? String(localized: "Let go to cancel")
            : String(localized: "Let go to send. Slide away to cancel.")
    }

    /// ✕ at the left of a take. Hidden while a finger holds the mic: it can't be pressed then.
    static func offersCancel(talking: Bool) -> Bool { !talking }

    /// Send at the right of a take. Hidden while a finger holds the mic, so two arrows aren't
    /// side by side.
    static func offersSend(talking: Bool) -> Bool { !talking }

    /// The held button's glyph, or `nil` outside a hold.
    static func holdGlyph(talking: Bool, slidAway: Bool) -> String? {
        guard talking else { return nil }
        return slidAway ? "xmark" : "arrow.up"
    }

    /// After a hold the keys are as they were before it.
    static func keyboardUpAfterHold(wasUp: Bool) -> Bool { wasUp }

    /// A hold's send leaves the keys as they were: putting them away would jump the box.
    static func putsKeyboardAwayAfterHold(wasUp: Bool) -> Bool {
        _ = wasUp
        return false
    }

    /// The box shows the newest three lines; more scroll up out of sight under a fade.
    static let lines = 3
    /// Between the bars and the buttons either side of them, and between Stop and the button
    /// after it (the mockup's 12 pt; `main`'s buttons keep 6 pt between them otherwise).
    static let fillSpacing: CGFloat = 12
    /// How far left of the mic's place Stop is drawn, 12 pt from Send where the mic is 6 pt.
    static let stopShift: CGFloat = fillSpacing - 6
    /// The bars' height in a 34 pt row.
    static func barsHeight(button: CGFloat) -> CGFloat { button * 26 / 34 }

    /// How a take starts.
    enum Start: Equatable {
        /// At once; the keys stay as they are.
        case now
        /// Tapped with the keys up: they go down, and the take starts in their animation, so the
        /// box changes with them, once.
        case withKeysDown
        /// The field has a hardware keyboard's focus: it's taken for the take, so nothing typed
        /// goes to the hidden field, and given back when the take ends.
        case nowUnfocused
    }

    /// Push-to-talk (`tapped` false) leaves the keys, as the keys moving would move the mic from
    /// under the finger. `hardwareKeys`: the field's focus types on a hardware keyboard; without
    /// it, focus with no keys up yet has keys on their way, which go down again.
    static func start(tapped: Bool, keyboardUp: Bool, focused: Bool, hardwareKeys: Bool) -> Start {
        if tapped, keyboardUp || focused && !hardwareKeys { return .withKeysDown }
        if focused, !keyboardUp, hardwareKeys { return .nowUnfocused }
        return .now
    }

    /// What a take started in a conversation still has to do there: start as the keys go down, or
    /// give a hardware keyboard its focus back as it ends. Only in that conversation: the next
    /// chat's box starts no take and takes no focus for the last one's.
    struct Pending: Equatable {
        var keysDownIn: Contact.ID?
        var refocusesIn: Contact.ID?

        /// A take here waits for the keys; not used up, as it starts a turn later (`startsOnKeysDown`).
        func waitsForKeys(in conversation: Contact.ID) -> Bool { keysDownIn == conversation }

        /// The keys are down: whether the take waiting for them starts, here. Once.
        mutating func startsOnKeysDown(in conversation: Contact.ID) -> Bool {
            defer { keysDownIn = nil }
            return keysDownIn == conversation
        }

        /// The take has ended: whether the field takes its focus back, here. Once.
        mutating func refocuses(in conversation: Contact.ID) -> Bool {
            defer { refocusesIn = nil }
            return refocusesIn == conversation
        }
    }

    /// What decides the row: as it changes, its controls change at once (`Slot`). A take's own
    /// state only: outside one, typing the first letter and a reply starting change the row as
    /// they always have.
    struct Row: Equatable {
        var active: Bool
        var sending: Bool?
        var transcribing: Bool
        var says: Bool
        var running: Bool

        init(active: Bool, sending: Bool?, transcribing: Bool, says: Bool, running: Bool) {
            self.active = active
            self.sending = sending
            self.transcribing = transcribing
            self.says = active && says
            self.running = active && running
        }
    }

    /// A control in the row, the bar's or the Mac's: it changes at once whenever the row does, in
    /// whatever animation the box, the keys and the words are in: never two rows' controls at once,
    /// and none part-faded. It comes and goes at once too (`TakeSwap`).
    struct Slot: ViewModifier {
        let row: Row

        func body(content: Content) -> some View {
            content
                .modifier(TakeSwap(inTake: row.active))
                .transaction(value: row) { $0.animation = nil }
                // Outside the transaction: the slot still moves with the box, so the row stays
                // on the box's bottom edge as its height animates, not on its top.
                .geometryGroup()
        }
    }
}

/// In a take, a control comes and goes at once, glass unmorphed; outside, SwiftUI's fade and morph.
struct TakeSwap: ViewModifier {
    let inTake: Bool

    func body(content: Content) -> some View {
        content
            .transition(inTake ? .identity : .opacity)
            .glassEffectTransition(inTake ? .identity : .matchedGeometry)
    }
}

/// The bar's middle: your voice, "Transcribing…" or "Sending…".
struct DictationFill: View {
    let dictation: Dictation
    @Environment(\.composerButtonSize) private var size

    var body: some View {
        let fill = DictationBar.fill(
            dictation.state, sending: dictation.sending != nil, wordsIn: dictation.awaitsKeys)
        ZStack {
            switch fill {
            case .transcribing:
                // ellipsis: under way, nothing to press
                label(String(localized: "Transcribing…"))
            case .sending:
                // ellipsis: under way, nothing to press
                label(String(localized: "Sending…"))
            case .bars:
                DictationWaveform(
                    levels: dictation.levels, height: DictationBar.barsHeight(button: size), centred: true)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func label(_ text: String) -> some View {
        Text(text)
            .scaledFont(size: 15)
            .foregroundStyle(Theme.secondaryInk)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .accessibilitySortPriority(1)
    }
}

extension DictationBar {
    /// The field while you dictate: its own words, the newest three lines, those before fading out
    /// at the top. VoiceOver reads them as words, not as a field to edit: the box takes no taps.
    /// Without `bar` (the Mac), none of it. With it but no take, it measures nothing and clips nothing.
    struct FieldWords: ViewModifier {
        let text: String
        let fontSize: CGFloat
        let on: Bool
        let bar: Bool
        /// Two-run drawing while a take's words arrive: the field is untouchable, so this `Text`
        /// sits in its place. Empty once Stop, Send, ✕ or a hold ends the colouring.
        var runs: [DictatedInk.Run] = []
        var reduceMotion = false
        var fadesIn: Animation? = nil
        /// The field with every line, which the bar shows from its end.
        @State private var height: CGFloat = 0
        @State private var wordsHeight: CGFloat = 0
        @State private var linesHeight: CGFloat = 0
        @State private var wordsShown = false

        @ViewBuilder func body(content: Content) -> some View {
            if bar { words(content) } else { content }
        }

        @ViewBuilder private func words(_ content: Content) -> some View {
            // The field's three lines: three of `Text`'s, and what the field adds to its own.
            let most = linesHeight + max(0, height - wordsHeight)
            let overflows = on && height > most + 1
            let drawing = on && !runs.isEmpty
            content
                .opacity(drawing ? 0 : 1)
                .fixedSize(horizontal: false, vertical: on)
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.height
                } action: {
                    height = $0
                }
                .testFrame("words")
                // Every line, and three, measured out of sight. Unfocused, the field would show its
                // first three lines; the bar shows the newest, the field's bottom.
                .background(alignment: .top) {
                    ZStack(alignment: .top) {
                        measured(on && !text.isEmpty ? text : " ") { wordsHeight = $0 }
                        measured(Array(repeating: " ", count: lines).joined(separator: "\n")) { linesHeight = $0 }
                    }
                    .hidden()
                }
                .frame(height: on && height > most ? most : nil, alignment: .bottom)
                .mask {
                    VStack(spacing: 0) {
                        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
                            .frame(height: overflows ? 18 : 0)
                        Color.black
                    }
                    .padding(on ? 0 : -400)  // no take: past the field's edges
                }
                .accessibilityHidden(on)
                .overlay(alignment: .bottom) {
                    if drawing {
                        drawnWords
                            .opacity(fadesIn == nil || wordsShown || reduceMotion ? 1 : 0)
                            .onAppear {
                                if reduceMotion || fadesIn == nil {
                                    wordsShown = true
                                } else {
                                    withAnimation(fadesIn) { wordsShown = true }
                                }
                            }
                    }
                }
                .overlay {
                    if on, !text.isEmpty { Color.clear.accessibilityElement().accessibilityLabel(Text(text)) }
                }
                .onChange(of: text.isEmpty) { _, empty in
                    if empty { wordsShown = false }
                }
        }

        /// Ink, then the newest chunk in `secondaryInk`. Same size, wrapping and width as the field.
        private var drawnWords: some View {
            Text(Self.attributed(DictatedInk.drawn(runs)))
                .scaledFont(size: fontSize)
                .lineLimit(nil)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .animation(reduceMotion ? nil : .linear(duration: DictatedInk.settle), value: runs.map(\.settled))
        }

        private static func attributed(_ runs: [DictatedInk.Run]) -> AttributedString {
            runs.reduce(into: AttributedString()) { text, run in
                var piece = AttributedString(run.text)
                piece.foregroundColor = run.settled ? Theme.ink : Theme.secondaryInk
                text += piece
            }
        }

        private func measured(_ text: String, _ height: @escaping (CGFloat) -> Void) -> some View {
            Text(text)
                .scaledFont(size: fontSize)
                .lineLimit(nil)
                .fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.height
                } action: {
                    height($0)
                }
        }
    }
}

/// Over the field while a gateway that can't stream listens: the words come after Stop. Or, before
/// the microphone's first sound, "Preparing…". A hold says what letting go does instead. A tap
/// take's first few times, the empty line says Stop edits and ✕ discards.
struct DictationHint: View {
    var preparing = false
    /// Hold to talk: the caption for this hold, wrapping rather than truncating.
    var hold: String? = nil
    /// iPhone tap take: Stop edits, ✕ discards.
    var stopToEdit = false
    /// The Mac's one row: cut short rather than wrap, as the field beside it doesn't grow for it.
    var oneLine = false
    let leading: CGFloat
    let vertical: CGFloat
    /// The bar's: it fades in in this as the box takes the take's shape at once. Its own
    /// animation, not the take's start, which comes with none (`MessageBox.listen(in:)`).
    var fadesIn: Animation?
    /// The Stop hint leaves over 0.2 s, or as a cut under Reduce Motion.
    var fadesOut: Animation? = nil
    /// The Stop hint's three seconds ran out, or the first words came.
    var leaving = false
    @State private var shown = false

    var body: some View {
        // ellipsis: under way, nothing to press
        caption
            .scaledFont(size: 15)
            .lineSpacing(3)
            .foregroundStyle(Theme.secondaryInk)
            .lineLimit(oneLine && hold == nil ? 1 : nil)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, leading)
            .padding(.vertical, vertical)
            .allowsHitTesting(false)
            .opacity(leaving ? 0 : (fadesIn == nil || shown ? 1 : 0))
            .onAppear { withAnimation(fadesIn) { shown = true } }
            .animation(leaving ? fadesOut : nil, value: leaving)
            .testFrame("hint")
    }

    /// "Preparing…" keeps the listening hint's height, so the words can change with none.
    @ViewBuilder private var caption: some View {
        if let hold {
            Text(hold)
        } else if preparing, !oneLine {
            ZStack(alignment: .topLeading) {
                Text("Listening. Your words appear when you stop.")
                    .hidden()
                    .accessibilityHidden(true)
                Text("Preparing…")
            }
        } else if preparing {
            Text("Preparing…")
        } else if stopToEdit {
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text("Stop to edit. ")
                Image(systemName: "xmark").font(.system(size: 12))
                Text(" to discard.")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Stop to edit. Cancel to discard."))
        } else {
            Text("Listening. Your words appear when you stop.")
        }
    }
}

/// The Mac's take, beside Stop: "Preparing…" until the microphone starts, then how long you've
/// spoken and how loud, and "Sending…" once Send is pressed. Short of room, the bars go first,
/// then the time (`ComposerLayout.minTextWidth`).
struct DictationStatus: View {
    let dictation: Dictation
    @Environment(\.composerButtonSize) private var size

    /// The field's least width beside it, in a 28 pt row.
    static let fieldRoom: CGFloat = 120
    /// Between what it shows and Stop, where the buttons keep 6 pt; none once it shows nothing.
    static let stopGap: CGFloat = 8

    var body: some View {
        // Each state gives way to nothing, so the field keeps its room and nothing overlaps.
        // Not `ViewThatFits`: the row offers this a fraction under the bars' width, and it
        // drops them, leaving the slot sized for the wider variant and Send short of the corner.
        StatusFit {
            if dictation.sending != nil {
                // ellipsis: under way, nothing to press
                label(String(localized: "Sending…"))
            } else if let since = dictation.listenedSince {
                // 4 pt apart: the bars start 2 pt into their frame, so 8 pt to the eye.
                HStack(spacing: 4) {
                    time(since)
                    DictationWaveform(
                        levels: dictation.levels, transcribing: dictation.state == .transcribing,
                        // 60×18 in the Mac's 30 pt row, as the one-row 28 pt box drew them.
                        height: size * 18 / 30
                    )
                    .frame(width: size * 60 / 30)
                    .testFrame("bars")
                }
                .frame(height: size)
                .padding(.trailing, Self.stopGap)
                time(since).frame(height: size).padding(.trailing, Self.stopGap)
            } else {
                // ellipsis: under way, nothing to press
                label(String(localized: "Preparing…"))
            }
            Color.clear.frame(width: 0)
        }
        .frame(height: size)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            dictation.sending != nil
                ? Text("Sending") : dictation.listenedSince == nil ? Text("Preparing") : Text("Recording")
        )
        // Read where VoiceOver is, not announced each second.
        .accessibilityValue(
            dictation.listenedSince != nil && dictation.sending == nil
                ? Text(VoiceNoteRecorder.clock(dictation.listened(at: .now) ?? 0)) : Text(verbatim: ""))
    }

    /// M:SS since listening began; still once it stopped.
    private func time(_ since: Date) -> some View {
        TimelineView(.periodic(from: since, by: 1)) { context in
            Text(VoiceNoteRecorder.clock(dictation.listened(at: context.date) ?? 0))
                .scaledFont(size: 13)
                .monospacedDigit()
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
                .fixedSize()
        }
        .testFrame("timer")
    }

    private func label(_ text: String) -> some View {
        Text(text)
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .lineLimit(1)
            .fixedSize()
            .testFrame("label")
            .frame(height: size)
            .padding(.trailing, Self.stopGap)
    }
}

/// Picks the first child that fits the width, as `ViewThatFits` does, but allows half a point
/// so a slot sized to the bars still draws them.
private struct StatusFit: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Int) -> CGSize {
        let chosen = choice(proposal.width, subviews)
        cache = chosen
        return subviews[chosen].sizeThatFits(.unspecified)
    }

    func placeSubviews(
        in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Int
    ) {
        let chosen = min(choice(bounds.width, subviews), max(subviews.count - 1, 0))
        for (index, subview) in subviews.enumerated() {
            if index == chosen {
                let size = subview.sizeThatFits(.unspecified)
                subview.place(
                    at: CGPoint(x: bounds.minX, y: bounds.midY - size.height / 2),
                    proposal: ProposedViewSize(width: bounds.width, height: size.height))
            } else {
                subview.place(at: CGPoint(x: bounds.minX, y: bounds.minY), proposal: .zero)
            }
        }
    }

    func makeCache(subviews: Subviews) -> Int { 0 }

    private func choice(_ width: CGFloat?, _ subviews: Subviews) -> Int {
        let limit = width ?? .infinity
        for (index, subview) in subviews.enumerated() {
            if subview.sizeThatFits(.unspecified).width <= limit + 0.5 { return index }
        }
        return max(subviews.count - 1, 0)
    }
}
