import SwiftUI

/// A round button in the chat's bar for something of the agent's you can watch live: its computer,
/// its browser, its terminal. A dot shows while the agent is using it.
struct LiveButton: View {
    let title: LocalizedStringKey
    let systemImage: String
    let working: Bool
    /// What it opens is showing (the terminal drawer): the button is ringed.
    var isOn = false
    let action: () -> Void

    init(
        _ title: LocalizedStringKey, systemImage: String, working: Bool, isOn: Bool = false,
        action: @escaping () -> Void
    ) {
        self.title = title
        self.systemImage = systemImage
        self.working = working
        self.isOn = isOn
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: systemImage)
                .labelStyle(.iconOnly)
                #if os(macOS)
                    .modifier(MacBarGlyph())
                    .overlay {
                        if isOn {
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(Theme.ink.opacity(0.35), lineWidth: 1.5)
                        }
                    }
                #endif
                .overlay(alignment: .bottomTrailing) {
                    if working {
                        Circle().fill(Theme.online).zoomedFrame(width: 9, height: 9)
                            #if os(macOS)
                                .offset(x: -1, y: -1)
                            #else
                                .offset(x: 3, y: 3)
                            #endif
                            .accessibilityHidden(true)
                    }
                }
        }
        #if os(macOS)
            .buttonStyle(.clickable)
        #endif
        .accessibilityValue(working ? Text("In use") : Text(""))
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

#if os(macOS)
    /// A bare header glyph in a 36 pt hit area. Under the pointer, a rounded fill.
    struct MacBarGlyph: ViewModifier {
        @State private var hovering = false
        @Environment(\.windowZoom) private var zoom

        func body(content: Content) -> some View {
            content
                .zoomedFont(size: 18, weight: .medium)
                .foregroundStyle(Theme.ink)
                .zoomedFrame(width: ThreadPane.barItemHeight, height: ThreadPane.barItemHeight)
                .background {
                    if hovering {
                        RoundedRectangle(cornerRadius: Theme.zoomed(8, for: zoom), style: .continuous)
                            .fill(Theme.barHover)
                    }
                }
                .contentShape(Rectangle())
                .onHover { hovering = $0 }
        }
    }
#endif
