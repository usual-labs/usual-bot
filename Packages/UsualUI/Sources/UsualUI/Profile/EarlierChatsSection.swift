import Foundation
import HermesKit
import SwiftUI

/// The profile's Chat section: New Chat, and the chats this device saw end, each opening read-only.
struct EarlierChatsSection: View {
    let contact: Contact
    let thread: ChatThread

    @State private var asksNewChat = false

    var body: some View {
        if thread.offersNewChat || !thread.earlierChats.isEmpty {
            let reason = thread.offersNewChat ? thread.newChatUnavailable(agentName: contact.name) : nil
            Section {
                if thread.offersNewChat {
                    Button("New Chat…", systemImage: "square.and.pencil") { asksNewChat = true }
                        .disabled(reason != nil)
                        .clickable()
                        .newChat(isPresented: $asksNewChat, contact: contact, thread: thread, inMenuBar: false)
                }
                ForEach(thread.earlierChats) { earlier in
                    EarlierChatRow(earlier: earlier, thread: thread, agentName: contact.name)
                }
            } header: {
                if !thread.earlierChats.isEmpty { Text("Earlier Chats") }
            } footer: {
                if let reason {
                    Text(reason)
                } else if thread.offersNewChat {
                    Text("A new chat starts without what was said. Earlier chats stay readable here.")
                }
            }
        }
    }

    /// An earlier chat's name: when it ended.
    static func title(of earlier: EarlierChat) -> String {
        String(localized: "Chat until \(earlier.endedAt.formatted(date: .abbreviated, time: .shortened))")
    }
}

private struct EarlierChatRow: View {
    let earlier: EarlierChat
    let thread: ChatThread
    let agentName: String

    @State private var isReading = false

    var body: some View {
        Button {
            isReading = true
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(EarlierChatsSection.title(of: earlier))
                    .foregroundStyle(Theme.ink)
                if let preview = earlier.preview, !preview.allSatisfy(\.isWhitespace) {
                    Text(preview)
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .clickable()
        .accessibilityHint(Text("Opens it read-only"))
        .sheet(isPresented: $isReading) {
            EarlierChatSheet(earlier: earlier, thread: thread, agentName: agentName)
        }
    }
}
