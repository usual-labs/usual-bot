import HermesKit
import SwiftUI

/// Which gateway and whether it's reachable, in the Mac sidebar footer's capsule: a press opens
/// its menu (`FooterMenu`). The Inbox's unread count sits at its right end, so it shows without the
/// menu open.
///
/// The pill is the button's label, so all of it shows the hand and takes the click.
struct GatewayStatusButton: View {
    let model: AppModel
    let gateway: GatewayAddress
    let isOpen: Bool
    let action: () -> Void
    @State private var labelIsCut = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Circle().fill(dotColor).zoomedFrame(width: 8, height: 8)
                Text(label)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                    .readsCutShort($labelIsCut)
                if hasNews { NewsDot() }
                Spacer(minLength: 0)
                InboxBadge(count: unread, inline: true)
            }
            .scaledFont(size: 12.5)
            #if os(macOS)
                // The footer's capsule, all of it inside the label.
                .padding(.horizontal, 14)
                .zoomedFrame(height: ThreadPane.barItemHeight)
            #endif
            .contentShape(Capsule())
        }
        .buttonStyle(.clickable)
        .glassEffect(.regular.interactive(), in: Capsule())
        // The label cuts a long address short; then the tooltip has all of it. None while the menu
        // is open: the menu shows the same.
        .tip(labelIsCut && !isOpen ? String("\(name) · \(statusText)") : "", hint: false)
        .accessibilityLabel(Text("Gateway \(name), \(statusText)"))
        .accessibilityValue(value)
        .accessibilityAddTraits(isOpen ? .isSelected : [])
        .accessibilityHint(Text("Shows the gateway, Routines and Settings"))
    }

    private var link: AppModel.Link { model.link }
    private var name: String { model.activeGateway?.displayName ?? gateway.displayName }
    private var hasNews: Bool { !model.gatewaysWithNews.isEmpty }
    private var unread: Int { model.inbox.unreadCount }

    private var value: Text {
        var parts: [String] = []
        if unread > 0 { parts.append(String(localized: "\(unread) unread in the Inbox")) }
        if hasNews { parts.append(String(localized: "New notifications on your other gateway")) }
        return Text(verbatim: parts.joined(separator: ", "))
    }

    private var label: String {
        switch link {
        case .online: return name
        case .connecting: return String(localized: "Connecting…")
        case .offline: return String(localized: "Offline, retrying…")
        }
    }

    private var statusText: String { link.statusText }

    private var dotColor: Color { link.dotColor }
}

extension View {
    /// Asks before signing out: it can't be undone, and the chats come back only from the gateway.
    func signOutConfirmation(
        isPresented: Binding<Bool>, name: String, signOut: @escaping () -> Void
    ) -> some View {
        confirmationDialog(
            "Sign out of \(name)?", isPresented: isPresented, titleVisibility: .visible
        ) {
            Button("Sign Out", role: .destructive, action: signOut)
            #if os(iOS)
                // iOS 26 hides a confirmation dialog's cancel-role button. A plain Cancel stays
                // visible; a tap outside still dismisses.
                Button("Cancel") {}
            #endif
        } message: {
            SignOutNote()
        }
    }
}

/// Another gateway has notifications waiting.
struct NewsDot: View {
    var body: some View {
        Circle()
            .fill(Theme.primary)
            .zoomedFrame(width: 7, height: 7)
            .accessibilityHidden(true)
    }
}

/// What signing out does, under the button and in its confirmation.
struct SignOutNote: View {
    var body: some View {
        Text("Removes this gateway's sign-in and cached chats from this device.")
    }
}

extension AppModel.Link {
    /// What the connection is doing, for the status button and the iPhone settings button.
    var statusText: String {
        switch self {
        case .online(let dialect):
            // The dashboard holds Bot Chats itself, so the gateway can't deliver into them.
            return dialect == .canonical
                ? String(localized: "Connected")
                : String(
                    localized:
                        "Connected to the dashboard, so routines and other Bots can't post. Use the web app instead.")
        case .connecting: return String(localized: "Connecting…")
        case .offline(let reason): return reason
        }
    }

    var dotColor: Color {
        switch self {
        case .online: return Theme.online
        case .connecting: return Theme.needsYouInk
        case .offline: return Theme.danger
        }
    }

    /// The chat list with nothing in it. Offline, the app retries by itself, but say what to
    /// check rather than "Connecting…", which reads as if it's about to work.
    var emptyListText: String {
        switch self {
        case .online: String(localized: "No Bots on this gateway yet.")
        case .connecting: String(localized: "Connecting…")
        case .offline: String(localized: "Can't reach your gateway. Check your connection or Tailscale.")
        }
    }

    /// Offline, the empty list offers to reconnect now instead of waiting for the next retry.
    var offersTryAgain: Bool {
        if case .offline = self { return true }
        return false
    }
}

#Preview("Contacts") {
    ContactsSplitView(contacts: SampleData.contacts()) { _ in EmptyView() }
        .zoomedFrame(width: 1000, height: 640)
}
