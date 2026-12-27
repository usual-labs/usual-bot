import HermesKit
import SwiftUI

#if os(iOS)
    import UIKit
#elseif os(macOS)
    import AppKit
#endif

/// The rounded message box shared by chats and rooms: a growing text field, Send, and Stop while
/// something runs and the box is empty. In rooms, typing `@` suggests members to mention. On
/// iPhone a chat's box opens up while you type: the text gets its own row, and its buttons a row
/// below it. Text that wraps keeps that layout with the keys down too. On iPhone and on the Mac
/// the mic stays beside Send with text in the box, as in Grok's app. A call starts from the Bot's
/// profile on the Mac. The chat's model, thinking and context are in the agent's profile.
struct MessageBox: View {
    /// The chat or room this box writes to. The Mac shows the next one in the same pane, and the
    /// box goes with it.
    let conversation: Contact.ID
    /// What's typed and not sent: the conversation's draft (`Drafts`), so it's there when you
    /// come back.
    @Binding var text: String
    let placeholder: String
    let isRunning: Bool
    let canSend: Bool
    let stopLabel: String
    var mentions: [Mention] = []
    /// Chats only: files waiting to go with the message.
    var attaching: AttachmentSending?
    /// Messages you're replying to and words you added from them, quoted in front of yours.
    var quotes: Binding<[QuotedMessage]>?
    /// Chats only: you're editing your last message; Send replaces it.
    var editing: Binding<Bool>?
    /// What the box says while you edit, when it isn't your last message.
    var editingLabel: String?
    /// Chats only: starts a voice call with the agent.
    var startCall: (() -> Void)?
    /// While a call runs it has the microphone, so the box offers no mic or call.
    var inCall = false
    /// The call, as a tray in the box's own glass above its row (`CallTray`).
    var tray: CallTray? = nil
    /// Chats: the Bot whose speech-to-text hears gateway dictation. Rooms leave it `nil`: the
    /// gateway's own profile, whatever the routing.
    var transcriptionProfile: String?
    /// Chats only: skills and commands to offer after `/`.
    var commands: SlashCommands?
    /// Chats only: on iPhone the box opens up while you type (see `expanded`).
    var opensForTyping = false
    /// Rooms: a message that didn't send, taken back into the box so its text isn't lost.
    var unsent: Binding<String?>?
    /// Chats only, while a reply runs: queues the message for when the reply ends, where Send
    /// steers it. `nil` where there's no queue.
    var queue: ((String) -> Void)?
    /// Mac: an approval waiting above takes Return, 1 and 2 while the box is empty (`ApprovalKeys`).
    var approvalKeys: ApprovalKeys?
    let send: (String) -> Void
    let stop: () -> Void
    /// Mac chat: while a reply runs Stop is the corner button, draft or not (`macStop`). A room
    /// keeps its plain Stop for an empty box.
    var stopsInCorner = false
    /// The time, for the moment after a menu pick (`pickedAt`); tests stop it.
    var now: () -> Date = { .now }

