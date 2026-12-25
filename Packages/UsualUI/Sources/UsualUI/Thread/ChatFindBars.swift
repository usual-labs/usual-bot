import HermesKit
import SwiftUI

extension View {
    /// Find, the pinned bar, the way back from a quote and the Mac's rail, for a chat or room's
    /// pane. `items` reads the conversation as it is now; `hasAll` says whether that's all of it.
    func chatFinding(
        _ finder: ChatFinder, chat: Contact.ID, isRoom: Bool, items: @escaping () -> [TranscriptItem],
        hasAll: @escaping () -> Bool
    ) -> some View {
        modifier(ChatFinding(finder: finder, chat: chat, isRoom: isRoom, items: items, hasAll: hasAll))
    }
}

private struct ChatFinding: ViewModifier {
    let finder: ChatFinder
    let chat: Contact.ID
    let isRoom: Bool
    let items: () -> [TranscriptItem]
    let hasAll: () -> Bool
    /// Changes what a routine draws, so what Find counts (`FindText.Drawing`).
    @AppStorage(AppPreferences.showRoutineResultsKey) private var routinesShown = true

    func body(content: Content) -> some View {
        // Not observed: the finder asks when it finds or jumps.
        finder.items = items
        return content
            #if os(macOS)
                .overlay(alignment: .trailing) { ChatRailSlot(finder: finder, items: items, hasAll: hasAll) }
            #endif
            .environment(\.chatFinder, finder)
            .paneBar(edge: .top) {
                ChatFindingBars(finder: finder, chat: chat, isRoom: isRoom, items: items, hasAll: hasAll)
            }
            .onChange(of: chat, initial: true) { finder.show(chat) }
            .onChange(of: routinesShown) { finder.itemsChanged() }
            #if os(macOS)
                // Reads nothing that changes, so the menu bar isn't built again as you type.
                .focusedSceneValue(
                    \.chatFind,
                    ChatFindCommand(
                        find: finder.open, step: finder.step(by:), yours: { finder.stepYours(by: $0) }))
            #else
                .sheet(isPresented: Binding(get: { finder.showsOutline }, set: { finder.showsOutline = $0 })) {
                    ChatOutlineSheet(finder: finder, items: items(), hasAll: hasAll())
                }
            #endif
    }
}

/// What sits under the chat's name: the find bar, the way back from a quote, a note that a jump
/// couldn't happen, and the pinned messages. Its own view, so what it reads redraws only it.
private struct ChatFindingBars: View {
    let finder: ChatFinder
    let chat: Contact.ID
    let isRoom: Bool
    let items: () -> [TranscriptItem]
    let hasAll: () -> Bool
    @Environment(\.drafts) private var drafts
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let count = items().count
        let pins = drafts?[pins: chat] ?? []
        VStack(spacing: 6) {
            if finder.isFinding {
                FindBar(finder: finder, isRoom: isRoom, partial: !hasAll())
                    .transition(.opacity)
            }
            if finder.back != nil {
                BackFromQuote(finder: finder).transition(.opacity)
            }
            if let notice = finder.notice {
                Text(notice)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .glassEffect(.regular, in: Capsule())
                    .transition(.opacity)
            }
            if !pins.isEmpty {
                PinnedBar(finder: finder, pins: pins) { pin in
                    drafts?[pins: chat].removeAll { $0 == pin }
                    AccessibilityNotification.Announcement(String(localized: "Unpinned")).post()
                }
                .transition(.opacity)
            }
        }
        .zoomedFrame(maxWidth: 560)
        .padding(.horizontal, ThreadPane.composerMargin)
        .padding(.top, finder.isFinding || finder.back != nil || finder.notice != nil || !pins.isEmpty ? 6 : 0)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: finder.isFinding)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: finder.back)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: finder.notice)
        .onChange(of: count) { finder.itemsChanged() }
        .onChange(of: pins.count) { finder.pinShown = 0 }
    }
}

