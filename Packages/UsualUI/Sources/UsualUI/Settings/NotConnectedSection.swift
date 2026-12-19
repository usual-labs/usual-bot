import SwiftUI

/// What a Settings page shows with no gateway signed in. The Mac signs in from the main window;
/// iPhone has none, so it closes Settings onto the sign-in screen underneath.
struct NotConnectedSection: View {
    var body: some View {
        Section { NotConnectedRow() }
    }
}

/// The line itself, for a section that shows other states too.
struct NotConnectedRow: View {
    #if os(iOS)
        @Environment(\.closeSettings) private var closeSettings
    #endif

    var body: some View {
        #if os(macOS)
            Text("Not connected to a gateway. Sign in from the main window.")
        #else
            Text("Not connected to a gateway.")
            if let closeSettings {
                Button("Sign In", action: closeSettings)
                    .foregroundStyle(Theme.ink)
            }
        #endif
    }
}
