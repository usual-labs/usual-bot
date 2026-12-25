import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// Settings' row for Bring Over, in a section of its own. The Mac opens it over the main window,
/// where the chat it ends in opens; iPhone over Settings, which then closes onto that chat.
struct BringOverSection: View {
    let model: AppModel
    #if os(macOS)
        @Environment(\.openWindow) private var openWindow
    #else
        @Environment(\.closeSettings) private var closeSettings
        @State private var showsFlow = false
        @State private var progress = BringOverProgress()
    #endif

    var body: some View {
        Section {
            Button {
                #if os(macOS)
                    model.requestedBringOver = true
                    BringOverWindow.showMain(openWindow)
                #else
                    showsFlow = true
                #endif
            } label: {
                Label("Bring Over from Another Bot", systemImage: "arrow.down.circle")
                    .foregroundStyle(Theme.ink)
            }
            .accessibilityHint(Text("Brings Bots over from Grok Bot, OpenClaw and others"))
        } footer: {
            Text("Your main Bot brings them over with Hermes's importer.")
        }
        #if os(iOS)
            .sheet(isPresented: $showsFlow) {
                BringOverFlow(
                    model: model, progress: progress,
                    opened: { id in
                        showsFlow = false
                        progress.reset()
                        model.requestedContactID = id
                        closeSettings?()
                    },
                    close: {
                        showsFlow = false
                        progress.reset()
                    })
            }
        #endif
    }
}

extension EnvironmentValues {
    /// Closes iPhone's Settings sheet, for a row that ends in a chat.
    @Entry var closeSettings: (() -> Void)?
}

#if os(macOS)
    enum BringOverWindow {
        /// The main window in front, where Bring Over shows: the one there is, or a new one.
        @MainActor static func showMain(_ openWindow: OpenWindowAction) {
            NSApp.activate()
            if let window = NSApp.windows.first(where: { $0.identifier?.rawValue.hasPrefix("main") == true }) {
                window.makeKeyAndOrderFront(nil)
            } else {
                openWindow(id: "main")
            }
        }
    }
#endif
