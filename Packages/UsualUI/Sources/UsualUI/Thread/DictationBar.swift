import SwiftUI

/// The iPhone's dictation bar, after Grok's: the keys go down, the words show grey above a row of
/// ✕, your voice, Stop and Send, and the box says when it's starting or sending. Its rules, kept
/// free of any platform so the Mac's tests cover them. `MessageBox.dictationBar` turns it on.
enum DictationBar {
    /// What the row between ✕ and Stop shows.
    enum Fill: Equatable {
        /// Before the microphone's first sound: "Preparing…".
        case preparing
        case bars
        /// After Stop, the gateway turning the recording into words: the bars, faint.
        case transcribing
        /// Send was pressed: "Sending…", until the words are in and it goes.
        case sending
    }

    static func fill(_ state: Dictation.State, sending: Bool) -> Fill {
        if sending { return .sending }
        switch state {
        case .starting: return .preparing
        case .transcribing: return .transcribing
        default: return .bars
        }
    }

    /// What the box shows above the row.
    enum Words: Equatable {
        /// Nothing yet: the field's empty line over the row, kept from the tap.
        case none
        /// A gateway that can't stream: "Listening. Your words appear when you stop."
        case hint
        /// Turning the recording into words, none in the box yet (after Stop, or Try Again):
        /// "Transcribing…" where they'll land.
        case transcribing
        case words
    }

    static func words(_ text: String, state: Dictation.State, live: Bool?) -> Words {
        if !text.isEmpty { return .words }
        switch state {
        case .starting: return .none
        case .transcribing: return .transcribing
        default: return live == false ? .hint : .none
        }
    }

    /// The box shows the newest three lines; more scroll up out of sight under a fade.
    static let lines = 3
    /// Between the bars and the buttons either side of them, and between Stop and the button
    /// after it (the mockup's 12 pt; `main`'s buttons keep 6 pt between them otherwise).
    static let fillSpacing: CGFloat = 12
    /// The bars' height in a 34 pt row.
    static func barsHeight(button: CGFloat) -> CGFloat { button * 26 / 34 }

    /// Stop stays until Send is pressed; then the words are going, and only ✕ takes them back.
    static func stopEnabled(sending: Bool) -> Bool { !sending }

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
    /// under the finger.
    static func start(tapped: Bool, keyboardUp: Bool, focused: Bool) -> Start {
        if tapped, keyboardUp { return .withKeysDown }
        if focused, !keyboardUp { return .nowUnfocused }
        return .now
    }
}

/// The row's middle: "Preparing…", your voice, or "Sending…". The Mac keeps the bars alone.
struct DictationFill: View {
    let dictation: Dictation
    let bar: Bool
    @Environment(\.composerButtonSize) private var size

    var body: some View {
        // Swaps in place: in the take's own motion, a fade would draw both over the box growing.
        let fill = DictationBar.fill(dictation.state, sending: dictation.sending != nil)
        if bar {
            ZStack {
                switch fill {
                case .preparing:
                    // ellipsis: under way, nothing to press
                    label(String(localized: "Preparing…"))
                case .sending:
                    // ellipsis: under way, nothing to press
                    label(String(localized: "Sending…"))
                case .bars, .transcribing:
                    DictationWaveform(
                        levels: dictation.levels, transcribing: fill == .transcribing,
                        height: DictationBar.barsHeight(button: size)
                    )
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

/// The words while you dictate, drawn over the field kept under them: grey and upright, the newest
/// three lines, with the lines before fading out at the top. Lines out of sight aren't reachable:
/// the box takes no taps while you dictate. After Stop they're the field's own again, in ink.
struct DictationBarWords: View {
    let text: String
    let transcribing: Bool
    let fontSize: CGFloat
    @State private var height: CGFloat = 0
    @State private var wordsHeight: CGFloat = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // Taller than the field: the newest lines show, and those before fade out at the top.
        let overflows = wordsHeight > height + 1
        Color.clear
            .overlay(alignment: .bottomLeading) {
                // While transcribing, the words and the tail in one text: as two, each breaks its
                // lines its own way (SwiftUI keeps a last word off a line alone), and the tail lands
                // on the words.
                Group {
                    if transcribing {
                        TranscribingTail(text: text, fontSize: fontSize, words: Theme.secondaryInk)
                    } else {
                        Text(text)
                            .scaledFont(size: fontSize)
                            .foregroundStyle(Theme.secondaryInk)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentTransition(.opacity)
                            .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: text)
                    }
                }
                // Every line, not the field's three, which reach it through the environment.
                .lineLimit(nil)
                .fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.height
                } action: {
                    wordsHeight = $0
                }
            }
            .onGeometryChange(for: CGFloat.self) {
                $0.size.height
            } action: {
                height = $0
            }
            .mask {
                VStack(spacing: 0) {
                    LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom)
                        .frame(height: overflows ? 18 : 0)
                    Color.black
                }
            }
            .clipped()
            .allowsHitTesting(false)
            .accessibilityElement()
            .accessibilityLabel(Text(text))
    }
}

/// Over the field while a gateway that can't stream listens: the words come after Stop.
struct DictationHint: View {
    let leading: CGFloat
    let vertical: CGFloat

    var body: some View {
        Text("Listening. Your words appear when you stop.")
            .scaledFont(size: 15)
            .lineSpacing(3)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, leading)
            .padding(.vertical, vertical)
            .allowsHitTesting(false)
    }
}
