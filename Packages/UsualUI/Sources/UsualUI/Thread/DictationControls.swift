import Foundation
import SwiftUI

/// The mic in the message box: tap to dictate, tap again to stop. While the gateway transcribes,
/// a spinner takes its place, the same one files show going up; in gateway dictation's last 15
/// seconds a ring runs down around it. With `talk`, it's also push-to-talk: on iPhone, hold it to
/// talk, let go to send, slide away to cancel; with VoiceOver, its "Talk, then send" action starts
/// it and activating the button sends.
struct MicButton: View {
    let dictation: Dictation
    /// Gateway dictation is chosen: said in the label, not drawn.
    var throughGateway = false
    /// Push-to-talk, where the box offers it.
    var talk: Talk?
    /// Push-to-talk is listening: Stop sends what it heard.
    var talking = false
    /// Send was pressed while dictating, or push-to-talk let go: the message goes once the words are in.
    var sending = false
    /// iPhone hold: the finger is down (`holding`) and whether it has slid away, so the box can
    /// say what letting go does and hide the buttons a held finger can't press.
    var onHold: ((Bool, Bool) -> Void)? = nil
    /// The iPhone's dictation bar: Stop on a lighter circle, which edits once the words are in
    /// (`stopToEdit`), and dims once Send is pressed, its spinner then on Send.
    var bar = false
    /// The Mac's take on the box's one row: Stop on `Theme.takeButton`, dimmed once Send is
    /// pressed, and the spinner in its circle while the gateway transcribes.
    var oneLine = false
    let start: () -> Void
    @Environment(\.composerButtonSize) private var size
    #if os(iOS)
        /// The finger has held the button long enough: it's listening until you let go.
        @State private var holding = false
        /// The finger moved off the button while holding: letting go cancels.
        @State private var slidAway = false
        /// A hold just ended; the button's own tap, which follows it, is skipped.
        @State private var held = false
        /// The long press has fired and the finger is still down. Unlike `holding`, it resets when
        /// iOS cancels the touch (an alert, a call), which calls no `onEnded`.
        @GestureState private var pressing = false
        /// The permission alerts are up from a hold, which they ended.
        @State private var asking = false
        /// The finger is on the mic, from touch-down, so it shows the pressed look at once.
        @GestureState private var fingerDown = false
    #endif

    /// The bar's Stop is off once Send is pressed: the words are going; only ✕ takes them back.
    var stopsOff: Bool { (bar || oneLine) && sending }

    /// What push-to-talk does: start listening, send what it heard, or drop it.
    struct Talk {
        let begin: () -> Void
        let send: () -> Void
        let cancel: () -> Void
    }

    /// Stop's square, as large to the eye as the ✕ and Send beside it.
    static let stopScale: CGFloat = 12

    /// Held this long, the mic is push-to-talk; a shorter press is a tap.
    static let holdDelay = 0.35
    /// Sliding this far from the button while holding cancels.
    static let slideAway: CGFloat = 70

    var body: some View {
        // The ✕ beside the waveform cancels, so there's no Stop to tap twice and throw the
        // recording away.
        // Send's spinner once Send is pressed. The bar keeps Transcribing until the keys take it
        // to typing: Stop coming back for that wait is the waveform flicker.
        if dictation.state == .transcribing, !sending {
            // In Stop's circle, which can't be pressed again. Not disabled, which would dim the
            // circle: one fill in every state of the take (the bar's was darker than ✕'s). Not a
            // button to VoiceOver either, and pressed by it, nothing (`button`).
            button(spinning: true).allowsHitTesting(false).focusable(false).accessibilityRemoveTraits(.isButton)
                .accessibilityLabel(Text("Transcribing"))
        } else {
            button()
        }
    }

