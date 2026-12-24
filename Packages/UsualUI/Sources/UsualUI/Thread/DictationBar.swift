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
        case words
    }

    static func words(_ text: String, state: Dictation.State, live: Bool?) -> Words {
        if !text.isEmpty { return .words }
        switch state {
        case .starting: return .preparing
        default: return live == false && state == .listening ? .hint : .none
        }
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

    /// A control in the row: with the bar, it changes at once whenever the row does, in whatever
    /// animation the box, the keys and the words are in: never two rows' controls at once, and
    /// none part-faded. It comes and goes at once too (`TakeSwap`). Without the bar, as it was.
    struct Slot: ViewModifier {
        let row: Row
        let on: Bool

        func body(content: Content) -> some View {
            if on {
                content
                    .modifier(TakeSwap(inTake: row.active))
                    .transaction(value: row) { $0.animation = nil }
                    // Outside the transaction: the slot still moves with the box, so the row stays
                    // on the box's bottom edge as its height animates, not on its top.
                    .geometryGroup()
            } else {
                content
            }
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

/// The row's middle: your voice, "Transcribing…" or "Sending…". The Mac keeps the
/// bars alone.
struct DictationFill: View {
    let dictation: Dictation
    let bar: Bool
    @Environment(\.composerButtonSize) private var size

    var body: some View {
        let fill = DictationBar.fill(
            dictation.state, sending: dictation.sending != nil, wordsIn: dictation.awaitsKeys)
        if bar {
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
        } else {
            DictationWaveform(levels: dictation.levels, transcribing: dictation.state == .transcribing)
        }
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
        /// The field with every line, which the bar shows from its end.
        @State private var height: CGFloat = 0
        @State private var wordsHeight: CGFloat = 0
        @State private var linesHeight: CGFloat = 0

        @ViewBuilder func body(content: Content) -> some View {
            if bar { words(content) } else { content }
        }

        @ViewBuilder private func words(_ content: Content) -> some View {
            // The field's three lines: three of `Text`'s, and what the field adds to its own.
            let most = linesHeight + max(0, height - wordsHeight)
            let overflows = on && height > most + 1
            content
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
                .overlay {
                    if on, !text.isEmpty { Color.clear.accessibilityElement().accessibilityLabel(Text(text)) }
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
/// the microphone's first sound, "Preparing…".
struct DictationHint: View {
    var preparing = false
    let leading: CGFloat
    let vertical: CGFloat

    var body: some View {
        // ellipsis: under way, nothing to press
        (preparing ? Text("Preparing…") : Text("Listening. Your words appear when you stop."))
            .scaledFont(size: 15)
            .lineSpacing(3)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, leading)
            .padding(.vertical, vertical)
            .allowsHitTesting(false)
    }
}
