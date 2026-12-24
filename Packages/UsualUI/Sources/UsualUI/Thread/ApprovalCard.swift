import HermesKit
import SwiftUI

/// The agent asking to run a command, or in a sandbox to open a folder or reach a site, answered
/// right in the chat or room. Allow once is the default: filled, and on the Mac what Return does.
/// The Simple view leads with what a command does in plain words, keeps the command behind Show
/// Command, and offers Don't allow and Allow once, with the wider allows in More.
struct ApprovalCard: View {
    let approval: ApprovalPrompt
    let agentName: String
    /// Mac: this card takes the message box's keys (`ApprovalKeys`), so its buttons show them.
    var showsKeys = false
    let answer: (ApprovalPrompt.Choice) -> Void
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    @State private var showsCommand = false
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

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
            if advanced {
                command
                if !approval.description.isEmpty {
                    Text(approval.description)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
                choices
            } else {
                plain
            }
        }
        .cardSurface()
        .accessibilityLabel(Text(verbatim: "\(heading): \(advanced ? approval.command : approval.plainDescription)"))
    }

    private var command: some View {
        Text(approval.command)
            .scaledFont(size: 13, design: .monospaced)
            .foregroundStyle(Theme.ink)
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 10))
    }

    /// The Simple view's card: what it does, then the command on request; a folder or site shows
    /// its path or host, which reads as one.
    @ViewBuilder private var plain: some View {
        let words = approval.plainDescription
        if approval.kind != .command { command }
        if !words.isEmpty {
            Text(words)
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        if approval.kind == .command {
            if showsCommand { command }
            Button(showsCommand ? LocalizedStringKey("Hide Command") : "Show Command") {
                withAnimation(.smooth(duration: 0.2)) { showsCommand.toggle() }
            }
            .buttonStyle(.clickable(.borderless))
            .scaledFont(size: 12.5)
            .foregroundStyle(Theme.secondaryInk)
        }
        plainChoices
    }

    /// Don't allow and Allow once, and More for the wider allows, each saying what it covers.
    @ViewBuilder private var plainChoices: some View {
        let answers = [ApprovalPrompt.Choice.deny, .once].filter(approval.choices.contains)
        let wider = order.filter(isWider).reversed()
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                if !wider.isEmpty { more(Array(wider)) }
                Spacer(minLength: 16)
                buttons(answers)
            }
            // iPhone: the two answers side by side, full width, and More under them.
            VStack(spacing: 8) {
                HStack(spacing: 8) { buttons(answers, fill: true) }
                if !wider.isEmpty { more(Array(wider)) }
            }
            // At the accessibility sizes, where two side by side are wider than the card: one
            // under the next, in the same order.
            if dynamicTypeSize.isAccessibilitySize {
                VStack(spacing: 8) {
                    buttons(answers, fill: true)
                    if !wider.isEmpty { more(Array(wider)) }
                }
            }
        }
    }

    private func more(_ choices: [ApprovalPrompt.Choice]) -> some View {
        Menu {
            ForEach(choices, id: \.self) { choice in
                Button {
                    answer(choice)
                } label: {
                    Text(title(choice))
                    Text(verbatim: explanation(choice))
                }
            }
        } label: {
            Text("More")
        }
        .menuStyle(.button)
        .buttonStyle(.clickable(.bordered))
        .controlSize(cardButtonSize)
        .fixedSize()
        .accessibilityHint(Text("Allows more than this once"))
    }

    private var cardButtonSize: ControlSize {
        #if os(iOS)
            .regular
        #else
            .large
        #endif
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
            // What each wider allow covers, on both platforms, in place of a tooltip: iPhone has none.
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
            // A choice with a line under the buttons says it there, not in a tooltip too.
            let tip = scope(choice) == nil ? explanation(choice) : ""
            Group {
                if choice == .once {
                    button.defaultAnswerButton(fill: fill)
                } else {
                    button.cardButton(fill: fill)
                }
            }
            .tip(tip, hint: false)
            .accessibilityHint(Text(verbatim: explanation(choice)))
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
        case .once: return "Allow Once"
        case .session: return "Allow in This Chat"
        case .always: return "Always Allow"
        case .deny: return "Don't Allow"
        }
    }

    /// What a choice covers, from Hermes: `session` approves the command's kind for this session,
    /// `always` adds it to the agent's allow list for every session. On a folder or site, `once`
    /// allows it until the sandbox is switched off and `always` saves the rule.
    private func explanation(_ choice: ApprovalPrompt.Choice) -> String {
        switch (choice, approval.kind) {
        case (.once, .command): String(localized: "This time only.")
        case (.once, _): String(localized: "Until the sandbox is switched off.")
        case (.session, .command): String(localized: "Commands like this one, in this chat.")
        case (.session, _): String(localized: "For this chat.")
        case (.always, .command):
            String(localized: "Every chat with \(agentName), from now on.")
        case (.always, _): String(localized: "Saved as a rule for \(agentName).")
        case (.deny, _): String(localized: "Skips it. \(agentName) is told and carries on.")
        }
    }

    /// The line under the buttons for a choice that covers more than this once.
    private func scope(_ choice: ApprovalPrompt.Choice) -> String? {
        switch (choice, approval.kind) {
        case (.session, .command):
            String(localized: "Allow in This Chat: commands like this one.")
        case (.always, .command):
            String(localized: "Always Allow: every chat with \(agentName), from now on.")
        case (.always, _): String(localized: "Always Allow: saved as a rule for \(agentName).")
        case (.once, .folder), (.once, .site):
            String(localized: "Allow Once: until the sandbox is switched off.")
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

    /// What the empty message box says while an approval waits in its chat or room. Short: on the
    /// Mac, Allow once's button shows that Return picks it.
    static func placeholder(for approval: ApprovalPrompt) -> String {
        String(localized: "Answer the card above")
    }

    /// A digit from any script: Persian's digit row types ۱ and ۲.
    func pick(_ key: Character) -> Bool {
        guard let number = key.wholeNumberValue,
            let choice = choices.first(where: { $0.key?.wholeNumberValue == number })
        else { return false }
        answer(choice)
        return true
    }
}
