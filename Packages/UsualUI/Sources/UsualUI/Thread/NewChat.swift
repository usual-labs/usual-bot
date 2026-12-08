import Foundation
import HermesKit
import SwiftUI

#if os(macOS)
    /// File ▸ New Chat with the Bot in front; `nil` where it isn't offered.
    struct NewChatCommand {
        let name: String
        /// `nil` while it can't start now.
        let open: (() -> Void)?
    }

    extension FocusedValues {
        @Entry var newChat: NewChatCommand?
    }
#endif

extension View {
    /// New Chat for `thread`, when `isPresented`: asks first, then starts it, and says why if it
    /// couldn't. On the Mac it also puts File ▸ New Chat in the menu bar while this chat is in front.
    /// `inMenuBar: false` where another view already puts it there, such as the profile beside the chat.
    func newChat(isPresented: Binding<Bool>, contact: Contact, thread: ChatThread?, inMenuBar: Bool = true)
        -> some View
    {
        modifier(
            NewChatConfirmation(isPresented: isPresented, contact: contact, thread: thread, inMenuBar: inMenuBar))
    }
}

private struct NewChatConfirmation: ViewModifier {
    @Binding var isPresented: Bool
    let contact: Contact
    let thread: ChatThread?
    let inMenuBar: Bool

    @State private var problem: String?

    func body(content: Content) -> some View {
        content
            // An alert, not a confirmation dialog: on iPhone that one is a popover, too small for
            // what this says.
            .alert("Start a new chat with \(contact.name)?", isPresented: $isPresented) {
                Button("New Chat") { start() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("\(contact.name) starts with a clean slate. The earlier chat stays readable.")
            }
            .alert(
                "Couldn't start a new chat",
                isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })
            ) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(problem ?? "")
            }
            #if os(macOS)
                .focusedSceneValue(\.newChat, command)
            #endif
    }

    #if os(macOS)
        private var command: NewChatCommand? {
            guard inMenuBar, let thread, thread.offersNewChat else { return nil }
            let open = { isPresented = true }
            return NewChatCommand(
                name: contact.name, open: thread.newChatUnavailable(agentName: contact.name) == nil ? open : nil)
        }
    #endif

    private func start() {
        guard let thread else { return }
        Task {
            do {
                try await thread.startNewChat(agentName: contact.name)
                AccessibilityNotification.Announcement(String(localized: "New chat with \(contact.name)")).post()
            } catch {
                problem = AppModel.describe(error)
            }
        }
    }
}

/// New Chat in a chat's menus: there, but dimmed with its reason while it can't start.
struct NewChatButton: View {
    let contact: Contact
    let thread: ChatThread
    let action: () -> Void

    var body: some View {
        if thread.offersNewChat {
            let reason = thread.newChatUnavailable(agentName: contact.name)
            Button("New Chat…", systemImage: "square.and.pencil", action: action)
                .disabled(reason != nil)
                .accessibilityHint(Text(reason ?? String(localized: "Starts over without the earlier conversation")))
        }
    }
}

/// The quiet line at the top of a chat that started over: when, and a way to read the one before.
/// The transcript holds the sheet it opens: a line scrolled out of a lazy stack would take it away.
struct NewChatLine: View {
    let earlier: EarlierChat
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                rule
                Text("New chat · \(DateLabels.text(for: earlier.endedAt))")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize()
                rule
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .clickable()
        .padding(.vertical, 6)
        .tip("Read the earlier chat")
        .accessibilityLabel(Text("New chat, \(DateLabels.text(for: earlier.endedAt))"))
        .accessibilityHint(Text("Opens the earlier chat"))
    }

    private var rule: some View {
        Rectangle()
            .fill(Theme.secondaryInk.opacity(0.25))
            .frame(height: 1)
            .accessibilityHidden(true)
    }
}

/// An earlier chat, read-only: Hermes keeps it archived, and the Bot no longer sees it.
struct EarlierChatSheet: View {
    let earlier: EarlierChat
    let thread: ChatThread
    let agentName: String

    @Environment(\.dismiss) private var dismiss
    @State private var transcript: EarlierTranscript?
    @State private var problem: String?

    var body: some View {
        SheetForm(
            title: Text(EarlierChatsSection.title(of: earlier)), action: SheetAction(title: "Done", perform: close)
        ) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Read only. \(agentName) no longer sees this chat.")
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                    content
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        #if os(macOS)
            .frame(minWidth: 480, idealWidth: 560, minHeight: 420, idealHeight: 620)
        #endif
        .task(id: earlier.id) { await load() }
    }

    @ViewBuilder private var content: some View {
        if let transcript {
            if transcript.isCut {
                Text("Only its newest messages show here.")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
            if transcript.items.isEmpty {
                Text("Nothing was said in this chat.")
                    .scaledFont(size: 13.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
            ForEach(transcript.items) { item in
                ItemView(item: item, agentName: agentName)
            }
        } else if let problem {
            VStack(alignment: .leading, spacing: 6) {
                Text(problem).foregroundStyle(Theme.secondaryInk)
                Button("Try Again") { Task { await load() } }
                    .buttonStyle(.clickable(.bordered))
            }
            .scaledFont(size: 13)
        } else {
            ProgressView().controlSize(.small).frame(maxWidth: .infinity).padding(.vertical, 20)
        }
    }

    private func close() { dismiss() }

    private func load() async {
        do {
            transcript = try await thread.transcript(of: earlier)
            problem = nil
        } catch {
            problem = String(localized: "Couldn't open this chat: \(AppModel.describe(error))")
        }
    }
}
