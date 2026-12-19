import HermesKit
import SwiftUI

/// "Waiting on you" in a sheet of its own, opened from the top of the sidebar on the Mac and the
/// list of chats on iPhone: the ⌥Space panel's rows, approvals answered in place. Answering the
/// last one leaves it saying so, with Done to close it.
struct WaitingSheet: View {
    let model: AppModel
    let openChat: (Contact.ID) -> Void
    let close: () -> Void

    var body: some View {
        let rows = WaitingOnYou.rows(in: model)
        SheetForm(title: Text("Waiting on you"), action: SheetAction(title: "Done", perform: close)) {
            Group {
                if rows.isEmpty {
                    ContentUnavailableView {
                        Label("Nothing waiting", systemImage: "checkmark.circle")
                    } description: {
                        Text("Approvals, questions and sign-ins show here.")
                    }
                } else {
                    ScrollView {
                        VStack(spacing: 8) {
                            ForEach(rows) { row in
                                WaitingRow(row: row, openChat: openChat)
                            }
                        }
                        .padding(16)
                    }
                }
            }
            .animation(.smooth(duration: 0.2), value: rows.map(\.id))
        }
        #if os(macOS)
            .zoomedFrame(width: 600, height: 520)
        #endif
        .environment(\.botPictures, model.pictures)
        .environment(\.gatewayOnline, model.isOnline)
    }
}

/// The sidebar's way into `WaitingSheet`: how many things wait on you, and what opens them.
/// `nil` in the environment, or a count of 0, shows nothing.
struct WaitingEntry {
    let count: Int
    let open: () -> Void
}

extension EnvironmentValues {
    @Entry var waitingEntry: WaitingEntry?
}

/// The row above the chats: "Waiting on you" and its count, in the amber of the sidebar's
/// needs-you dot. In the Mac's rail, the dot with the count alone.
struct WaitingEntryRow: View {
    let entry: WaitingEntry
    var compact = false

    var body: some View {
        Button(action: entry.open) {
            if compact {
                Image(systemName: "hand.raised.fill")
                    .zoomedFont(size: 15)
                    .foregroundStyle(Theme.needsYouInk)
                    .zoomedFrame(width: 40, height: 40)
                    .background(Theme.needsYouFill, in: Circle())
                    .overlay(alignment: .bottomTrailing) { badge.offset(x: 6, y: 4) }
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity)
            } else {
                HStack(spacing: 10) {
                    Image(systemName: "hand.raised.fill")
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.needsYouInk)
                    Text("Waiting on you")
                        .scaledFont(size: 15, weight: .medium)
                        .foregroundStyle(Theme.ink)
                    Spacer(minLength: 8)
                    badge
                    #if os(iOS)
                        Image(systemName: "chevron.right")
                            .scaledFont(size: 13, weight: .semibold)
                            .foregroundStyle(Theme.secondaryInk.opacity(0.6))
                    #endif
                }
                #if os(macOS)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(Theme.needsYouFill, in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(RoundedRectangle(cornerRadius: 12))
                #else
                    .padding(.vertical, 6)
                    .contentShape(Rectangle())
                #endif
            }
        }
        .buttonStyle(.clickable(.plain))
        #if os(macOS)
            // In the rail it's only the hand; wider, it says it.
            .tip(compact ? String(localized: "Waiting on you") : "", hint: false)
        #endif
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Waiting on you"))
        #if os(macOS)
            .accessibilityHint(Text("Approvals, questions and sign-ins"))
        #endif
        .accessibilityValue(Text("\(entry.count) waiting"))
        .accessibilityAddTraits(.isButton)
    }

    private var badge: some View {
        Text(entry.count, format: .number)
            .scaledFont(size: compact ? 10.5 : 13, weight: .semibold)
            .foregroundStyle(Theme.window)
            .padding(.horizontal, compact ? 4 : 7)
            .zoomedFrame(minWidth: compact ? 18 : 22, minHeight: compact ? 18 : 22)
            .background(Capsule().fill(Theme.needsYouInk))
    }
}
