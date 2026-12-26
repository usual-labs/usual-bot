#if os(iOS)
    import SwiftUI

    /// A button in the chat's bar for something of the agent's you can watch live: its computer, its
    /// browser. A dot shows while the agent is using it. The Mac's are in the Bot's profile
    /// (`ChatActions`).
    struct LiveButton: View {
        let title: LocalizedStringKey
        let systemImage: String
        let working: Bool
        let action: () -> Void

        init(_ title: LocalizedStringKey, systemImage: String, working: Bool, action: @escaping () -> Void) {
            self.title = title
            self.systemImage = systemImage
            self.working = working
            self.action = action
        }

        var body: some View {
            Button(action: action) {
                Label(title, systemImage: systemImage)
                    .labelStyle(.iconOnly)
                    .overlay(alignment: .bottomTrailing) {
                        if working {
                            Circle().fill(Theme.online).zoomedFrame(width: 9, height: 9)
                                .offset(x: 3, y: 3)
                                .accessibilityHidden(true)
                        }
                    }
            }
            .accessibilityValue(working ? Text("In use") : Text(""))
        }
    }
#endif