    #if os(macOS)
        @AppStorage(AppPreferences.commandReturnKey) private var commandReturn = false
        @State private var input = TypingFocus.Input()
        @Environment(\.messageBoxTakesTyping) private var takesTypingHere
        /// The terminal drawer's shell, when focused, takes the keys it's typed and pasted itself.
        @State private var shellHasFocus = false
        private var takesTyping: Bool { takesTypingHere && !shellHasFocus }
    #endif
    /// The menu row Return picks.
    @State private var highlighted = 0
    /// When Return last picked from the menu, or (iPhone) added a line: the field may still
    /// submit for that same press, and a Return straight after a pick mustn't send what you picked.
    @State private var pickedAt: Date?
    /// Escape closes the menu until you type again.
    @State private var dismissedText: String?
    /// Where the cursor is, to put a line break there.
    @State private var selection: TextSelection?
    @FocusState private var focused: Bool
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.conversationTaps) private var conversationTaps
    /// Whether this box's window is the one you're at (`takePrefill`).
    @Environment(\.appearsActive) private var appearsActive
    @Environment(\.quoteAsk) private var quoteAsk
    @State private var dictation = Dictation()
    /// A voice note being recorded, and the transcripts of those waiting in the box.
    @State private var voiceNotes = VoiceNoteRecorder()
    /// iPhone: videos from Photos or the camera being made small enough to send. They stop with
    /// the box, or when it moves to another conversation.
    @State private var videos = PreparingVideos()
    /// A long paste becomes a file; ⌘Z right after puts it back.
    @State private var longPaste = LongPaste()
    /// The conversation dictation was started in; words that land after the box moved on don't
    /// move this box's cursor.
    @State private var dictatingIn: Contact.ID?
    /// Push-to-talk is listening (`MicButton.Talk`): when it stops, what it heard sends.
    @State private var talking = false
    /// iPhone: a finger is holding the mic. VoiceOver's Talk, Then Send sets `talking` without this.
    @State private var fingerHold = false
    /// The finger has slid off the mic: letting go cancels.
    @State private var holdAway = false
    /// The keyboard was up when the hold started: keep it, and put it back if send would take it.
    @State private var keysUpAtHold: Bool?
    /// iPhone: what a take still has to do in this chat (`DictationBar.Pending`).
    @State private var pendingTake = DictationBar.Pending()
    /// iPhone: the field has had focus a while with no keys up: a hardware keyboard's.
    @State private var typesOnHardware = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.transcriber) private var transcriber
    #if DEBUG
        @Environment(\.dictationFake) private var dictationFakeHere
        /// Tests', or the demo's (`USUALBOT_SHOW_DICTATION`).
        private var dictationFake: DictationFake? { dictationFakeHere ?? DictationDemo.fake }
    #endif
    @AppStorage(DictationSettings.engineKey) private var dictationEngine = ""
    #if os(iOS)
        @Environment(\.keyboardUp) private var keyboardUp
        @Environment(\.boxLanding) private var boxLanding
        /// iPhone: the box is open for typing. It opens and closes with the keyboard, in the same
        /// motion: opening on focus alone grew the box, then the keyboard pushed it up after.
        @State private var open = false
    #endif
    /// Mac: the conversation whose text has wrapped, so it gets the box's whole width until the box
    /// empties. Staying open stops the wider field from unwrapping it and the box closing again.
    @State private var wrapped: Contact.ID?
    private var hasWrapped: Bool { wrapped == conversation }
    #if os(macOS)
        /// The call tray's height, which the pointer's hold reaches over as it comes and goes.
        @State private var trayHeight: CGFloat = 0
        /// The call's settings, drawn over the box (`TrayPopUp`).
        @State private var trayPopUp = TrayPopUp()
        @State private var pointerHold = PointerHold()
        /// The press `pointerHold` kept, for a drag from it to get back.
        @State private var keptPress: NSEvent?
        @State private var boxView = ViewProbe.Box()
        @Environment(\.composerStack) private var composerStack
    #endif
    /// Mac: the draft had wrapped before this take, so the box stays open after it.
    @State private var wrappedBeforeTake = false
    /// Mac: the conversation a take just ended in, whose draft's lines in the one row decide the
    /// layout (`expandsAbove`), in the same pass: not the take's words, which may have wrapped.
    @State private var afterTake: Contact.ID?
    /// Mac: the conversation whose field measures taller than one line (`wrapIfTall`).
    @State private var tallIn: Contact.ID?
    /// The larger editor is open: same draft, same caret, same attachments.
    @State private var editorOpen = false
    /// The field's laid-out height, so a wrapped line counts toward the expand icon.
    @State private var fieldHeight: CGFloat = 0
    #if os(iOS)
        /// The field's height when Stop's words landed, so a wrapping draft can finish growing
        /// before the take ends with the keys already up.
        @State private var fieldHeightWhenWordsLanded: CGFloat = 0
    #endif
    #if DEBUG
        /// The demo seeds the long draft once.
        @State private var longDraftSeeded = false
    #endif

    #if os(iOS)
        /// Larger than the Mac's, for thumbs: 34 pt buttons in 6 pt of padding. They grow with the
        /// text, short of crowding the field out.
        @ScaledMetric(relativeTo: .body) private var scaledButtonSize: CGFloat = 34
        private var buttonSize: CGFloat { min(scaledButtonSize, 50) }
        private static let inset: CGFloat = 6
        private static let fontSize: CGFloat = 18
        private static let fieldPadding: CGFloat = 6
    #else
        private static let macButtonSize: CGFloat = 34
        /// Grows with the window's zoom, as the header's buttons do.
        private var buttonSize: CGFloat { Theme.zoomed(Self.macButtonSize, for: dynamicTypeSize) }
        /// Two rows at rest: the text, then `+` and the corner button.
        private static let inset: CGFloat = 8
        private static let fontSize: CGFloat = 15
        private static let fieldPadding: CGFloat = 4
        private static let restHeight: CGFloat = 88
        private static let textLeading: CGFloat = 16
        private static let buttonBottom: CGFloat = 10
    #endif
    /// Round ends on one line on iPhone; the Mac chat's box is radius 24.
    private var cornerRadius: CGFloat {
        #if os(macOS)
            Theme.zoomed(24, for: dynamicTypeSize)
        #else
            buttonSize / 2 + inset
        #endif
    }
    private var inset: CGFloat { Theme.zoomed(Self.inset, for: dynamicTypeSize) }

    /// The text gets the box's whole width and the buttons move to a row below it: on iPhone
    /// while you dictate, so the words show above the bars, and while you type in a chat; on the
    /// Mac always, so the box is two rows at rest. On iPhone a chat's wrapped text also expands
    /// it, in the layout itself (`expandsAbove`).
    private var expanded: Bool {
        #if os(iOS)
            dictation.isActive || voiceNotes.isRecording || open && opensForTyping
        #else
            true
        #endif
    }

    /// The iPhone's dictation bar (`DictationBar`). Without it, the Mac's take keeps the box's one
    /// row (`DictationStatus`): every place the two differ reads this.
    #if os(iOS)
        static let dictationBar = true
    #else
        static let dictationBar = false
    #endif
    /// This box's: the platform's, or a Mac test's (`DictationFake.bar`).
    private var dictationBar: Bool {
        #if DEBUG
            if let bar = dictationFake?.bar { return bar }
        #endif
        return Self.dictationBar
    }
    /// The bar is drawing this take: the field shows the words, untouchable, with no caret.
    /// After Stop's words (`awaitsKeys`) the typing box takes over with the keys still down, so
    /// the box is at its typing height before the keyboard is asked for.
    private var barDraws: Bool { dictationBar && dictation.isActive && !dictation.awaitsKeys }
    /// The take's row: ✕, the bar or the Mac's one line, until Stop's words land on the bar.
    private var showsTakeRow: Bool { dictation.isActive && !(dictationBar && dictation.awaitsKeys) }
    /// The Mac's take, on the box's one row: ✕ in `+`'s place, the words in the field, and how
    /// long and how loud beside Stop and Send.
    private var lineDraws: Bool { !dictationBar && dictation.isActive }
    /// iPhone draws two-run words over the field while they arrive. The Mac's field stays
    /// editable, so its take is plain ink: two runs there would fight typing, the caret and IME.
    private var wordsArriving: Bool { barDraws && dictation.isListening && dictation.sending == nil }
    private var barWords: DictationBar.Words {
        DictationBar.words(
            text, state: dictation.state, live: dictation.wordsLive, talking: fingerHold, slidAway: holdAway,
            takesSeen: stopHintTakes, bar: dictationBar)
    }
    /// The chunks the latest writes added, each on its own 0.4 s clock.
    @State private var dictatedChunks: [DictatedInk.Chunk] = []
    /// Ticks when a chunk's 0.4 s is up, so its run turns ink.
    @State private var inkNow = Date.now
    @AppStorage(DictationBar.stopHintTakesKey) private var stopHintTakes = 0
    /// This take already counted the Stop hint, so redraws don't add more.
    @State private var countedStopHint = false
    /// The Stop hint's three seconds ran out, or words came: it fades, then goes.
    @State private var stopHintLeaving = false
    @State private var stopHintGone = false
    /// A hold that started with the keys up, until it ends: the field stays hittable so it can
    /// keep first responder. Letting go clears the finger first; Sending still needs the keys.
    private var keepsKeysDuringHold: Bool {
        #if os(iOS)
            keysUpAtHold == true
        #else
            false
        #endif
    }
    /// What the bar says over the field: a tap's Preparing, listening hint or Stop hint, or a
    /// hold's letting-go line.
    private var showsBarCaption: Bool {
        switch barWords {
        case .hint: true
        case .stopHint: barDraws && !stopHintGone
        case .words: stopHintLeaving && !stopHintGone
        case .preparing: barDraws
        case .hold: true
        default: false
        }
    }
    /// The iPhone take's words, ink with the newest chunk grey.
    private var dictatedRuns: [DictatedInk.Run] {
        guard wordsArriving else { return [] }
        return DictatedInk.runs(dictatedChunks, at: inkNow, reduceMotion: reduceMotion)
    }
    /// The next moment a grey chunk turns ink, for the settle task.
    private var nextInkSettle: Date? {
        dictatedChunks.map { $0.landed.addingTimeInterval(DictatedInk.settle) }.filter { $0 > inkNow }.min()
    }
    /// The bar's own motion; none under Reduce Motion.
    private var barMotion: Animation? { reduceMotion ? nil : .smooth(duration: 0.25) }
    /// What decides the bar's row. Whatever else animates with it, its controls change at once.
    private var rowKey: DictationBar.Row {
        DictationBar.Row(
            active: dictation.isActive, sending: dictation.sending, transcribing: transcribing,
            says: !hasNothingToSay, running: isRunning)
    }
    private var keysUp: Bool {
        #if os(iOS)
            keyboardUp
        #else
            false
        #endif
    }
    /// A hardware keyboard types in the field: the Mac's always, the iPhone's per `typesOnHardware`.
    private var hardwareKeys: Bool {
        #if os(iOS)
            typesOnHardware
        #else
            true
        #endif
    }

    #if os(iOS)
        /// Between one line of the field and two, at this text size.
        @ScaledMetric(relativeTo: .body) private var oneLineAndAHalf: CGFloat = 44
    #endif

    /// iPhone chats: a draft that wraps beside the buttons keeps the text's own row with the keys
    /// down too, so a tap in or out of the box doesn't re-wrap it or change the box's height. Mac:
    /// after a take (`afterTake`). Not for an empty box, whose placeholder can wrap at large text.
    private var expandsAbove: CGFloat? {
        #if os(iOS)
            opensForTyping && !text.isEmpty ? oneLineAndAHalf : nil
        #else
            afterTake == conversation && !text.isEmpty ? Theme.zoomed(32, for: dynamicTypeSize) : nil
        #endif
    }

    /// The text's leading room: its own when expanded, else beside `+` or ✕, or from the box's edge.
    #if os(macOS)
        private static let expandedLeading: CGFloat = 0
    #else
        private static let expandedLeading: CGFloat = 8
    #endif
    private var fieldLeading: CGFloat { expanded ? Self.expandedLeading : (attaching == nil && !lineDraws ? 12 : 0) }

    var body: some View {
        // One container: the menus above the box, the box and its glass buttons are drawn together.
        GlassEffectContainer(spacing: 0) { stack.testFrame("messageBox") }
            #if os(macOS)
                .opacity(editorOpen ? 0 : 1)
                .allowsHitTesting(!editorOpen)
                .accessibilityHidden(editorOpen)
            #endif
            // The box stays as you switch chats: the next one's text and buttons come without a morph.
            .transaction(value: conversation) { $0.animation = nil }
            // ⌘. stops the reply even after Send has taken Stop's place.
            #if os(macOS)
                // From the menu bar: a default-style button in the chat's bottom bar, even a hidden
                // one, makes macOS draw a grey backing across the bar.
                .focusedSceneValue(\.stopReply, StopReplyCommand(stop: isRunning ? stop : nil))
            #else
                .background { stopShortcut }
            #endif
            .environment(\.composerButtonSize, buttonSize)
            .animation(.snappy(duration: 0.16), value: hasNothingToSay)
            #if os(macOS)
                // The Mac's tests of the iPhone's bar (`DictationFake.bar`) start a take as the
                // iPhone does, with no animation (`listen(in:)`); the Mac's own take still animates.
                .animation(dictationBar ? nil : .smooth(duration: 0.25), value: expanded)
                .onAppear { focused = true }
                // The picture viewer closed and what had the keyboard before it is gone.
                .onReceive(NotificationCenter.default.publisher(for: PictureResponder.keyboardUnclaimed)) { note in
                    if let window = note.object as? NSWindow, window === input.window { focused = true }
                }
                .background { ShellFocusWatch(shellHasFocus: $shellHasFocus) }
                .typingFocuses($focused, enabled: takesTyping, input: input)
                .pastesAttachments(
                    enabled: attaching != nil && takesTyping, focused: focused,
                    limit: attaching?.fileLimit ?? Attachment.fileSizeLimit
                ) { intake in
                    attaching?.attachments.append(contentsOf: intake.attachments)
                    attaching?.notice = intake.notice
                    if let notice = intake.notice { AccessibilityNotification.Announcement(notice.text).post() }
                }
                .onChange(of: text) {
                    if text.isEmpty {
                        wrapped = nil
                        afterTake = nil
                    } else {
                        wrapIfTall()
                    }
                }
                .dictateKey(
                    enabled: takesTyping && !inCall && !voiceNotes.isRecording, isListening: dictation.isListening,
                    start: startDictation,
                    stop: { dictation.stop() })
            #else
                // Around the field, not on it: the field pastes text first and passes on what it can't.
                .modifier(
                    PastesAttachmentsOnPhone(enabled: attaching != nil) {
                        attaching?.attachments.append(contentsOf: $0)
                    }
                )
                // In the keyboard's own animation, which this change arrives in.
                .onChange(of: keyboardUp) { _, up in
                    if up { typesOnHardware = false }
                    let starts = dictationBar && !up && pendingTake.waitsForKeys(in: conversation)
                    guard starts || dictationBar && up && dictation.awaitsKeys else {
                        open = up && focused
                        return
                    }
                    // A take starting or ending: a turn later, out of UIKit's block, where Core
                    // Animation would fade the row into itself. A chat switch, or the box going,
                    // meanwhile clears `pendingTake`, and nothing listens.
                    let here = conversation
                    Task { @MainActor in
                        withAnimation(barMotion) {
                            open = keyboardUp && focused
                        }
                        // Outside the animation: a take starts at once (`listen(in:)`).
                        if starts, pendingTake.startsOnKeysDown(in: here) { listen(in: here) }
                    }
                }
                // The take ends once the keys have finished rising, so the typing box keeps the
                // height it settled at while they move. Ending as soon as they start grew the
                // field mid-rise. A wrapping field that hasn't taken that height yet waits for it.
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                    if dictation.awaitsKeys { dictation.keysUp() }
                }
                // Keys that never moved (none were up yet) don't hold the take.
                .task(id: pendingTake.keysDownIn) {
                    guard pendingTake.keysDownIn != nil else { return }
                    try? await Task.sleep(for: .seconds(0.5))
                    guard !Task.isCancelled, pendingTake.startsOnKeysDown(in: conversation) else { return }
                    landsAtOnce()
                    listen(in: conversation)
                }
                .task(id: dictation.awaitsKeys) {
                    guard dictation.awaitsKeys else { return }
                    try? await Task.sleep(for: .seconds(0.6))
                    guard !Task.isCancelled else { return }
                    withAnimation(barMotion) { dictation.keysUp() }
                }
                .onChange(of: reduceMotion, initial: true) {
                    if dictationBar { dictation.endMotion = barMotion }
                }
                .onChange(of: focused) { _, focused in
                    // Focus came to keys already up, or left with none up: no keyboard will move.
                    if focused == keyboardUp {
                        withAnimation(.smooth(duration: 0.25)) { open = focused }
                    }
                    if !focused { typesOnHardware = false }
                }
                // A hardware keyboard raises no keys, so the box opens a moment after focus instead.
                .task(id: focused) {
                    guard focused else { return }
                    try? await Task.sleep(for: .seconds(0.6))
                    guard !Task.isCancelled, focused else { return }
                    if !keyboardUp { typesOnHardware = true }
                    guard !open else { return }
                    withAnimation(.smooth(duration: 0.25)) { open = true }
                }
            #endif
            .onDisappear {
                talking = false
                pendingTake = DictationBar.Pending()
                dictation.leave()
                voiceNotes.cancel()
            }
            // Typing while dictation listens stops it, so its next words don't replace yours.
            .onChange(of: text) { _, text in dictation.boxChanged(to: text) }
            .onChange(of: text) { old, new in pasteChanged(from: old, to: new) }
            .onChange(of: dictation.isActive) { _, active in
                if !active {
                    dictatedChunks = []
                    countedStopHint = false
                    stopHintLeaving = false
                    stopHintGone = false
                }
            }
            .onChange(of: barWords) { _, words in
                if words == .stopHint { noteStopHintShown() }
                if words == .words || words == .hint { leaveStopHint(wordsCame: words == .words) }
            }
            .onChange(of: text) { _, text in
                if !text.isEmpty { leaveStopHint(wordsCame: true) }
            }
            .task(id: nextInkSettle) {
                guard let deadline = nextInkSettle, !reduceMotion else {
                    inkNow = now()
                    return
                }
                let wait = deadline.timeIntervalSince(now())
                if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                guard !Task.isCancelled else { return }
                inkNow = now()
            }
            .task(id: barWords == .stopHint && !stopHintLeaving) {
                guard barWords == .stopHint, !stopHintLeaving else { return }
                try? await Task.sleep(for: .seconds(3))
                guard !Task.isCancelled else { return }
                leaveStopHint(wordsCame: false)
            }
            .onAppear { longPaste.begin(pasteOwner) }
            #if DEBUG
                // Tests, and USUALBOT_SHOW_DICTATION=1: the box opens listening (`DictationFake`).
                .onAppear {
                    guard dictationFake?.opensListening == true else { return }
                    DictationDemo.opened = true
                    startDictation()
                }
            #endif
            .undoesLongPaste(enabled: longPaste.undo != nil && focused) { undoPaste() }
            // Push-to-talk that couldn't listen sends nothing; the problem shows under the box.
            .onChange(of: dictation.state) { _, state in
                if case .denied = state { talking = false }
            }
            // A hardware keyboard gets its focus back once the take ends.
            .onChange(of: dictation.isActive) { _, active in
                if dictationBar, !active, pendingTake.refocuses(in: conversation) { focused = true }
                #if os(iOS)
                    // Nothing heard, a failure, or a send that put the keys away: the hold's keys
                    // come back in the same update the bar goes, so the box doesn't jump.
                    if !active { restoreKeyboardAfterHold() }
                #endif
                #if os(macOS)
                    // A take's words that wrapped don't keep the box open after it: the draft's own
                    // lines decide, measured again in the one row.
                    if active {
                        wrappedBeforeTake = hasWrapped
                    } else if !wrappedBeforeTake {
                        wrapped = nil
                        afterTake = conversation
                    }
                #endif
            }
            // Stop on the bar: the words are in. The typing box takes its height with the keys
            // still down; the keys are asked for on the next turn, once that layout has committed.
            .onChange(of: dictation.awaitsKeys) { _, waits in
                guard dictationBar, waits else { return }
                #if os(iOS)
                    boxLanding?.atOnce = true
                    fieldHeightWhenWordsLanded = fieldHeight
                #endif
                Task { @MainActor in
                    await Task.yield()
                    focused = true
                }
            }
            #if os(iOS)
                // Keys already up: they won't rise, so the take ends once the field has wrapped.
                .onChange(of: fieldHeight) { _, height in
                    guard dictation.awaitsKeys, keyboardUp, focused else { return }
                    if height > fieldHeightWhenWordsLanded + 1 { dictation.keysUp() }
                }
            #endif
            .onChange(of: dictation.sending != nil) { _, sending in
                if sending {
                    AccessibilityNotification.Announcement(String(localized: "Sending")).post()
                }
            }
            // The words shown for it aren't read out, so VoiceOver hears it here.
            .onChange(of: transcribing) { _, transcribing in
                if transcribing { AccessibilityNotification.Announcement(String(localized: "Transcribing")).post() }
            }
            // The next conversation gets its own text, and none of what was open over the last one.
            .onChange(of: conversation) {
                talking = false
                fingerHold = false
                holdAway = false
                keysUpAtHold = nil
                // Nothing of the last chat's take starts or refocuses in this one.
                pendingTake = DictationBar.Pending()
                dictation.leave()
                voiceNotes.cancel()
                videos.cancelAll()
                longPaste.begin(pasteOwner)
                // Should this run before the text's own change, the next chat's draft isn't a paste.
                longPaste.expect(text)
                dictatingIn = nil
                dismissedText = nil
                selection = TextSelection(insertionPoint: text.endIndex)
                #if os(macOS)
                    // As on appearing: opening a chat is for typing in it.
                    focused = true
                #endif
            }
            // The menu reads the gateway's list each time it opens.
            .onChange(of: slashQuery != nil) { _, open in if open { commands?.load() } }
            // Clicking or tapping the conversation closes the menus, like Escape; on iPhone it puts
            // the keyboard away too, as a swipe down the conversation does.
            .onChange(of: conversationTaps) {
                closeMenu()
                #if os(iOS)
                    focused = false
                #endif
            }
            .onChange(of: menuText) { _, text in
                highlighted = 0
                if text != dismissedText { dismissedText = nil }
            }
            // Ahead of anything typed since, so neither is lost.
            .onChange(of: unsent?.wrappedValue, initial: true) { _, unsent in
                guard let unsent else { return }
                replaceText(with: isEmpty ? unsent : unsent + "\n\n" + text)
                self.unsent?.wrappedValue = nil
                focused = true
            }
            // Replying, or adding words you selected, is for typing on: also a message already
            // quoted, which adds no chip (`QuoteAsk`).
            .onChange(of: quotes?.wrappedValue.count ?? 0) { old, new in
                if new > old { focused = true }
            }
            .onChange(of: quoteAsk.count) { focused = true }
            // Initial too: the box can be filled before the chat opens.
            .onChange(of: commands?.prefill, initial: true) { takePrefill() }
            // Left for the window you're at, which may come to the front after it was set.
            .onChange(of: appearsActive) { _, active in if active { takePrefill() } }
            .modifier(DraftEditorPresenter(open: $editorOpen, editor: { draftEditor }, close: closeEditor))
            .onAppear { seedLongDraft() }
            #if os(macOS)
                .focusedSceneValue(
                    \.openDraftEditor,
                    focused && !editorOpen
                        ? OpenDraftEditorCommand(open: { openEditor() }) : nil
                )
                .onKeyPress(keys: [KeyEquivalent("e")], phases: .down) { press in
                    guard press.modifiers.contains(.command), press.modifiers.contains(.option), focused,
                        !editorOpen
                    else { return .ignored }
                    openEditor()
                    return .handled
                }
            #endif
    }

    /// Takes the text Edit or Siri left for this chat's box: ahead of a draft,
    /// as an unsent message is; an edit starts from the message alone. A chat can be open in two
    /// Mac windows (`ChatWindow`), and only the box in the window you're at takes it, so an edit
    /// lands in the window you chose Edit in, and the text isn't added twice.
    private func takePrefill() {
        guard appearsActive, let prefill = commands?.prefill else { return }
        replaceText(with: isEmpty || editing?.wrappedValue == true ? prefill : prefill + "\n\n" + text)
        commands?.prefill = nil
        focused = true
    }

    #if os(iOS)
        /// ⌘. on a hardware keyboard.
        @ViewBuilder private var stopShortcut: some View {
            if isRunning {
                Button(stopLabel, action: stop)
                    .keyboardShortcut(".", modifiers: .command)
                    .opacity(0)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    #endif

    private var stack: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !menu.isEmpty {
                SuggestionMenu(
                    items: menu, highlighted: min(highlighted, menu.count - 1), highlight: { highlighted = $0 },
                    pick: pick)
            }
            VStack(alignment: .leading, spacing: 4) {
                if let quotes, !quotes.wrappedValue.isEmpty { QuoteChips(quotes: quotes).id(conversation) }
                if editing?.wrappedValue == true {
                    ReplyChip(
                        text: editingLabel ?? String(localized: "Editing your last message"),
                        cancelLabel: String(localized: "Stop editing")
                    ) {
                        // The box goes back to what you had typed before.
                        editing?.wrappedValue = false
                        selection = TextSelection(insertionPoint: text.endIndex)
                    }
                }
                if let attaching {
                    if !attaching.attachments.isEmpty || videos.isPreparing {
                        AttachmentChips(
                            attachments: attaching.$attachments, voiceNotes: voiceNotes, videos: videos,
                            putBack: { putBack($0, $1) })
                    }
                    attachmentNote
                }
                // At accessibility text sizes the text always gets the whole width.
                ComposerLayout(
                    expanded: expanded || dynamicTypeSize.isAccessibilitySize, expandsAbove: expandsAbove,
                    wrappedIndent: Self.expandedLeading - fieldLeading,
                    fillSpacing: barDraws ? DictationBar.fillSpacing : nil,
                    minTextWidth: lineDraws ? Theme.zoomed(DictationStatus.fieldRoom, for: dynamicTypeSize) : nil
                ) {
                    if let attaching, !voiceNotes.isRecording {
                        // `+` stays under ✕, unseen: a menu put back plays its own appearing.
                        ZStack {
                            attachButton(attaching)
                                .testFrame("attach")
                                .opacity(showsTakeRow ? 0 : 1)
                                .allowsHitTesting(!showsTakeRow)
                                .accessibilityHidden(showsTakeRow)
                            if showsTakeRow {
                                cancelButton
                                    .opacity(DictationBar.offersCancel(talking: fingerHold) ? 1 : 0)
                                    .allowsHitTesting(DictationBar.offersCancel(talking: fingerHold))
                                    .accessibilityHidden(!DictationBar.offersCancel(talking: fingerHold))
                            }
                        }
                        .modifier(DictationBar.Slot(row: rowKey))
                        .layoutValue(key: ComposerLayout.RoleKey.self, value: .leading)
                        if barDraws { fill(shifted: true) }
                    } else if showsTakeRow {
                        // ✕, then your voice, then Stop and Send.
                        cancelButton
                            .opacity(DictationBar.offersCancel(talking: fingerHold) ? 1 : 0)
                            .allowsHitTesting(DictationBar.offersCancel(talking: fingerHold))
                            .accessibilityHidden(!DictationBar.offersCancel(talking: fingerHold))
                            .modifier(DictationBar.Slot(row: rowKey))
                            .layoutValue(key: ComposerLayout.RoleKey.self, value: .leading)
                        if barDraws { fill(shifted: false) }
                    } else if voiceNotes.isRecording {
                        // ✕, then how long and how loud, then Stop.
                        VoiceNoteCancelButton(recorder: voiceNotes)
                            .layoutValue(key: ComposerLayout.RoleKey.self, value: .leading)
                        VoiceNoteLevels(recorder: voiceNotes)
                            .layoutValue(key: ComposerLayout.RoleKey.self, value: .fill)
                    } else if let attaching {
                        attachButton(attaching)
                            .layoutValue(key: ComposerLayout.RoleKey.self, value: .leading)
                    }
                    ZStack(alignment: .leading) {
                        field
                            .opacity(dictationBar && dictation.awaitsKeys ? 0 : 1)
                        // An unfocused field stays one line tall until it takes the keys. After
                        // Stop, this sizes the box to the draft's wrap with the keys still down.
                        if dictationBar, dictation.awaitsKeys {
                            Text(text)
                                .scaledFont(size: Self.fontSize)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.leading, fieldLeading)
                                .padding(.vertical, Self.fieldPadding)
                                .allowsHitTesting(false)
                                .accessibilityHidden(true)
                        }
                        // The Mac says "Preparing…" beside Stop (`DictationStatus`).
                        if showsTakeRow, showsBarCaption {
                            // Only ever in a take: it goes as the words come, never beside them.
                            // A hold's caption is there at once, with no fade, and wraps.
                            DictationHint(
                                preparing: barWords == .preparing,
                                hold: DictationBar.holdCaption(talking: fingerHold, slidAway: holdAway),
                                stopToEdit: barWords == .stopHint || stopHintLeaving,
                                oneLine: !dictationBar, leading: fieldLeading,
                                vertical: Self.fieldPadding,
                                fadesIn: dictationBar && !fingerHold ? barMotion : nil,
                                fadesOut: reduceMotion ? nil : .easeOut(duration: 0.2),
                                leaving: barWords == .stopHint && stopHintLeaving
                            )
                            .transition(.identity)
                        }
                    }
                    // Words first for VoiceOver, then ✕, your voice, Stop and Send.
                    .accessibilitySortPriority(showsTakeRow ? 2 : 0)
                    buttons
                        .modifier(DictationBar.Slot(row: rowKey))
                        .layoutValue(key: ComposerLayout.RoleKey.self, value: .trailing)
                }
                switch dictation.state {
                case .denied(let message):
                    DictationProblem(message: message, showsSettings: true, dismiss: dictation.dismissProblem)
                case .failed(let message):
                    // Goes at once with Try Again, as the row comes back.
                    DictationProblem(
                        message: message, showsSettings: false, retry: retryRecording,
                        dismiss: dictation.dismissProblem
                    )
                    .modifier(DictationBar.Slot(row: rowKey))
                default:
                    EmptyView()
                }
                if let problem = voiceNotes.problem {
                    DictationProblem(message: problem.message, showsSettings: problem.showsSettings) {
                        voiceNotes.problem = nil
                    }
                }
            }
            #if os(macOS)
                .padding(.leading, Theme.zoomed(Self.textLeading, for: dynamicTypeSize))
                .padding(.trailing, Theme.zoomed(Self.textLeading, for: dynamicTypeSize))
                .padding(.top, inset)
                .padding(.bottom, Theme.zoomed(Self.buttonBottom, for: dynamicTypeSize))
                .zoomedFrame(minHeight: Self.restHeight)
            #else
                .padding(inset)
            #endif
            #if os(iOS)
                // Anywhere in the box that isn't a button opens the keyboard, not just the line of
                // text: the field's padding and the box's edge took no taps. Buttons and chips
                // take their own taps first.
                .contentShape(RoundedRectangle(cornerRadius: cornerRadius))
                // While you dictate only the buttons act: the box has no tap of its own then.
                .gesture(TapGesture().onEnded { focused = true }, isEnabled: !barDraws)
            #endif
            // Mac: the tray, grown out of the box frame by frame (`Reveal`), so the room the chat
            // leaves for the box follows it, and clipped to it. Under Reduce Motion it comes whole,
            // and only fades. iPhone: its room comes and goes in one step, and only its look fades
            // (`TrayAbove`).
            #if os(macOS)
                .modifier(TrayAbove(tray: tray, grows: true, height: $trayHeight))
                .environment(\.trayPopUp, trayPopUp)
            #else
                .modifier(TrayAbove(tray: tray, grows: false, height: .constant(0)))
            #endif
            // Inside the box's glass: on iPhone an overlay after `glassEffect` is in the
            // accessibility tree and never drawn.
            .overlay(alignment: .topTrailing) {
                if expandShows {
                    DraftExpandButton(action: openEditor)
                        .offset(
                            x: DraftExpandButton.target / 2 - DraftExpandButton.fromTrailing,
                            y: DraftExpandButton.fromTop - DraftExpandButton.target / 2
                        )
                        .testFrame("expandDraft")
                }
            }
            #if os(macOS)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: cornerRadius))
                .overlay {
                    RoundedRectangle(cornerRadius: cornerRadius)
                    .strokeBorder(Theme.boxEdge, lineWidth: 1)
                    .allowsHitTesting(false)
                }
            #else
                .glassEffect(Self.glass, in: RoundedRectangle(cornerRadius: cornerRadius))
            #endif
            #if os(macOS)
                // The tray grows out of the box as the chat moves up for it; under Reduce Motion
                // it only fades, with its room in one step.
                .animation(
                    reduceMotion ? .easeInOut(duration: 0.15) : .smooth(duration: 0.25), value: tray != nil)
            #endif
            // The box's own tooltips go over its top, however tall it is, not over its text.
            .tooltipClearance(always: true)
            #if os(macOS)
                // The call's settings: right edge on the tray's, the body's bottom 8 pt above it.
                // The arrow hangs from the body into that gap, so the frame gap is the body's.
                .popUp(trayPopUp.content, gap: 8)
                .preference(key: TrayPopUpShown.self, value: trayPopUp.content != nil)
                .animation(.easeOut(duration: 0.12), value: trayPopUp.content != nil)
                .background(ViewProbe(box: boxView))
                .onChange(of: tray != nil) { _, coming in holdPointer(trayComing: coming) }
                .onKeyEvents(
                    [.leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown], enabled: pointerHold.isOn,
                    handle: heldPointer)
            #endif
        }
    }

    #if os(macOS)
        /// The tray is coming or going, and with it the box and the bars over it slide: a pointer
        /// left over them, such as on End, has one click dropped and shows no tooltip until the
        /// slide and a double-click's time are over (`PointerHold`). The box's own row stays where
        /// it is, so it isn't held. The frames are the ones from before the change.
        private func holdPointer(trayComing: Bool) {
            guard let view = (composerStack?.view ?? boxView.view), let window = view.window,
                let boxView = boxView.view
            else { return }
            let stack = window.convertToScreen(view.convert(view.bounds, to: nil))
            let box = window.convertToScreen(boxView.convert(boxView.bounds, to: nil))
            let rowTop = box.maxY - (trayComing ? 0 : trayHeight)
            // Coming, the bars rise by the tray: its last height, or its band and hairline at
            // this size before it has ever shown.
            let band = CallTray.bandHeight(for: dynamicTypeSize) + 1
            let top = stack.maxY + (trayComing ? max(trayHeight, band) : 0)
            let region = CGRect(x: stack.minX, y: rowTop, width: stack.width, height: max(top - rowTop, 0))
            let pointer = NSEvent.mouseLocation
            let until = Date.now.addingTimeInterval((reduceMotion ? 0.15 : 0.25) + NSEvent.doubleClickInterval)
            pointerHold.begin(pointer: pointer, region: region, until: until)
            if pointerHold.isOn { TooltipCenter.shared.holdStill(at: pointer, until: until) }
        }

        /// A click while the pointer is held: `true` keeps it from the app.
        private func heldPointer(_ event: NSEvent) -> Bool {
            let point = event.window.map { $0.convertPoint(toScreen: event.locationInWindow) } ?? NSEvent.mouseLocation
            switch event.type {
            case .leftMouseDown, .rightMouseDown:
                let plain =
                    event.type == .leftMouseDown
                    && event.modifierFlags.intersection([.command, .control, .option, .shift]).isEmpty
                guard pointerHold.press(at: point, plain: plain, now: .now) else { return false }
                keptPress = event
                return true
            case .leftMouseDragged:
                switch pointerHold.dragged(to: point) {
                case .notKept: return false
                case .held: return true
                case .replay:
                    // The press first, then the drags after this one: it starts as any drag would.
                    if let press = keptPress { NSApp.postEvent(press, atStart: true) }
                    keptPress = nil
                    return true
                }
            default:
                keptPress = nil
                return pointerHold.release()
            }
        }
    #endif

    /// The keys that send and queue, which Settings can change (`commandReturn`). Only while
    /// Return does that: in the box, with no suggestion to pick (an approval takes Return only
    /// while there's nothing to send, when Send isn't shown).
    private var sendShortcut: TipShortcut? {
        #if os(macOS)
            returnSends ? .send(commandReturn: commandReturn) : nil
        #else
            nil
        #endif
    }

    /// iPhone reads it as the label's text did: "(⌥Return)".
    private var queueShortcut: TipShortcut? {
        #if os(macOS)
            returnSends ? .queue(commandReturn: commandReturn) : nil
        #else
            .queue(commandReturn: false)
        #endif
    }

    private var returnSends: Bool { focused && menu.isEmpty && keysGoToApproval == nil }

    /// On the Mac tinted with the window's colour, chosen before `ComposerFloor` hid what scrolls
    /// under the box: plain, those words read on beside the placeholder as if typed.
    #if os(macOS)
        private static let glass = Glass.regular.tint(Theme.window.opacity(0.65))
    #else
        private static let glass = Glass.regular
    #endif

    /// The text the menus read. On iPhone a hardware Return can add its newline before the field
    /// submits; the menu ignores it so that Return still picks the highlighted row.
    private var menuText: String {
        var text = text
        while text.hasSuffix("\n") { text.removeLast() }
        return text
    }

    /// What's typed after a leading `/`, while it's still one word.
    private var slashQuery: String? {
        guard commands != nil else { return nil }
        return Self.slashWord(in: menuText)
    }

    /// The name typed after a `/` that starts the last word: at the start of the message it's a
    /// command or skill to run; later on, one named in your text, which goes as you wrote it (as
    /// in the official app). `nil` once a space ends the word, or for paths (`/usr/bin`).
    nonisolated static func slashWord(in text: String) -> String? {
        guard let word = text.split(omittingEmptySubsequences: false, whereSeparator: \.isWhitespace).last,
            word.hasPrefix("/")
        else { return nil }
        let name = word.dropFirst()
        guard name.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else { return nil }
        return String(name)
    }

    private var commandSuggestions: [SlashCommand] {
        guard let commands, let query = slashQuery else { return [] }
        let matches = commands.matching(query)
        // Typed in full: nothing left to pick.
        return matches.count == 1 && matches[0].name == "/" + query ? [] : matches
    }

    /// Puts the picked name in place of the `/word` being typed.
    private func complete(with command: SlashCommand) {
        let typed = (slashQuery?.count ?? 0) + 1
        replaceText(with: String(menuText.dropLast(typed)) + command.name + " ")
        focused = true
    }

    /// The `/` menu's matches, else the `@` menu's.
    private var menu: [Suggestion] {
        guard menuText != dismissedText else { return [] }
        if !commandSuggestions.isEmpty { return commandSuggestions.map(Suggestion.command) }
        return suggestions.map(Suggestion.mention)
    }

    /// Hides the menu until you type again.
    private func closeMenu() {
        if !menu.isEmpty { dismissedText = menuText }
    }

    private func pick(_ item: Suggestion) {
        switch item {
        case .command(let command): complete(with: command)
        case .mention(let mention): complete(with: mention)
        }
    }

    /// Up and Down move through the menu, wrapping at the ends; without a menu the keys move the cursor.
    private func moveHighlight(by step: Int) -> KeyPress.Result {
        guard !menu.isEmpty else { return .ignored }
        highlighted = (min(highlighted, menu.count - 1) + step + menu.count) % menu.count
        return .handled
    }

    /// The approval's keys, while there's nothing in the box for Return or a digit to send or
    /// change: no text, files, quotes, edit, menu, dictation or text being composed (an input
    /// method's Return or digit finishes the text). Not for a key typed elsewhere and moved here
    /// by `typingFocuses`: it was meant as text.
    private var keysGoToApproval: ApprovalKeys? {
        guard let approvalKeys, text.isEmpty, menu.isEmpty, editing?.wrappedValue != true,
            quotes?.wrappedValue.isEmpty != false, attaching?.attachments.isEmpty != false, !dictation.isActive,
            !voiceNotes.isRecording
        else { return nil }
        #if os(macOS)
            if input.isComposing || TypingFocus.justRedirected { return nil }
        #endif
        return approvalKeys
    }

    /// Caps Lock and the numeric keypad don't count as modifiers for an approval's keys.
    private static func bare(_ press: KeyPress) -> Bool {
        press.modifiers.subtracting([.capsLock, .numericPad]).isEmpty
    }

    #if os(macOS)
        /// Keypad Enter, or Fn-Return on a laptop, which arrives as Enter with Fn held.
        static func enter(_ press: KeyPress) -> Bool {
            press.modifiers.subtracting([.capsLock, .numericPad, .function]).isEmpty
        }
    #endif

    private func pickHighlighted() -> KeyPress.Result {
        guard !menu.isEmpty else { return .ignored }
        pick(menu[min(highlighted, menu.count - 1)])
        pickedAt = now()
        return .handled
    }

    @ViewBuilder private var fieldInput: some View {
        #if os(macOS)
            TextField(fieldPrompt, text: $text, selection: $selection, axis: .vertical)
                .textFieldStyle(.plain)
                .textInputTint(hidesCursor: transcribing || barDraws)
        #else
            TextField(
                "", text: $text, selection: $selection,
                prompt: Text(fieldPrompt).foregroundStyle(Theme.placeholderInk), axis: .vertical
            )
            .accessibilityLabel(Text(fieldPrompt.isEmpty ? placeholder : fieldPrompt))
            .textInputTint(hidesCursor: transcribing || barDraws)
        #endif
    }

    private var fieldPrompt: String {
        transcribing || dictation.isActive
            ? "" : quotes?.wrappedValue.isEmpty == false ? String(localized: "Reply") : placeholder
    }

    private var field: some View {
        fieldInput
            #if os(iOS)
                .textFieldStyle(.plain)
            #endif
            .scaledFont(size: Self.fontSize)
            // The bar's field has every line, shown from its end (`FieldWords`).
            .lineLimit(barDraws || dictation.awaitsKeys ? 1...1000 : 1...8)
            #if os(macOS)
                // Wrapping lines are 18 pt and Return lines 19, so the eight-line clip can show a
                // strip of a ninth wrapped line. Keep the clip eight whole lines of this field.
                .macMessageWholeLines()
            #endif
            // The Mac's take is ink, as after Stop. The bar draws its words over the field.
            .animation(nil) {
                $0.foregroundStyle(AnyShapeStyle(.foreground))
            }
            .modifier(
                DictationBar.FieldWords(
                    text: text, fontSize: Self.fontSize, on: barDraws, bar: dictationBar, runs: dictatedRuns,
                    reduceMotion: reduceMotion, fadesIn: barMotion)
            )
            .testFrame("field")
            // A take usually takes the field out of hit testing. A hold that started with the
            // keys up keeps it, through Sending too: letting go ends the finger first, and
            // without this iOS resigns first responder, the keys drop, and they come back after.
            .allowsHitTesting(!barDraws || keepsKeysDuringHold)
            // Where the words will land, in place of a row under the box; once Send is pressed, the
            // Mac's take says "Sending…" beside Stop instead.
            .overlay(alignment: .topLeading) {
                if transcribing, !barDraws, dictation.sending == nil {
                    TranscribingTail(text: text, fontSize: Self.fontSize).lineLimit(1...8)
                }
            }
            .focused($focused)
            // Menu completion wins over sending. A handled key can still trigger onSubmit on iOS.
            .onKeyPress(.return, phases: .down) { press in
                #if os(macOS)
                    guard !input.isComposing else { return .ignored }
                #endif
                if Self.bare(press), keysGoToApproval?.pickDefault() == true { return .handled }
                if !press.modifiers.contains(.shift), pickHighlighted() == .handled { return .handled }
                #if os(macOS)
                    if !press.modifiers.contains(.shift),
                        !commandReturn || press.modifiers.contains(.command)
                    {
                        submit(queueing: press.modifiers.contains(.option))
                    } else {
                        insertLineBreak()
                    }
                    // No `pickedAt` here: the Mac doesn't submit again for a handled key, and a second
                    // message sent at once must go.
                    return .handled
                #else
                    guard press.modifiers.contains(.shift) else { return .ignored }
                    insertLineBreak()
                    pickedAt = now()
                    return .handled
                #endif
            }
            .onKeyPress(characters: .decimalDigits, phases: .down) { press in
                guard Self.bare(press), let key = press.characters.first,
                    keysGoToApproval?.pick(key) == true
                else { return .ignored }
                return .handled
            }
            .onKeyPress(.downArrow) { moveHighlight(by: 1) }
            .onKeyPress(.upArrow) { moveHighlight(by: -1) }
            .onKeyPress(.tab) { pickHighlighted() }
            .onKeyPress(.escape) {
                guard !menu.isEmpty else { return .ignored }
                closeMenu()
                return .handled
            }
            #if os(macOS)
                // Keypad Enter used to submit through onSubmit. It isn't Return's approval shortcut.
                .onKeyPress(KeyEquivalent("\u{3}"), phases: .down) { press in
                    guard Self.enter(press), !input.isComposing else { return .ignored }
                    submit()
                    return .handled
                }
            #else
                // On Mac, onSubmit can fire after the same key commits the marked text.
                .onSubmit { submit() }
            #endif
            .padding(.leading, fieldLeading)
            #if os(macOS)
                // Clear of the scroll knob, and as far from the box's edge as the leading side.
                .padding(.trailing, expanded ? 8 : 0)
            #endif
            #if os(iOS)
                .padding(.trailing, expandShows ? DraftExpandButton.extraTrailing : 0)
            #endif
            .padding(.vertical, Self.fieldPadding)
            .onGeometryChange(for: CGFloat.self, of: \.size.height) {
                fieldHeight = $0; MotionWatch.box($0)
            }
            #if os(macOS)
                // One line of text is 26 pt tall here at actual size. Measured afresh for each
                // conversation: going from one wrapped draft to another changes nothing here.
                .background {
                    let oneLine = Theme.zoomed(32, for: dynamicTypeSize)
                    Color.clear
                    .onGeometryChange(for: Bool.self) {
                        $0.size.height > oneLine
                    } action: { isTall in
                        tallIn = isTall ? conversation : nil
                        wrapIfTall()
                    }
                    .id(conversation)
                }
                .fieldScrollKnob()
                .inlinePredictions()
            #else
                .phoneFieldScrollIndicator()
            #endif
    }

    #if os(macOS)
        /// Expands the box once its text takes more than a line, checked on each change of either
        /// the field's height or the text, as they come in either order: a paste, a drop or the
        /// Mac's own dictation grows the field before its text reaches `text`, and a draft the app
        /// puts in changes `text` before the field grows. Before layout settles the placeholder can
        /// measure taller, so an empty box doesn't count. It only ever sets `wrapped`, and only
        /// emptying the box clears it, so the wider field unwrapping the text can't close it again.
        private func wrapIfTall() {
            if tallIn == conversation, !text.isEmpty { wrapped = conversation }
        }
    #endif

    /// The mic, then Stop or Send (iPhone: the call button while the box is empty). The mic
    /// stays with text or files in the box: dictating adds to what's there. A call holds the
    /// microphone meanwhile.
    private var buttons: some View {
        HStack(spacing: 6) {
            if voiceNotes.isRecording {
                VoiceNoteStopButton(recorder: voiceNotes)
            } else {
                if lineDraws {
                    // Its own gap to Stop, so none is left once it gives way.
                    HStack(spacing: 0) {
                        DictationStatus(dictation: dictation).testFrame("status")
                        cornerMic
                    }
                } else {
                    cornerMic
                }
                sendButton
                    .opacity(DictationBar.offersSend(talking: fingerHold) ? 1 : 0)
                    .allowsHitTesting(DictationBar.offersSend(talking: fingerHold))
                    .accessibilityHidden(!DictationBar.offersSend(talking: fingerHold))
            }
        }
    }

    /// The mic, beside Send once there's something to send.
    @ViewBuilder private var cornerMic: some View {
        micButton
    }

    @ViewBuilder private var micButton: some View {
        if !inCall {
            MicButton(
                dictation: dictation, throughGateway: dictatesThroughGateway, talk: talk, talking: talking,
                sending: dictation.sending != nil,
                onHold: { holding, away in
                    fingerHold = holding
                    holdAway = away
                }, bar: dictationBar, oneLine: lineDraws, start: startDictation
            )
            // Drawn left, not given room: the group keeps its width, so nothing slides as a take ends.
            .offset(x: barDraws ? -DictationBar.stopShift : 0)
            .testFrame("mic")
        }
    }

    @ViewBuilder private var sendButton: some View {
        #if os(macOS)
            if stopsInCorner {
                // A chat: while a reply runs, Stop holds the corner, and what you'd send sits left
                // of it.
                HStack(spacing: 6) {
                    if isUploading {
                        uploadingSpinner
                    } else if inCall && !isRunning || !hasNothingToSay || hasAttachments || dictation.isActive {
                        submitButtons
                    }
                    if isRunning { macStop }
                }
            } else if isUploading {
                uploadingSpinner
            } else if isRunning, hasNothingToSay, !hasAttachments, !dictation.isActive {
                // A room: a plain Stop while the box is empty; with a draft, Send takes its place
                // and ⌘. still stops.
                RoundButton(
                    systemImage: "stop.fill", label: stopLabel, shortcut: .stop.spoken(), prominent: false, action: stop
                )
                .testFrame("boxStop")
            } else if !inCall, hasNothingToSay, !hasAttachments, !dictation.isActive {
                // The mic holds this spot while the box is empty.
            } else {
                submitButtons
            }
        #else
            if isUploading {
                uploadingSpinner
            } else if isRunning, hasNothingToSay, !hasAttachments, !dictation.isActive {
                // iPhone: the one thing to press while a reply runs, so in the Bot's colour.
                RoundButton(systemImage: "stop.fill", label: stopLabel, action: stop)
            } else if !inCall, hasNothingToSay, !hasAttachments, !dictation.isActive {
                // iPhone: in a chat, the call button holds the spot Send takes over once there's
                // something to send.
                if let startCall, !isRunning {
                    CallStartButton(action: startCall)
                        .testFrame("call")
                }
            } else {
                submitButtons
            }
        #endif
    }

    private var isUploading: Bool { attaching?.isUploading == true || voiceNotes.isSending }

    private var uploadingSpinner: some View {
        ProgressView()
            .controlSize(.small)
            .frame(width: buttonSize, height: buttonSize)
            .accessibilityLabel(Text("Uploading"))
    }

    #if os(macOS)
        /// The box's corner while a reply runs, with or without a draft: a filled disc in ink, the
        /// size of Send. The menu bar's ⌘. stops too (`stopReply`).
        private var macStop: some View {
            RoundButton(
                systemImage: "stop.fill", label: String(localized: "Stop"), help: stopLabel,
                shortcut: .stop.spoken(), prominent: false, fill: Theme.primary, ink: Theme.primaryInk,
                scale: 14, action: stop
            )
            .testFrame("boxStop")
        }
    #endif

    @ViewBuilder private var submitButtons: some View {
        // While you dictate Send stays: it stops and sends what you said (`sendOnceHeard`).
        // With files during a reply there's no steering: Queue is the one way they go.
        let queuesOnly = queue != nil && isRunning && hasAttachments && !pastesGoAsText
        HStack(spacing: 6) {
            if queue != nil {
                RoundButton(
                    systemImage: "text.line.last.and.arrowtriangle.forward",
                    label: String(localized: "Queue"),
                    help: dictation.isActive
                        ? String(localized: "Stops dictation, then queues your message for when this reply ends")
                        : String(localized: "Sends when this reply ends"),
                    shortcut: queueShortcut, prominent: queuesOnly, dimsWhenOff: true,
                    pressed: dictation.sending == true, spins: true, inTake: dictation.isActive
                ) { submit(queueing: true) }
                .disabled(!canSubmit && dictation.sending != true)
                .testFrame("queue")
            }
            if !queuesOnly {
                RoundButton(
                    systemImage: "arrow.up", label: String(localized: "Send"),
                    help: dictation.isActive ? String(localized: "Stops dictation and sends what you said") : nil,
                    shortcut: sendShortcut, dimsWhenOff: true, pressed: dictation.sending == false,
                    spins: true, inTake: dictation.isActive
                ) { submit() }
                .disabled(!canSubmit && dictation.sending != false)
                .testFrame("send")
            }
        }
    }

    private func attachButton(_ attaching: AttachmentSending) -> some View {
        AttachButton(
            add: { attaching.attachments.append(contentsOf: $0) }, voiceNote: recordVoiceNote,
            dictate: startDictation,
            addVideo: { name, load in videos.add(name: name, to: attaching.videoDestination, load: load) },
            fileLimit: attaching.fileLimit)
    }

    /// Turning the recording into words; not once they're in and only the keys are awaited.
    private var transcribing: Bool { dictation.state == .transcribing && !dictation.awaitsKeys }

    /// The one line under the box's attachments: a video or a dropped or pasted file that couldn't
    /// be added, videos being prepared, or files waiting for a reply to end. While a video's tile
    /// is in the box the line keeps its place, empty once they're ready, so the box doesn't jump as
    /// a video finishes.
    private var attachmentNote: some View {
        let note: AttachmentNote.Note? =
            if let problem = videos.problem {
                .problem(problem)
            } else if let notice = attaching?.notice {
                .problem(notice.text, shorter: Array(notice.variants.dropFirst()))
            } else if videos.isPreparing {
                .info(
                    videos.items.count == 1
                        ? String(localized: "Preparing the video. Send once it's ready.")
                        : String(localized: "Preparing the videos. Send once they're ready."))
            } else if isRunning, !pastesGoAsText, attaching?.attachments.isEmpty == false {
                // Files can't join a running reply: they wait in the queue with the message, or,
                // with no queue, for the reply to end.
                .info(
                    queue != nil
                        ? String(localized: "Queued with your message until the reply ends.")
                        : String(localized: "Files go when the reply ends. Stop it to send now."))
            } else {
                nil
            }
        let videoTiles = attaching?.attachments.contains { videos.ready[$0.id] != nil } == true
        let kept = videos.problem == nil ? attaching?.notice?.kept ?? [] : []
        return AttachmentNote(note: note, keepsPlace: videoTiles, kept: kept) {
            videos.problem = nil
            attaching?.notice = nil
        }
    }

    private var hasAttachments: Bool { attaching?.attachments.isEmpty == false || videos.isPreparing }

    /// `focusing`: the field takes the keyboard, to type on after the words. Push-to-talk doesn't:
    /// on iPhone the keys coming up would move the mic from under the finger holding it.
    private func startDictation(focusing: Bool) {
        let here = conversation
        dictatingIn = here
        if dictationBar {
            switch DictationBar.start(
                tapped: focusing, keyboardUp: keysUp, focused: focused, hardwareKeys: hardwareKeys)
            {
            case .withKeysDown:
                pendingTake.keysDownIn = here
                focused = false
            case .nowUnfocused:
                pendingTake.refocusesIn = here
                focused = false
                landsAtOnce()
                listen(in: here)
            case .now:
                landsAtOnce()
                listen(in: here)
            }
        } else {
            listen(in: here)
            if focusing { focused = true }
        }
    }

    /// The bar's take starts at once, in whatever animation it was asked in, as ✕ ends it: the box
    /// takes its tall shape in the frame its row changes, and the chat above with it. The box
    /// grows upward, and SwiftUI animates a view's place from its parent's top, so a view that
    /// came (the bars, the caption) or changed at once (`DictationBar.Slot`) stood at its new
    /// place under the old top and was drawn below the box until the growth caught up. Animations
    /// off, not just none: from the mic's tap, Core Animation cross-faded Stop in and slid it over
    /// from the mic's place. Only the caption fades in, in its own (`DictationHint.fadesIn`).
    private func listen(in here: Contact.ID) {
        if dictationBar {
            withTransaction(\.disablesAnimations, true) { startListening(in: here) }
        } else {
            startListening(in: here)
        }
    }

    /// A take counts when the Stop hint was shown in it.
    private func noteStopHintShown() {
        guard !countedStopHint else { return }
        countedStopHint = true
        stopHintTakes += 1
    }

    /// The Stop hint leaves over 0.2 s, or as a cut under Reduce Motion.
    private func leaveStopHint(wordsCame: Bool) {
        guard countedStopHint || barWords == .stopHint else { return }
        guard !stopHintGone else { return }
        if wordsCame || barWords == .stopHint {
            stopHintLeaving = true
            if reduceMotion {
                stopHintGone = true
            } else {
                Task { @MainActor in
                    try? await Task.sleep(for: .seconds(0.2))
                    stopHintGone = true
                }
            }
        }
    }

    private func startListening(in here: Contact.ID) {
        dictatedChunks = []
        countedStopHint = false
        stopHintLeaving = false
        stopHintGone = false
        inkNow = now()
        dictation.start(
            after: text, ears: gatewayEars, current: { text },
            update: { words in
                longPaste.expect(words)
                // Newest is what this write added, on-device and gateway alike: both land here.
                if dictation.isListening || dictation.state == .starting {
                    dictatedChunks = DictatedInk.chunks(
                        from: text, to: words, existing: dictatedChunks, at: now())
                    inkNow = now()
                }
                // The bar's box grows a line at a time, in one transaction with the conversation
                // above; not the words Send or ✕ end with, which go at once in the end's.
                if dictationBar, dictation.sending == nil, !dictation.endsAtOnce {
                    withAnimation(barMotion) { text = words }
                } else {
                    text = words
                }
                // The cursor follows the words, so you type on after them; the field would
                // otherwise keep wherever it was, often the first character.
                if dictatingIn == here { selection = TextSelection(insertionPoint: text.endIndex) }
            })
    }

    private func startDictation() { startDictation(focusing: true) }

    /// Push-to-talk: listen, then send what was heard once its last words are in. A failure stays
    /// under the box with the words, unsent; so does a message that can't go now.
    private var talk: MicButton.Talk {
        MicButton.Talk(
            begin: {
                #if os(iOS)
                    keysUpAtHold = keyboardUp
                    // The keys stay as they are: their move would take the mic from under the finger.
                    if keyboardUp { focused = true }
                #endif
                startDictation(focusing: false)
                talking = true
            },
            send: {
                guard talking else { return }
                // Let go: from here it's Send's wait (`dictation.sending`), which ends however the
                // recording does, failure included.
                talking = false
                sendOnceHeard()
            },
            cancel: cancelDictation)
    }

    /// Send while dictating, and push-to-talk let go: stops the recording, waits for its last words
    /// and sends the box with them, once. Nothing heard and nothing else to say sends nothing; a
    /// failure, or a message that can't go now, stays in the box, unsent.
    private func sendOnceHeard(queueing: Bool = false) {
        dictation.sendOnceHeard(queueing: queueing) { submit(queueing: $0) }
    }

    /// A take starting with the keys still: the box grows in one frame (`listen(in:)`), and the
    /// conversation lands with it, as on ✕. Only when it grows: the flag waits for a change of
    /// height. With the keys moving, the conversation glides with them instead.
    private func landsAtOnce() {
        #if os(iOS)
            if !expanded, !dynamicTypeSize.isAccessibilitySize { boxLanding?.atOnce = true }
        #endif
    }

    /// ✕: the recording goes, with its words, and nothing waiting on it sends.
    private func cancelDictation() {
        talking = false
        fingerHold = false
        holdAway = false
        #if os(iOS)
            boxLanding?.atOnce = true
            restoreKeyboardAfterHold()
        #endif
        dictation.cancel()
    }

    /// A recording the gateway couldn't transcribe, where a second try can work (`retriable`).
    private var retryRecording: DictationProblem.Retry? {
        guard dictation.keptRecording, dictation.retriable else { return nil }
        let dictation = dictation
        // The take's row comes back at once: animated, it slid down from the idle one's place.
        return DictationProblem.Retry(
            title: String(localized: "Try Again"), hint: String(localized: "Sends the recording to your gateway again")
        ) { withTransaction(\.disablesAnimations, true) { dictation.transcribeAgain() } }
    }

    /// ✕, in `+`'s place.
    private var cancelButton: some View {
        DictationCancelButton(dictation: dictation, cancel: cancelDictation, fill: lineDraws)
            .testFrame("cancel")
    }

    /// The bar's middle, between ✕ and Stop. `shifted`: clear of Stop drawn left (rooms aren't, as on `main`).
    private func fill(shifted: Bool) -> some View {
        DictationFill(dictation: dictation)
            .padding(.trailing, shifted ? DictationBar.stopShift : 0)
            .testFrame("fill")
            .modifier(DictationBar.Slot(row: rowKey))
            .layoutValue(key: ComposerLayout.RoleKey.self, value: .fill)
    }

    private var dictatesThroughGateway: Bool {
        #if DEBUG
            if dictationFake != nil { return true }
        #endif
        return dictationEngine == DictationSettings.gateway && transcriber != nil
    }

    /// What gateway dictation hears with, when it's chosen.
    private var gatewayEars: (any GatewayEars)? {
        #if DEBUG
            if let dictationFake { return dictationFake.ears() }
        #endif
        guard dictatesThroughGateway, let transcriber else { return nil }
        return GatewayMicrophone(transcriber: transcriber, profile: transcriptionProfile)
    }

    private var isEmpty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    /// No words of yours, in the box or under a quote: answers to quotes send on their own.
    private var hasNothingToSay: Bool { isEmpty && quotes?.wrappedValue.hasReplies != true }

    /// New text for the box with the cursor after it, so you type on where the pick or prefill
    /// ended (the field would otherwise keep the old cursor, mid-word).
    private func replaceText(with new: String) {
        longPaste.expect(new)
        text = new
        selection = TextSelection(insertionPoint: text.endIndex)
    }

    private func insertLineBreak() {
        guard case .selection(let range) = selection?.indices else {
            text += "\n"
            return
        }
        let cursor = text.insertLineBreak(replacing: range)
        selection = TextSelection(insertionPoint: cursor)
    }

    private var canSubmit: Bool {
        if dictation.sending != nil || voiceNotes.isSending || videos.isPreparing { return false }
        if pastesGoAsText { return canSend }
        if let attaching, !attaching.attachments.isEmpty { return attaching.canSend }
        // While you dictate an empty box can send: the words are coming.
        return canSend && (!hasNothingToSay || dictation.isActive)
    }

    /// `queueing`: the message waits for the running reply to end, where there's a queue.
    private func submit(queueing: Bool = false) {
        // Return with a menu open picks its row. On iPhone the field submits for the same press
        // after the key handler picked, which must not send the command you just picked.
        if let pickedAt, now().timeIntervalSince(pickedAt) < 0.3 {
            self.pickedAt = nil
            return
        }
        if pickHighlighted() == .handled { return }
        // Return while a voice note records stops it; it then waits in the box with the rest.
        if voiceNotes.isRecording {
            voiceNotes.finish()
            return
        }
        guard canSubmit else { return }
        // Send while dictating sends what you said, once its last words are in. On-device words
        // already in the box go at once, as before: its last words can take up to `settleLimit`.
        if dictation.isActive, dictation.throughGateway || !dictation.heardWords || !dictation.isListening {
            return sendOnceHeard(queueing: queueing)
        }
        // Sending ends dictation, and the recognizer's final words, which come after, stay out:
        // they'd put the message back in the box.
        dictation.stop(keepingLateWords: false)
        let quoted = quotes?.wrappedValue ?? []
        if let attaching, pastesGoAsText, editing?.wrappedValue != true {
            // Long pastes that can't go as files now go as text: to wait offline, or to steer.
            let pastes = attaching.attachments
            attaching.attachments = []
            longPaste.forgetUndo()
            longPaste.expect("")
            let message = PastedText.inline(quoted.message(text), pastes)
            text = ""
            if queueing, let queue { queue(message) } else { send(message) }
            quotes?.wrappedValue = []
            putKeyboardAway()
            return
        }
        if let attaching, !attaching.attachments.isEmpty, editing?.wrappedValue != true {
            // Text and files leave together once every file is up; a failure keeps both here.
            let draft = text
            let files = attaching.attachments
            putKeyboardAway()
            Task {
                // Notes on marked-up pictures go as text: the Bot reads them with the numbered pins. A
                // voice note's words go after them, once the Bot's speech-to-text has them.
                let noted = PictureNotes.message(quoted.message(draft), with: files)
                guard await attaching.send(await voiceNotes.message(noted, with: files), files) else { return }
                if text == draft { text = "" }
                // Quotes added while the files went up wait for the next message.
                quotes?.wrappedValue.removeAll(where: quoted.contains)
                attaching.attachments.removeAll { sent in files.contains { $0.id == sent.id } }
            }
            return
        }
        // Emptied before it goes: sending an edit ends it, and the box is then your draft's again.
        let message = quoted.message(text)
        text = ""
        if queueing, let queue { queue(message) } else { send(message) }
        quotes?.wrappedValue = []
        putKeyboardAway()
    }

    // MARK: Long pastes and voice notes

    /// What the box shows: text arriving with a new one, or with an edit, isn't a paste.
    private var pasteOwner: String { "\(conversation) \(editing?.wrappedValue == true)" }

    /// A long paste goes in as a file, and the box goes back to what it was (`LongPaste`).
    private func pasteChanged(from old: String, to new: String) {
        guard let attaching,
            let pasted = longPaste.changed(
                from: old, to: new, owner: pasteOwner,
                // An edit sends text alone, so a paste into one stays in it.
                typing: focused && !dictation.isActive && !transcribing && editing?.wrappedValue != true)
        else { return }
        attaching.attachments.append(pasted.attachment)
        text = pasted.restore
        selection = TextSelection(
            insertionPoint: text.index(text.startIndex, offsetBy: min(pasted.cursor, text.count)))
        AccessibilityNotification.Announcement(
            String(localized: "Long paste added as a file. Command-Z puts it back.")
        ).post()
    }

    /// ⌘Z right after a long paste: the text goes back in the box, and the file goes.
    private func undoPaste() -> Bool {
        guard let attaching, let undo = longPaste.takeUndo(text: text, attachments: attaching.attachments) else {
            return false
        }
        attaching.attachments.removeAll { $0.id == undo.attachmentID }
        text = undo.after
        selection = TextSelection(insertionPoint: text.endIndex)
        return true
    }

    /// The pasted text, as it may now read, back in the message after what's there.
    private func putBack(_ attachment: Attachment, _ words: String) {
        attaching?.attachments.removeAll { $0.id == attachment.id }
        longPaste.forgetUndo()
        replaceText(with: isEmpty ? words : text + (text.hasSuffix("\n") ? "" : "\n") + words)
        focused = true
    }

    /// Only long pastes wait in the box, and files can't go now (offline, or a reply running):
    /// they go as their text, which can wait in the outbox or steer the reply.
    private var pastesGoAsText: Bool {
        guard let attaching, !attaching.attachments.isEmpty,
            attaching.attachments.allSatisfy({ PastedText.isPasted($0.name) })
        else { return false }
        return isRunning || !attaching.canSend
    }

    /// The + menu's Record Voice Note, where a note can go: in a chat, with no call, dictation,
    /// edit or note already in the box.
    private var recordVoiceNote: (() -> Void)? {
        guard let attaching, attaching.takesVoiceNotes, !inCall, !dictation.isActive, editing?.wrappedValue != true,
            !VoiceNoteRecorder.hasNote(attaching.attachments)
        else { return nil }
        return {
            voiceNotes.start(transcriber: transcriber, profile: transcriptionProfile) {
                attaching.attachments.append(contentsOf: $0)
            }
        }
    }

    /// iPhone: sending puts the keyboard away, so the chat has the screen for your message and
    /// the reply. A hardware keyboard raises no keys and keeps the cursor, to type the next one.
    private func putKeyboardAway() {
        #if os(iOS)
            // A hold leaves the keys as they were: putting them away, then bringing them back,
            // was the jump after send.
            if keysUpAtHold != nil {
                restoreKeyboardAfterHold()
                return
            }
            if keyboardUp { focused = false }
        #endif
    }

    #if os(iOS)
        /// After a hold, the keys as they were when it started.
        private func restoreKeyboardAfterHold() {
            guard let wasUp = keysUpAtHold else { return }
            keysUpAtHold = nil
            fingerHold = false
            holdAway = false
            // Already as they were: setting focus again would bounce the keyboard.
            let want = DictationBar.keyboardUpAfterHold(wasUp: wasUp)
            if focused != want { focused = want }
        }
    #endif

    /// The word being typed, when it starts with `@`.
    private var mentionQuery: String? {
        guard !mentions.isEmpty, let last = menuText.split(separator: " ", omittingEmptySubsequences: false).last,
            last.hasPrefix("@")
        else { return nil }
        return String(last.dropFirst()).lowercased()
    }

    private var suggestions: [Mention] {
        guard let query = mentionQuery else { return [] }
        if query.isEmpty { return mentions }
        return mentions.filter { $0.id.lowercased().hasPrefix(query) || $0.name.lowercased().hasPrefix(query) }
    }

    private func complete(with mention: Mention) {
        var words = menuText.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        if words.isEmpty { words = [""] }
        words[words.count - 1] = "@\(mention.id)"
        replaceText(with: words.joined(separator: " ") + " ")
        focused = true
    }

    /// Five laid-out lines, not while a take or a call has the box.
    private var expandShows: Bool {
        let line: CGFloat = {
            #if os(iOS)
                21.47
            #else
                19
            #endif
        }()
        let laid = DraftExpand.lines(fieldHeight: fieldHeight, lineHeight: line)
        // Hard breaks count even before the field has been measured; wrapping still raises `laid`.
        let hard = text.split(separator: "\n", omittingEmptySubsequences: false).count
        let lines = max(laid, hard)
        let taking = dictation.isActive || voiceNotes.isRecording || inCall || talking
        return DraftExpand.shows(lines: lines, taking: taking) && !text.isEmpty
    }

    private func openEditor() {
        guard !editorOpen else { return }
        #if os(macOS)
            DraftEditorCaret.last = nil
        #endif
        editorOpen = true
        Diagnostics.note("draft.editor", "state=open")
        focused = false
    }

    private func closeEditor() {
        // Focusing the box selects its whole draft. Put the caret back where the editor left it,
        // with any selection collapsed to its end, and scroll so that caret is on screen.
        #if os(macOS)
            let panelCaret = DraftEditorCaret.last ?? editorCaret()
            let window = input.window
        #else
            let panelCaret = phoneEditorCaret()
        #endif
        // An offset, not an index: the draft can change before the restore finishes.
        let closed = text
        let caret = DraftCaret.closeOffset(panelCaret: panelCaret, selection: selection, in: text)
        editorOpen = false
        Diagnostics.note("draft.editor", "state=close")
        focused = true
        selection = DraftCaret.selection(utf16: caret, in: text)
        Task { @MainActor in
            // AppKit selects the whole draft as the box takes focus, and can do it after the
            // first turn. Keep the caret until that selection has landed. A send or a key that
            // changed the draft has moved on: that caret is theirs.
            for _ in 0..<12 {
                guard text == closed else { return }
                selection = DraftCaret.selection(utf16: caret, in: text)
                #if os(macOS)
                    restoreBoxCaret(caret, in: window)
                #else
                    restorePhoneCaret(caret)
                #endif
                try? await Task.sleep(for: .milliseconds(15))
            }
        }
    }

    #if os(macOS)
        /// The editor panel's caret, before the panel closes.
        private func editorCaret() -> NSRange? {
            // SwiftUI's TextEditor edits in the field editor. A click on Close or the scrim
            // moves focus first, and the cover has already kept that range.
            for child in input.window?.childWindows ?? [] {
                if let editor = child.firstResponder as? NSTextView, editor.isFieldEditor {
                    return editor.selectedRange()
                }
            }
            return DraftEditorCaret.last
        }

        private func restoreBoxCaret(_ caret: Int, in window: NSWindow?) {
            let window = window ?? input.window ?? NSApp.keyWindow
            window?.makeKey()
            guard let editor = window?.firstResponder as? NSTextView, editor.isFieldEditor else { return }
            let at = DraftCaret.clamp(caret, in: editor.string)
            editor.setSelectedRange(NSRange(location: at, length: 0))
            editor.scrollRangeToVisible(NSRange(location: at, length: 0))
        }
    #else
        private func restorePhoneCaret(_ caret: Int) {
            guard let editor = phoneField() else { return }
            let at = DraftCaret.clamp(caret, in: editor.text ?? "")
            editor.selectedRange = NSRange(location: at, length: 0)
            editor.scrollRangeToVisible(editor.selectedRange)
        }

        /// The sheet's caret, before it closes.
        private func phoneEditorCaret() -> NSRange? {
            phoneField()?.selectedRange
        }

        private func phoneField() -> UITextView? {
            for scene in UIApplication.shared.connectedScenes {
                guard let windows = (scene as? UIWindowScene)?.windows else { continue }
                for window in windows {
                    if let found = Self.phoneText(in: window), found.isFirstResponder, found.text == text {
                        return found
                    }
                }
            }
            return nil
        }

        private static func phoneText(in view: UIView) -> UITextView? {
            if let text = view as? UITextView { return text }
            for child in view.subviews {
                if let found = phoneText(in: child) { return found }
            }
            return nil
        }
    #endif

    private func sendFromEditor(queueing: Bool = false) {
        guard canSubmit else { return }
        submit(queueing: queueing)
        closeEditor()
    }

    private var draftEditor: DraftEditor {
        DraftEditor(
            text: $text, selection: $selection, attaching: attaching, voiceNotes: voiceNotes, videos: videos,
            dictation: dictation,
            talk: MicButton.Talk(
                begin: { talk.begin() },
                send: {
                    talk.send()
                    closeEditor()
                }, cancel: { talk.cancel() }),
            talking: talking, inCall: inCall, dictationBar: dictationBar,
            isRunning: isRunning, canSubmit: canSubmit, queue: queue, hasAttachments: hasAttachments,
            startDictation: startDictation,
            send: { sendFromEditor() },
            queueSend: { sendFromEditor(queueing: true) },
            close: closeEditor,
            attach: {
                if let attaching {
                    AnyView(attachButton(attaching))
                } else {
                    AnyView(EmptyView())
                }
            })
    }

    /// Debug demo: a 14-line draft, optionally files, optionally the editor already open.
    private func seedLongDraft() {
        #if DEBUG
            guard !longDraftSeeded, let mode = LongDraftDemo.mode else { return }
            longDraftSeeded = true
            if text.isEmpty { text = LongDraftDemo.text }
            if mode == .files, let attaching, attaching.attachments.isEmpty {
                attaching.attachments.append(contentsOf: LongDraftDemo.images)
            }
            focused = true
            if mode == .editor { editorOpen = true }
        #endif
    }
}

