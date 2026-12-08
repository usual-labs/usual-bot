import HermesKit
import SwiftUI

/// The agent asking to run a command, or in a sandbox to open a folder or reach a site, answered
/// right in the chat or room. Allow once is the default: filled, and on the Mac what Return does.
struct ApprovalCard: View {
    let approval: ApprovalPrompt
    let agentName: String
    /// Mac: this card takes the message box's keys (`ApprovalKeys`), so its buttons show them.
    var showsKeys = false
    let answer: (ApprovalPrompt.Choice) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label {
                Text(verbatim: heading)
                    .scaledFont(size: 13.5, weight: .medium)
                    .foregroundStyle(Theme.ink)
            } icon: {
                Image(systemName: symbol)
                    .foregroundStyle(Theme.needsYouInk)
            }
            Text(approval.command)
                .scaledFont(size: 13, design: .monospaced)
                .foregroundStyle(Theme.ink)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 10))
            if !approval.description.isEmpty {
                Text(approval.description)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
            choices
        }
        .cardSurface()
        .accessibilityLabel(Text(verbatim: "\(heading): \(approval.command)"))
    }

    @ViewBuilder private var choices: some View {
        ViewThatFits(in: .horizontal) {
            // As in a Mac dialog: Deny beside the default, the wider allows apart at the
            // leading end, so Always allow is never one slip from Deny.
            HStack(spacing: 8) {
                buttons(order.filter(isWider))
                Spacer(minLength: order.contains(where: isWider) ? 16 : 0)
                buttons(order.filter { !isWider($0) })
            }
            // Too narrow for a row (iPhone): full-width buttons, Allow once on top and
            // Always allow at the bottom, furthest from it.
            VStack(spacing: 8) { buttons(order.reversed(), fill: true) }
        }
        let scopes = order.reversed().compactMap(scope)
        if !scopes.isEmpty {
            // What each wider allow covers, on both platforms: on the Mac it was only a tooltip.
            VStack(alignment: .leading, spacing: 2) {
                ForEach(scopes, id: \.self) { line in
                    Text(verbatim: line)
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            // Each button's hint says the same.
            .accessibilityHidden(true)
        }
    }

    private func buttons(_ choices: [ApprovalPrompt.Choice], fill: Bool = false) -> some View {
        ForEach(choices, id: \.self) { choice in
            let button = Button {
                answer(choice)
            } label: {
                label(choice).frame(maxWidth: fill ? .infinity : nil)
            }
            if choice == .once {
                button.defaultAnswerButton(fill: fill).tip(explanation(choice))
            } else {
                button.cardButton(fill: fill).tip(explanation(choice))
            }
        }
    }

    private func label(_ choice: ApprovalPrompt.Choice) -> some View {
        HStack(spacing: 6) {
            Text(title(choice))
            #if os(macOS)
                if showsKeys, let key = choice == .once ? "↩" : choice.key.map { String($0) } {
                    // Return for the default and 2 for Deny; 1 also allows once. The wider allows
                    // take no key: a slip shouldn't widen what the Bot may do.
                    Text(verbatim: key)
                        .monospacedDigit()
                        .opacity(0.55)
                        .accessibilityHidden(true)
                }
            #endif
        }
    }

    /// Leading to trailing in a row: the wider allows, then Deny and Allow once, the default.
    private var order: [ApprovalPrompt.Choice] {
        [.always, .session, .deny, .once].filter(approval.choices.contains)
    }

    /// Allows more than this one command.
    private func isWider(_ choice: ApprovalPrompt.Choice) -> Bool {
        choice == .always || choice == .session
    }

    private var heading: String { Self.heading(approval, agentName: agentName) }

    /// What `approval` asks for, as its card and the "Waiting on you" rows say it.
    static func heading(_ approval: ApprovalPrompt, agentName: String) -> String {
        switch approval.kind {
        case .command: String(localized: "\(agentName) wants to run a command")
        case .folder(readWrite: false): String(localized: "\(agentName) wants to read a folder")
        case .folder(readWrite: true): String(localized: "\(agentName) wants to read and change a folder")
        case .site: String(localized: "\(agentName) wants to reach a site")
        }
    }

    private var symbol: String {
        switch approval.kind {
        case .command: "terminal"
        case .folder: "folder"
        case .site: "globe"
        }
    }

    private func title(_ choice: ApprovalPrompt.Choice) -> LocalizedStringKey {
        switch choice {
        case .once: return "Allow once"
        case .session: return "Allow in this chat"
        case .always: return "Always allow"
        case .deny: return "Deny"
        }
    }

    /// What a choice covers, from Hermes: `session` approves the command's kind for this session,
    /// `always` adds it to the agent's allow list for every session. On a folder or site, `once`
    /// allows it until the sandbox is switched off and `always` saves the rule.
    private func explanation(_ choice: ApprovalPrompt.Choice) -> String {
        switch (choice, approval.kind) {
        case (.once, .command): String(localized: "Runs this command this time only.")
        case (.once, _): String(localized: "Allows it until the sandbox is switched off.")
        case (.session, .command): String(localized: "Allows commands like this one for the rest of this chat.")
        case (.session, _): String(localized: "Allows it for the rest of this chat.")
        case (.always, .command):
            String(localized: "Allows commands like this one in every chat with \(agentName), from now on.")
        case (.always, _): String(localized: "Saves it as a rule for \(agentName), from now on.")
        case (.deny, _): String(localized: "Doesn't run it. \(agentName) is told and carries on.")
        }
    }

    /// The line under the buttons for a choice that covers more than this once.
    private func scope(_ choice: ApprovalPrompt.Choice) -> String? {
        switch (choice, approval.kind) {
        case (.session, .command):
            String(localized: "“Allow in this chat” covers commands like this one until the chat ends.")
        case (.session, _): String(localized: "“Allow in this chat” covers it until the chat ends.")
        case (.always, .command):
            String(localized: "“Always allow” covers commands like this one in every chat with \(agentName).")
        case (.always, _): String(localized: "“Always allow” saves it as a rule for \(agentName).")
        case (.once, .folder), (.once, .site):
            String(localized: "“Allow once” lasts until the sandbox is switched off.")
        default: nil
        }
    }
}

extension ApprovalPrompt.Choice {
    /// The key that picks it on the Mac while its card waits and the message box is empty: only
    /// the two safe answers, so a stray digit never allows more than this once.
    var key: Character? {
        switch self {
        case .once: "1"
        case .deny: "2"
        case .session, .always: nil
        }
    }
}

/// Mac: what the message box does with keys while an approval waits above it and the box is empty.
/// Return and 1 allow once, 2 denies (`Choice.key`). Only the oldest card waiting takes them.
struct ApprovalKeys {
    let choices: [ApprovalPrompt.Choice]
    let answer: (ApprovalPrompt.Choice) -> Void

    init?(_ approval: ApprovalPrompt?, answer: @escaping (ApprovalPrompt.Choice) -> Void) {
        guard let approval else { return nil }
        choices = approval.choices
        self.answer = answer
    }

    /// Return: Allow once, where the card offers it.
    func pickDefault() -> Bool {
        guard choices.contains(.once) else { return false }
        answer(.once)
        return true
    }

    /// What the empty message box says while an approval waits in its chat or room. On the Mac,
    /// where the box is empty Return answers the card, so it says so.
    static func placeholder(for approval: ApprovalPrompt) -> String {
        #if os(macOS)
            if approval.choices.contains(.once) {
                return String(localized: "Answer the card above, or press Return to allow once")
            }
        #endif
        return String(localized: "Answer the card above")
    }

    func pick(_ key: Character) -> Bool {
        guard let choice = choices.first(where: { $0.key == key }) else { return false }
        answer(choice)
        return true
    }
}
