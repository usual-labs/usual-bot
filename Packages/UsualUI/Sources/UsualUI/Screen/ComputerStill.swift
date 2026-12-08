import HermesKit
import SwiftUI

/// The Bot's screen as a still (`display.thumbnail`), read again every 15 seconds while it's in
/// sight. The live picture is the screen's own window.
struct ScreenStill: View {
    let screen: BotScreen
    var height: CGFloat = 160

    @Environment(\.motionPaused) private var outOfSight
    /// Counted among the screen's stills in sight (`BotScreen.stillShown`).
    @State private var isCounted = false

    var body: some View {
        ZStack {
            Color.black
            if let still = screen.still {
                Image(decorative: still, scale: 1)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .opacity(isCurrent ? 1 : 0.5)
            }
            if let note {
                Text(note)
                    .scaledFont(size: 12, weight: .medium)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .glassEffect(.regular.tint(.black.opacity(0.4)), in: Capsule())
                    .padding(8)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }
        }
        .zoomedFrame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        // Nothing to keep fresh in a window nobody can see.
        .onAppear { count(!outOfSight) }
        .onDisappear { count(false) }
        .onChange(of: outOfSight) { _, hidden in count(!hidden) }
        .accessibilityElement()
        .accessibilityLabel(Text("Screen"))
        .accessibilityValue(Text(note ?? String(localized: "Picture of the screen")))
    }

    private func count(_ shown: Bool) {
        guard shown != isCounted else { return }
        isCounted = shown
        screen.stillShown(shown)
    }

    /// The live picture is open, or Hermes sent no new still, so this one is older than it looks.
    private var isCurrent: Bool { screen.status?.running == true && screen.lease?.holder != .human }

    private var note: String? {
        if screen.status?.running == false { return String(localized: "Computer off") }
        if screen.lease?.holder == .human {
            // Hermes sends no still while a person is in control: it could show what they type.
            return screen.control == .you
                ? String(localized: "You're in control") : String(localized: "Someone else is in control")
        }
        if screen.still == nil { return String(localized: "No picture yet") }
        return nil
    }
}

/// The Bot's computer on its Machine page: a still that opens the live screen. Shown only for a
/// Bot with a screen, on a gateway that has stills; the page asks (`BotScreen.refreshWithStill`).
struct ComputerSection: View {
    let contact: Contact
    let screen: BotScreen

    #if os(macOS)
        @Environment(\.openWindow) private var openWindow
    #else
        @State private var showsComputer = false
        @Environment(\.gatewayOnline) private var isOnline
    #endif

    var body: some View {
        if screen.hasScreen, screen.offersStill == true {
            Section {
                Button(action: open) {
                    ScreenStill(screen: screen)
                }
                .buttonStyle(.plain)
                .clickable()
                .accessibilityLabel(Text("\(contact.name)'s Computer"))
                .accessibilityHint(Text("Opens the live screen"))
                #if os(iOS)
                    .fullScreenCover(isPresented: $showsComputer) {
                        ScreenView(contact: contact, screen: screen, thread: nil) { showsComputer = false }
                        .environment(\.gatewayOnline, isOnline)
                    }
                #endif
            } header: {
                ProfileSectionHeader("Computer")
            } footer: {
                #if os(macOS)
                    Text("Click the picture to watch live or take over.")
                #else
                    Text("Tap the picture to watch live or take over.")
                #endif
            }
        }
    }

    private func open() {
        #if os(macOS)
            openWindow(id: "bot-screen", value: contact.id)
        #else
            showsComputer = true
        #endif
    }
}