/// iPhone: a large sheet. Mac: a panel over the window.
private struct DraftEditorPresenter: ViewModifier {
    @Binding var open: Bool
    let editor: () -> DraftEditor
    let close: () -> Void

    func body(content: Content) -> some View {
        #if os(iOS)
            content.sheet(isPresented: $open, onDismiss: close) {
                editor()
            }
        #else
            content.background {
                let made = editor()
                DraftEditorPortal(shown: open, stamp: DraftEditorStamp(made)) {
                    DraftEditorMacCover(editor: made, close: close)
                }
            }
        #endif
    }
}

/// Mac: File › Open in Editor, ⌥⌘E, while the message box has focus.
struct OpenDraftEditorCommand {
    let open: () -> Void
}

/// Send, in the Bot's colour, and Stop, in plain glass.
private struct RoundButton: View {
    let systemImage: String
    let label: String
    var help: String?
    var shortcut: TipShortcut?
    var prominent = true
    /// Send and Queue: off, dimmed like the plain buttons' off state (`BareButtonStyle`). Off, the
    /// system draws prominent glass grey, and in dark a white arrow on grey still reads as on.
    var dimsWhenOff = false
    /// Pressed while dictating: held down until the words are in and it sends, and not again.
    var pressed = false
    /// Pressed, a spinner takes the arrow's place rather than the button being held down: the
    /// iPhone's dictation bar.
    var spins = false
    /// A take is running: Send and Queue come and go at once (`TakeSwap`), not with `main`'s fade.
    var inTake = false
    /// The circle and symbol in colours of their own: the Mac's Stop, ink with a square in the
    /// pane's colour.
    var fill: Color?
    var ink: Color?
    var scale: CGFloat = 12
    let action: () -> Void
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            ComposerGlyph(
                systemImage: systemImage, scale: scale, weight: .bold, prominent: prominent,
                spinning: pressed && spins, ink: ink)
        }
        .composerGlass(prominent: prominent, fill: fill)
        // The bar's Send and its spinner are two buttons: the glass style would fade one into the other.
        .modifier(SpinSwap(on: spins, spinning: pressed && spins, inTake: inTake))
        .opacity(prominent && dimsWhenOff && !isEnabled ? 0.4 : 1)
        .scaleEffect(pressed && !spins ? 0.86 : 1)
        // The bar's Send turns into its spinner at once.
        .animation(spins ? nil : .snappy(duration: 0.15), value: pressed)
        .allowsHitTesting(!pressed)
        .accessibilityValue(pressed ? Text("Sending once transcribed") : Text(verbatim: ""))
        .accessibilityLabel(Text(label))
        .tip(label, shortcut: shortcut, hint: false)
        .accessibilityHint(Text(verbatim: TipShortcut.said(help ?? label, shortcut)))
    }
}

