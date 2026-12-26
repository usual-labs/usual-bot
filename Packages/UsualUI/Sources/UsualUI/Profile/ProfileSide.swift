#if os(macOS)
    import SwiftUI

    /// A Bot's chat with its profile in a side panel. Whether the profile is open is kept here, not
    /// in `RootView`: there, opening or closing it ran the whole window's body, the sidebar's with
    /// it, before the panel's first frame.
    struct ProfileSide<Chat: View>: View {
        /// The Bot's profile, given what closes it; none for a chat without one.
        let profile: (@escaping () -> Void) -> ProfilePanel?
        /// The chat, given whether the profile is open and what opens and closes it.
        @ViewBuilder let chat: (_ showsProfile: Binding<Bool>, _ toggle: (() -> Void)?) -> Chat
        @AppStorage("showsProfile") private var showsProfile = false
        /// The profile's buttons act on the chat beside it.
        @State private var controls = ChatControls()

        var body: some View {
            let panel = profile { showsProfile = false }
            chat($showsProfile, panel.map { _ in { showsProfile.toggle() } })
                .sidePanel(
                    isPresented: showsProfile && panel != nil, widthKey: "profileWidth",
                    idealWidth: ProfilePanel.width, widthRange: ProfilePanel.width...480, closeTitle: "Close Profile",
                    keepsBuilt: true
                ) {
                    showsProfile = false
                } panel: {
                    panel
                }
                .environment(\.chatControls, controls)
                // The toggle's own update, not the slide's first moved frame (`FrameMark`).
                .onChange(of: showsProfile) { _, open in
                    FrameMark.untilFrame(open ? "panel.profile_open" : "panel.profile_close")
                }
                .focusedSceneValue(
                    \.chatPanel,
                    panel.map { _ in
                        ChatPanelCommand(title: showsProfile ? "Hide Profile" : "Show Profile") {
                            showsProfile.toggle()
                        }
                    })
        }
    }

    /// Keeps the window wide enough for the open side panel (`OpenPanelWidth`), with the panel's
    /// width as state of its own: as the window's, opening a panel ran the window's whole body a
    /// second time.
    struct RoomForPanel: ViewModifier {
        /// The window's narrowest without a panel.
        let base: CGFloat
        let changed: (CGFloat) -> Void
        @State private var width: CGFloat = 0

        func body(content: Content) -> some View {
            content
                .frame(minWidth: base + width)
                .onPreferenceChange(OpenPanelWidth.self) { panel in
                    width = panel
                    changed(panel)
                }
        }
    }
#endif