/// Find in the open chat: the words, how many messages hold them, and the way through them.
/// Return or ⌘G goes further back, ⇧Return or ⇧⌘G forward; Escape or Done closes it.
private struct FindBar: View {
    @Bindable var finder: ChatFinder
    let isRoom: Bool
    /// The chat isn't all loaded, so Find can't reach all of it.
    let partial: Bool
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField(
                    title, text: $finder.query,
                    prompt: findPrompt
                )
                // The prompt's colour is ignored, and the system placeholder is too faint.
                // The empty field draws the same words itself. The Mac keeps the prompt's
                // words, which Find's tests and VoiceOver read.
                .overlay(alignment: .leading) {
                    if finder.query.isEmpty {
                        Text(title)
                            .foregroundStyle(Theme.placeholderInk)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                            .accessibilityElement(children: .ignore)
                    }
                }
                #if os(iOS)
                    .accessibilityLabel(Text(title))
                #else
                    .placeholderInk(
                        isRoom ? String(localized: "Find in this room") : String(localized: "Find in this chat"))
                #endif
                .textFieldStyle(.plain)
                .textInputTint()
                .autocorrectionDisabled()
                #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .submitLabel(.search)
                #endif
                .focused($focused)
                .onSubmit { finder.step(by: 1) }
                .onKeyPress(.return, phases: .down) { press in
                    guard press.modifiers.contains(.shift) else { return .ignored }
                    finder.step(by: -1)
                    return .handled
                }
                .onKeyPress(.escape) {
                    finder.close()
                    return .handled
                }
                .accessibilityValue(Text(finder.countText))
                Text(finder.countText)
                    .scaledFont(size: 12)
                    .monospacedDigit()
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                    .fixedSize()
                    .accessibilityHidden(true)
                // ⌘G and ⇧⌘G are Find Next and Find Previous in the menu bar, which step the same way.
                stepButton("chevron.up", String(localized: "Earlier Match"), shortcut: TipShortcut("g"), by: 1)
                stepButton(
                    "chevron.down", String(localized: "Later Match"),
                    shortcut: TipShortcut("g", modifiers: [.command, .shift]), by: -1)
                Button("Done") { finder.close() }
                    .buttonStyle(.clickable(.borderless))
                    .scaledFont(size: 13, weight: .medium)
                    .padding(.leading, 4)
            }
            .scaledFont(size: 13)
            .padding(.leading, 12)
            .padding(.trailing, 10)
            .zoomedFrame(height: 34)
            #if os(iOS)
                // Solid under the glass: the message scrolling behind showed through the words.
                .background(Theme.bubble, in: Capsule())
            #endif
            .glassBehind(in: Capsule())
            if partial {
                Text("Finds only the messages loaded on this device.")
                    .scaledFont(size: 11.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .onChange(of: finder.query) { finder.queryChanged() }
        .onChange(of: finder.focusRequests, initial: true) { focused = true }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(title))
    }

    private var title: LocalizedStringKey { isRoom ? "Find in this room" : "Find in this chat" }

    private var findPrompt: Text {
        #if os(iOS)
            Text(verbatim: "")
        #else
            Text(title).foregroundColor(Theme.placeholderInk)
        #endif
    }

    private func stepButton(_ symbol: String, _ label: String, shortcut: TipShortcut, by step: Int) -> some View {
        Button {
            finder.step(by: step)
        } label: {
            Image(systemName: symbol)
                .zoomedFont(size: 12, weight: .semibold)
                .zoomedFrame(width: 26, height: 26)
                .contentShape(Rectangle())
                .touchTarget(width: 26, height: 26)
        }
        .buttonStyle(.clickable(.borderless))
        .foregroundStyle(Theme.ink)
        .disabled(finder.matches.isEmpty)
        .tip(label, shortcut: shortcut)
        .accessibilityLabel(Text(label))
    }
}

/// After following a quote: back to your message that quoted it, or × to stay.
private struct BackFromQuote: View {
    let finder: ChatFinder

