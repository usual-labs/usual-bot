import HermesKit
import SwiftUI

/// The messages waiting above the message box, in the order they'll go: held ones first (Stop took
/// them back, or the gateway holds them for it, and they wait for Resume), then the ones the
/// gateway sends when the reply ends. Each can be edited (back into the box, files too), sent now
/// or removed. Files can't steer a reply, so a message with files is sent now only when nothing
/// runs.
struct QueuedMessages: View {
    let thread: ChatThread
    /// About four one-line rows before the list scrolls. It grows with the text, short of taking
    /// the chat's place.
    @ScaledSize(relativeTo: .body) private var listHeight: CGFloat = 136

    var body: some View {
        // What you wrote offline shows in the chat instead (`OutboxBubbles`).
        let queued = thread.queuedOnGateway
        let held = queued.filter(\.isHeld)
        // Hermes 1.0 holds its own queue on Stop; your next message lets it go, behind them.
        let heldByStop = queued.filter { thread.isHeldByStop($0) }
        let waiting = queued.filter { !$0.isHeld && !thread.isHeldByStop($0) }
        VStack(alignment: .leading, spacing: 6) {
            if !heldByStop.isEmpty {
                HStack(spacing: 8) {
                    heading("Queued. These go with your next message.")
                    Spacer(minLength: 0)
                    resume
                }
                rows(heldByStop)
            }
            if !held.isEmpty {
                HStack(spacing: 8) {
                    heading("Queued until you resume.")
                    Spacer(minLength: 0)
                    // One Resume sends both lists.
                    if heldByStop.isEmpty { resume }
                }
                rows(held)
            }
            if !waiting.isEmpty {
                heading("Queued. Each sends when the reply before it ends.")
                rows(waiting)
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 6)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        #if os(macOS)
            .composerOverBox()
        #else
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        #endif
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Queued messages"))
    }

    /// Why Send Now is off, for its tooltip on the Mac: nothing on the screen says it. `nil` when
    /// it works.
    static func sendNowOff(_ thread: ChatThread, _ message: QueuedMessage) -> String.LocalizationValue? {
        if thread.isHeldByStop(message) { return "Resume or your next message sends them, in order." }
        if !message.files.isEmpty, thread.state.isRunning {
            return "Sends when the reply ends. A running reply can't take files."
        }
        return nil
    }

    private var resume: some View {
        Button("Resume") { thread.resumeQueue() }
            .buttonStyle(.clickable(.borderless))
            .scaledFont(size: 12, weight: .semibold)
            .disabled(!thread.canSend)
            .accessibilityLabel(Text("Resume the queued messages"))
            .accessibilityHint(Text("Sends them in this order"))
            .padding(.trailing, 8)
    }

    private func heading(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .scaledFont(size: 12, weight: .semibold)
            .foregroundStyle(Theme.secondaryInk)
            // Wraps at large text sizes, where one line would cut the sentence short.
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    /// Past four they scroll, as quotes do, so a long queue doesn't push the chat off an iPhone.
    private func rows(_ messages: [QueuedMessage]) -> some View {
        ScrollView {
            VStack(spacing: 2) {
                ForEach(messages) { message in
                    QueuedMessageRow(message: message, thread: thread)
                }
            }
        }
        .thinScroller()
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: min(listHeight, 260))
        .fixedSize(horizontal: false, vertical: true)
    }
}

private struct QueuedMessageRow: View {
    let message: QueuedMessage
    let thread: ChatThread

    var body: some View {
        // A held message stays yours offline; one on the gateway needs the gateway.
        let ready = !message.isSending && (message.isHeld || thread.canSend)
        HStack(spacing: 2) {
            if message.isFromWidget {
                // What a widget asks is for the agent, as when it's sent at once: only taking it
                // back is yours.
                Text("From a widget")
                    .scaledFont(size: 13)
                    .italic()
                    .foregroundStyle(Theme.secondaryInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel(Text("Queued from a widget"))
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    if !message.text.isEmpty {
                        Text(message.text)
                            .scaledFont(size: 13)
                            .foregroundStyle(message.isSending ? Theme.secondaryInk : Theme.ink)
                            .lineLimit(2, accessibility: 4)
                            .truncationMode(.tail)
                    }
                    if !files.isEmpty {
                        Label(files, systemImage: "paperclip")
                            .scaledFont(size: 12)
                            .foregroundStyle(Theme.secondaryInk)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(accessibilityLabel)
                button(
                    "pencil", "Edit",
                    hint: message.canEdit
                        ? "Moves it to the message box"
                        : "Can't edit: its files are from before Usual Bot last opened"
                ) { thread.edit(message) }
                .disabled(!ready || !message.canEdit)
                button(
                    "arrow.up", "Send Now", tip: ready ? QueuedMessages.sendNowOff(thread, message) : nil,
                    hint: thread.isHeldByStop(message)
                        ? "Resume sends them in order"
                        : !thread.state.isRunning
                            ? "Sends it as your next message"
                            : message.files.isEmpty
                                ? "Steers the reply that's running" : "A running reply can't take files"
                ) { thread.sendNow(message) }
                .disabled(!ready || !thread.canSendNow(message))
            }
            button("xmark", "Remove", hint: "Takes it out of the queue") { thread.remove(message) }
                .disabled(!ready)
        }
    }

    private var files: String { message.files.map(\.name).formatted(.list(type: .and)) }

    private var accessibilityLabel: Text {
        let text =
            message.text.isEmpty ? files : message.files.isEmpty ? message.text : "\(message.text), with \(files)"
        return Text("Queued message: \(text)")
    }

    /// `tip`: the Mac's tooltip when it isn't the label, such as why the button is off. iPhone
    /// shows no tooltip, and VoiceOver hears `hint`.
    private func button(
        _ systemImage: String, _ label: String.LocalizationValue, tip: String.LocalizationValue? = nil,
        hint: LocalizedStringKey, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            QueuedActionGlyph(systemImage: systemImage)
        }
        .buttonStyle(.clickable(.borderless))
        // Its own hint for VoiceOver. A disabled control keeps its tooltip: it's an AppKit view
        // behind the button, which SwiftUI's `disabled` doesn't reach.
        .tip(Self.platformTip(label, tip), hint: false)
        .accessibilityLabel(Text(String(localized: label)))
        .accessibilityHint(Text(hint))
    }

    private static func platformTip(
        _ label: String.LocalizationValue, _ tip: String.LocalizationValue?
    ) -> String.LocalizationValue {
        #if os(macOS)
            tip ?? label
        #else
            label
        #endif
    }
}

/// A queued message's action. The Mac's borderless buttons don't dim a label given its own
/// colour, so an action that's off looked the same as one that works.
private struct QueuedActionGlyph: View {
    let systemImage: String
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Image(systemName: systemImage)
            .zoomedFont(size: 11, weight: .semibold)
            .foregroundStyle(.secondary)
            .opacity(isEnabled ? 1 : 0.4)
            .zoomedFrame(width: 26, height: 26)
            .contentShape(Rectangle())
            .touchTarget(width: 26, height: 26)
    }
}