/// `RoundButton`'s arrow and spinner as two views; off (the Mac, a reply's Stop), as on `main`.
private struct SpinSwap: ViewModifier {
    let on: Bool
    let spinning: Bool
    let inTake: Bool

    func body(content: Content) -> some View {
        if on { content.id(spinning).modifier(TakeSwap(inTake: inTake)) } else { content }
    }
}

extension View {
    /// Debug builds: where this control is, for a test that asks (`TestFrame`).
    func testFrame(_ name: String) -> some View {
        #if DEBUG
            modifier(TestFrame(name: name))
        #else
            self
        #endif
    }
}

/// The call tray over the box's row, inside its glass (`MessageBox.tray`). It `grows` out of the
/// box on the Mac (`RevealSlot`). On iPhone its room comes in one step, as the chat's own resize
/// glide carries the conversation: grown a frame at a time, the chat at its end jumped down and
/// back up to 15 pt on single frames (#256, iOS 27 Simulator). It fades in where it will stay,
/// and goes at once with its room, so it never shows outside the box.
struct TrayAbove<Tray: View>: ViewModifier {
    let tray: Tray?
    let grows: Bool
    @Binding var height: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        VStack(spacing: 0) {
            if grows {
                RevealSlot(shows: tray != nil) { band }
            } else if tray != nil {
                band.transition(
                    .asymmetric(
                        insertion: reduceMotion ? .identity : .opacity.animation(.easeOut(duration: 0.2)),
                        removal: .identity))
            }
            content
        }
    }

    @ViewBuilder private var band: some View {
        if let tray {
            VStack(spacing: 0) {
                tray
                Hairline()
            }
            .onGeometryChange(for: CGFloat.self, of: \.size.height) { height = $0 }
        }
    }
}