    private func button(spinning: Bool = false) -> some View {
        Button {
            // The bar's spinner: VoiceOver presses a button whatever its traits and hit testing.
            if bar, spinning { return }
            #if os(iOS)
                if held {
                    held = false
                    return
                }
            #endif
            if talking, let talk {
                talk.send()
            } else if dictation.isListening {
                if bar { dictation.stopToEdit() } else { dictation.stop() }
            } else {
                start()
            }
        } label: {
            // While dictating, Stop in full ink like the ✕, so it reads as a button and not as off.
            ComposerGlyph(
                systemImage: glyph, scale: dictation.isActive ? Self.stopScale : 13, inked: dictation.isActive,
                spinning: spinning)
        }
        // A hold on the button reads as Send: filled, arrow up, so letting go looks like it sends.
        .composerGlass(prominent: holdSends, fill: oneLine ? Theme.takeButton : nil)
        // The bar's and the Mac's take: a press's dim goes at once. Fading out, it carried over to
        // Stop as the take started.
        .transaction { if bar || oneLine { $0.animation = nil } }
        #if os(iOS)
            // Touch-down, before the hold: the same dim every other round button shows pressed.
            .opacity(fingerDown && !holding ? 0.6 : 1)
        #endif
        .disabled(stopsOff)
        .overlay {
            if let secondsLeft = dictation.secondsLeft {
                Circle()
                    .trim(from: 0, to: secondsLeft / Dictation.countdown)
                    .stroke(Theme.ink.opacity(0.6), style: StrokeStyle(lineWidth: 2, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .frame(width: size + 6, height: size + 6)
                    .animation(.linear(duration: 0.25), value: secondsLeft)
                    .allowsHitTesting(false)
            }
        }
        #if os(iOS)
            .simultaneousGesture(hold)
            .simultaneousGesture(
                DragGesture(minimumDistance: 0).updating($fingerDown) { _, down, _ in down = true }
            )
            .onChange(of: pressing) { _, pressing in
                guard !pressing else { return }
                // After `onEnded`, if it's coming: a hold still on now was cancelled.
                Task {
                    guard holding else { return }
                    holding = false
                    slidAway = false
                    held = false
                    onHold?(false, false)
                    talk?.cancel()
                }
            }
            .onChange(of: holding) { _, holding in onHold?(holding, slidAway) }
            .onChange(of: slidAway) { _, away in if holding { onHold?(true, away) } }
            .sensoryFeedback(trigger: holding) { _, holding in holding ? .start : nil }
            // Crossing slideAway and coming back: a light tap each way, not the end of the hold.
            .sensoryFeedback(.impact(weight: .light), trigger: slidAway) { _, _ in holding }
        #endif
        // Its name alone; VoiceOver hears whether it goes through the gateway.
        .tip(
            throughGateway && !talking && !dictation.isActive ? String(localized: "Dictate") : label,
            shortcut: shortcut, hint: false
        )
        .accessibilityHint(
            bar && dictation.isListening && !talking
                ? Text("Keeps your words to edit") : Text(verbatim: TipShortcut.said(label, shortcut))
        )
        .accessibilityLabel(Text(label))
        .accessibilityActions {
            if let talk, !dictation.isActive {
                Button("Talk, Then Send", action: talk.begin)
            }
            if let talk, talking {
                Button("Cancel Without Sending", action: talk.cancel)
            }
        }
    }

    /// Held on the button: Send's filled look, so letting go reads as sending.
    private var holdSends: Bool {
        #if os(iOS)
            holding && !slidAway
        #else
            false
        #endif
    }

    private var glyph: String {
        #if os(iOS)
            if holding { return DictationBar.holdGlyph(talking: true, slidAway: slidAway) ?? "arrow.up" }
        #endif
        if talking { return "arrow.up" }
        return dictation.isActive ? "stop.fill" : "mic.fill"
    }

    /// ⌘D starts and stops dictation (`DictateKey`), but doesn't send what talking said.
    private var shortcut: TipShortcut? {
        #if os(macOS)
            talking ? nil : .dictate
        #else
            nil
        #endif
    }

    private var label: String {
        #if os(iOS)
            if holding, slidAway { return String(localized: "Let go to cancel") }
            if holding { return String(localized: "Let go to send") }
        #endif
        if talking { return String(localized: "Stop and send") }
        // Off once Send is pressed (`stopsOff`), and still Stop.
        if dictation.isListening || stopsOff { return String(localized: "Stop dictation") }
        if dictation.state == .transcribing { return String(localized: "Transcribing") }
        return throughGateway ? String(localized: "Dictate with your gateway") : String(localized: "Dictate")
    }

    #if os(iOS)
        /// Held past `holdDelay`, the mic listens until you let go, then sends; off the button by
        /// `slideAway`, letting go cancels. A tap is the button's own, and isn't held.
        private var hold: some Gesture {
            LongPressGesture(minimumDuration: Self.holdDelay)
                // In the screen's space: the box can grow while you hold, and the button move with it.
                .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
                .updating($pressing) { value, pressing, _ in
                    if case .second(true, _) = value { pressing = true }
                }
                .onChanged { value in
                    guard let talk, case .second(true, let drag) = value else { return }
                    if !holding {
                        // Already dictating by tap: the press is a tap that stops it.
                        guard !dictation.isActive, !asking else { return }
                        // The demo's fake ears never open the microphone, so a hold there
                        // doesn't raise the permission alert (the Simulator has no speech model).
                        let demoFake: Bool = {
                            #if DEBUG
                                DictationDemo.fake != nil
                            #else
                                false
                            #endif
                        }()
                        if !demoFake, Dictation.permissionsUndecided(speech: !throughGateway) {
                            // Asked now, the alerts end the touch; the next hold talks.
                            asking = true
                            let speech = !throughGateway
                            Task {
                                _ = await Dictation.permissionProblem(speech: speech)
                                asking = false
                            }
                            return
                        }
                        holding = true
                        held = true
                        slidAway = false
                        onHold?(true, false)
                        talk.begin()
                    }
                    if let drag {
                        slidAway = hypot(drag.translation.width, drag.translation.height) > Self.slideAway
                    }
                }
                .onEnded { _ in
                    guard holding, let talk else { return }
                    holding = false
                    if slidAway { talk.cancel() } else { talk.send() }
                    slidAway = false
                    onHold?(false, false)
                    // Let go off the button, there's no tap to skip.
                    Task {
                        try? await Task.sleep(for: .milliseconds(400))
                        held = false
                    }
                }
        }
    #endif
}

/// The ✕ that starts the row under the words while you dictate: the recording goes, and so do
/// the words it put in the box.
struct DictationCancelButton: View {
    let dictation: Dictation
    /// Drops the recording and anything waiting to send with it.
    let cancel: () -> Void
    /// The Mac's take: on `Theme.takeButton`, as Stop is.
    var fill = false

    var body: some View {
        Button(action: cancel) {
            ComposerGlyph(systemImage: "xmark", scale: 12, inked: true)
        }
        .composerGlass(fill: fill ? Theme.takeButton : nil)
        .tip(label)
        .accessibilityLabel(Text(label))
        .accessibilityHint(Text("Discards what you said"))
    }

    private var label: String {
        dictation.state == .transcribing
            ? String(localized: "Cancel transcription") : String(localized: "Cancel dictation")
    }
}

/// How loud you are, as bars between the ✕ and Stop while you dictate: the newest on the right,
/// and quiet as a row of dots. As tall as the buttons beside it, so the row doesn't grow, with
/// loud speech reaching the top. It holds still and fades while the recording turns into words.
struct DictationWaveform: View {
    let levels: [Double]
    var transcribing = false
    /// The bars' greatest height; the button's when `nil`.
    var height: CGFloat?
    /// What's left of the width over: either side, not all on the left (the bar's).
    var centred = false
    @Environment(\.composerButtonSize) private var size

    static let bar: CGFloat = 3
    static let gap: CGFloat = 2.5

    var body: some View {
        Canvas { context, canvas in
            let step = Self.bar + Self.gap
            let bars = Self.bars(levels, count: Int((canvas.width + Self.gap) / step))
            var x = (canvas.width - CGFloat(bars.count) * step + Self.gap) / (centred ? 2 : 1)
            for level in bars {
                let height = max(Self.bar, canvas.height * Self.height(for: level))
                let rect = CGRect(x: x, y: (canvas.height - height) / 2, width: Self.bar, height: height)
                context.fill(Path(roundedRect: rect, cornerRadius: Self.bar / 2), with: .color(Theme.ink))
                x += step
            }
        }
        .frame(height: height ?? size)
        .opacity(transcribing ? 0.3 : 0.8)
        .animation(.easeOut(duration: 0.2), value: transcribing)
        .accessibilityElement()
        .accessibilityLabel(Text(transcribing ? "Transcribing" : "Listening"))
    }

    /// Levels at or below this are room noise: a dot.
    nonisolated static let quiet = 0.12
    /// Levels from this up fill the height.
    nonisolated static let loud = 0.55

    /// A bar's share of the height for a microphone level (`MicLevel`, 0…1). Speech mostly sits low
    /// on that scale, so the range between `quiet` and `loud` is stretched over the whole height,
    /// and the square root lifts soft speech clear of the dots.
    nonisolated static func height(for level: Double) -> Double {
        ((min(max(level, quiet), loud) - quiet) / (loud - quiet)).squareRoot()
    }

    /// The newest `count` levels, oldest first, after silence while fewer have come.
    nonisolated static func bars(_ levels: [Double], count: Int) -> [Double] {
        guard count > 0 else { return [] }
        let heard = levels.suffix(count)
        return Array(repeating: 0, count: count - heard.count) + heard
    }
}
