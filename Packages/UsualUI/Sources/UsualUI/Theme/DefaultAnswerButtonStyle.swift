import SwiftUI

extension View {
    /// The answer a card gives when you press Return, such as Allow once: filled in ink, white on
    /// black in light mode and black on white in dark, on both platforms. On the Mac `.inkProminent`
    /// tints with `Theme.prominent`, a grey that in dark mode looked like the bordered buttons
    /// beside it, so the default didn't read as one.
    @ViewBuilder func defaultAnswerButton(fill: Bool = false) -> some View {
        #if os(macOS)
            buttonStyle(DefaultAnswerButtonStyle(fill: fill))
        #else
            cardButton(prominent: true, fill: fill)
        #endif
    }
}

#if os(macOS)
    /// A large capsule, the size of the Mac's large bordered buttons beside it.
    private struct DefaultAnswerButtonStyle: ButtonStyle {
        let fill: Bool
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.appearsActive) private var appearsActive

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .scaledFont(size: 13, weight: .semibold)
                .lineLimit(1)
                .foregroundStyle(Theme.primaryInk)
                .padding(.horizontal, 14)
                .zoomedFrame(minHeight: 28)
                .frame(maxWidth: fill ? .infinity : nil)
                .background(Theme.primary.opacity(fillOpacity(pressed: configuration.isPressed)), in: Capsule())
                .contentShape(Capsule())
                .opacity(isEnabled ? 1 : 0.4)
                .clickable()
        }

        /// Pressed, it darkens as a system button does; in a window behind others it stays filled,
        /// a little lighter, so the default still shows.
        private func fillOpacity(pressed: Bool) -> Double {
            if pressed { return 0.75 }
            return appearsActive ? 1 : 0.85
        }
    }
#endif
