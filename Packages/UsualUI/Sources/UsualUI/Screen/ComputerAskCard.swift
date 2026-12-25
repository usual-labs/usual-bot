import HermesKit
import SwiftUI

/// Over the message box when the Bot's newest reply asks you to do a step on its computer (sign
/// in, a code, a payment): a still of the screen, the Bot's own sentence, and what to do. Hermes
/// sends no event for this (`ComputerAsk`), and nothing on the gateway waits for the card.
struct ComputerAskCard: View {
    let contact: Contact
    let thread: ChatThread
    let ask: ComputerAsk
    let screen: BotScreen
    let openScreen: () -> Void

    @Environment(\.gatewayOnline) private var isOnline
    @State private var isFinishing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                Button(action: openScreen) {
                    ScreenStill(screen: screen, height: 72).zoomedFrame(width: 116)
                }
                .buttonStyle(.plain)
                .clickable()
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Label {
                        Text("\(contact.name) needs you at its computer")
                            .scaledFont(size: 13.5, weight: .medium)
                            .foregroundStyle(Theme.ink)
                    } icon: {
                        Image(systemName: "display").foregroundStyle(Theme.needsYouInk)
                    }
                    Text(ask.why)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                    if let problem = screen.problem {
                        Text(problem).scaledFont(size: 12).foregroundStyle(Theme.danger)
                    }
                }
                .accessibilityElement(children: .combine)
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    buttons(fill: false)
                }
                VStack(spacing: 8) { buttons(fill: true) }
            }
        }
        .padding(12)
        #if os(macOS)
            .composerOverBox()
        #else
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        #endif
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private func buttons(fill: Bool) -> some View {
        Button("Skip") { thread.skipComputerAsk() }
            .frame(maxWidth: fill ? .infinity : nil)
            .cardButton(fill: fill)
            .accessibilityHint(Text("Hides this. Nothing is sent to \(contact.name)."))
        // Says what it does: it sends a message, which starts a reply.
        Button("Tell \(contact.name) to Carry On", action: finish)
            .frame(maxWidth: fill ? .infinity : nil)
            .cardButton(fill: fill)
            .disabled(isFinishing || !thread.canSend || !isOnline)
            .accessibilityHint(
                Text("Hands the computer back if you have it, and sends “I'm done on your computer. Please carry on.”"))
        Button("Open Screen", action: openScreen)
            .frame(maxWidth: fill ? .infinity : nil)
            .cardButton(prominent: true, fill: fill)
            .accessibilityHint(Text("Shows \(contact.name)'s screen live, to watch or take over"))
    }

    /// Hands control back if you have it, then tells the Bot to carry on. A hand back that fails
    /// sends nothing: the Bot couldn't use its computer yet.
    private func finish() {
        isFinishing = true
        Task {
            defer { isFinishing = false }
            if screen.control == .you {
                await screen.handBack()
                guard screen.control != .you else { return }
            }
            thread.finishComputerAsk()
        }
    }
}