    var body: some View {
        HStack(spacing: 0) {
            Button(action: finder.goBack) {
                Label(finder.backLabel, systemImage: "arrow.uturn.down")
                    .scaledFont(size: 12.5, weight: .medium)
                    .padding(.leading, 12)
                    .padding(.trailing, 4)
                    .zoomedFrame(height: 30)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            Button(action: finder.dropBack) {
                Image(systemName: "xmark")
                    .zoomedFont(size: 9, weight: .bold)
                    .padding(.horizontal, 9)
                    .zoomedFrame(height: 30)
                    .contentShape(Rectangle())
                    .touchTarget(width: 26, height: 30)
            }
            .buttonStyle(.clickable)
            .macTip("Stay here", hint: false)
            .accessibilityLabel(Text("Stay here"))
        }
        .foregroundStyle(Theme.ink)
        .glassEffect(.regular.interactive(), in: Capsule())
        .accessibilityElement(children: .contain)
    }
}

/// The messages you pinned in this chat, one at a time, the last pinned first. A click shows it
/// and moves on to the next, so clicking again goes through them all; the pin unpins the one shown.
private struct PinnedBar: View {
    let finder: ChatFinder
    /// In the order they were pinned.
    let pins: [PinnedMessage]
    let unpin: (PinnedMessage) -> Void

    var body: some View {
        let order = Array(pins.reversed())
        let index = min(finder.pinShown, order.count - 1)
        let pin = order[index]
        HStack(spacing: 6) {
            Button {
                finder.go(to: pin)
                finder.pinShown = (index + 1) % order.count
            } label: {
                HStack(spacing: 10) {
                    Image(systemName: "pin.fill")
                        .zoomedFont(size: 11, weight: .semibold)
                        .foregroundStyle(Theme.foundBorder)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(order.count > 1 ? "Pinned \(index + 1) of \(order.count)" : "Pinned")
                            .scaledFont(size: 11, weight: .semibold)
                            .foregroundStyle(Theme.secondaryInk)
                        Text(verbatim: "\(pin.author): \(pin.excerpt)")
                            .scaledFont(size: 12.5)
                            .foregroundStyle(Theme.ink)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .accessibilityHint(
                order.count > 1 ? Text("Shows it, then the next pin") : Text("Shows it in the chat"))
            Button {
                unpin(pin)
            } label: {
                Image(systemName: "pin.slash")
                    .zoomedFont(size: 11, weight: .medium)
                    .zoomedFrame(width: 26, height: 26)
                    .contentShape(Rectangle())
                    .touchTarget(width: 26, height: 26)
            }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.secondaryInk)
            .tip("Unpin")
            .accessibilityLabel(Text("Unpin"))
        }
        .padding(.leading, 12)
        .padding(.trailing, 6)
        .padding(.vertical, 5)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

#if os(macOS)
    /// The open chat's or room's Find and jumps, for the menu bar.
    struct ChatFindCommand {
        let find: () -> Void
        /// The next match further back (1) or forward (-1).
        let step: (Int) -> Void
        /// Your previous (-1) or next (1) message.
        let yours: (Int) -> Void
    }

    extension FocusedValues {
        @Entry var chatFind: ChatFindCommand?
    }

    /// Keys a menu item takes that text being typed needs: ⌥↑ and ⌥↓ move through a draft's
    /// paragraphs, and go through your messages only while there's no draft to move through.
    @MainActor enum TypedKeys {
        /// Hands the key being pressed to the text with the keyboard, when there is some; `false`
        /// when the menu item should do its own thing.
        static func passToText() -> Bool {
            // Editable only: a message's words are a selectable text view too, and take focus when clicked.
            guard let text = NSApp.keyWindow?.firstResponder as? NSTextView, text.isEditable,
                !text.string.isEmpty, let event = NSApp.currentEvent, event.type == .keyDown
            else { return false }
            text.interpretKeyEvents([event])
            return true
        }
    }
#endif
