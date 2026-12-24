import HermesKit
import SwiftUI

/// A strip above the message box when the subscription a chat or room runs on is near a limit
/// (90% and up), or past it. The ✕ hides a warning until the next band (95%) or the limit
/// resets; a used-up limit stays, since replies won't come until then. The message box stays
/// usable: Hermes's numbers can be minutes old, and a fallback model may still answer.
/// In a chat with a model to switch, Switch Model at its end, and its text, open the model list
/// (`switching`), hung from the button; a room's has neither, its Bots having no one model.
struct PlanLimitNotice: View {
    /// The chat whose model list the notice opens, and whether it's open.
    struct Switching {
        let thread: ChatThread
        let agentName: String
        let isOpen: Binding<Bool>

        func open() { isOpen.wrappedValue = true }
    }

    let warning: PlanLimitWarning
    let text: String
    var switching: Switching? = nil
    @AppStorage(PlanLimitNotice.dismissedKey) private var dismissed = ""
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        if !isDismissed {
            Group {
                if dynamicTypeSize.isAccessibilitySize {
                    // Stacked: in a row Switch Model kept its width and the words got a word or
                    // less a line. Read in the row's order: the words, Switch Model, the ✕.
                    HStack(alignment: .top, spacing: 8) {
                        VStack(alignment: .leading, spacing: 6) {
                            words
                            switchButton
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        hideButton
                    }
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        words
                        switchButton
                        hideButton
                    }
                }
            }
            .padding(.leading, 14)
            // 8 beside the ✕, whose 22 pt frame pads its glyph; Switch Model's words end where the
            // icon starts, 14 from the edge. Without either, the text's room stays as it was.
            .padding(.trailing, warning.limit.isUsedUp && switching != nil ? 14 : 8)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .accessibilityElement(children: .contain)
        }
    }

    private var words: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: warning.limit.isUsedUp ? "xmark.octagon.fill" : "exclamationmark.triangle.fill")
                .zoomedFont(size: 12)
                .foregroundStyle(warning.limit.isUsedUp ? Theme.danger : Theme.needsYouInk)
                .accessibilityHidden(true)
            Text(text)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        // A click on the words opens the list too. VoiceOver reads them as text,
        // with Switch Model as the button after.
        .modifier(OpensModelList(action: switching?.open))
    }

    @ViewBuilder private var switchButton: some View {
        if let switching {
            Button(action: switching.open) {
                Text("Switch Model").touchTarget(width: 44, height: 16)
            }
            .buttonStyle(.clickable(.borderless))
            .scaledFont(size: 12.5, weight: .semibold)
            // Whole at its own width in the row; stacked, at the accessibility sizes, its own
            // width can be wider than the strip, so it wraps there.
            .fixedSize(horizontal: !dynamicTypeSize.isAccessibilitySize, vertical: true)
            .accessibilityHint(Text("Shows the models you can switch this chat to"))
            // From the button, whichever was clicked: it's what says "model".
            .modelListPopover(
                isPresented: switching.isOpen, thread: switching.thread, agentName: switching.agentName)
        }
    }

    @ViewBuilder private var hideButton: some View {
        if !warning.limit.isUsedUp {
            Button {
                dismissed = Self.adding(warning.dismissKey, to: dismissed)
            } label: {
                Image(systemName: "xmark")
                    .zoomedFont(size: 10, weight: .semibold)
                    .zoomedFrame(width: 22, height: 22)
                    .contentShape(Rectangle())
                    .touchTarget(width: 22, height: 22)
            }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(.secondary)
            .macTip("Hide", hint: false)
            .accessibilityLabel(Text("Hide this warning"))
        }
    }

    private var isDismissed: Bool { Self.isDismissed(warning, in: dismissed) }

    /// Hidden with its ✕. `list` is what `dismissedPlanLimits` holds.
    static func isDismissed(_ warning: PlanLimitWarning, in list: String) -> Bool {
        !warning.limit.isUsedUp && list.split(separator: "\n").contains { $0 == warning.dismissKey }
    }

    nonisolated static let dismissedKey = "dismissedPlanLimits"

    /// The newest keys only: a key stops mattering once its limit resets.
    static func adding(_ key: String, to list: String) -> String {
        (list.split(separator: "\n").map(String.init).suffix(19) + [key]).joined(separator: "\n")
    }
}

/// The notice's icon and text take a click or tap for the model list, with the pointing hand on
/// the Mac; nothing without one.
private struct OpensModelList: ViewModifier {
    let action: (() -> Void)?

    func body(content: Content) -> some View {
        if let action {
            content.contentShape(Rectangle()).onTapGesture(perform: action).clickable()
                .accessibilityElement(children: .combine)
        } else {
            content.accessibilityElement(children: .combine)
        }
    }
}

extension PlanLimitWarning {
    /// "You've used 91% of Anthropic's weekly limit. It resets Mon 07:59." A used-up limit says
    /// what to do only where Switch Model isn't beside it (`switchable`). While a fallback model
    /// answers the reply running (`onFallback`), it says so in place of when the Bot can reply.
    func chatText(agentName: String, switchable: Bool, onFallback: Bool = false, now: Date = .now) -> String {
        let limit = "\(provider)'s \(self.limit.name)"
        guard self.limit.isUsedUp else {
            let percent = min(99, Int(self.limit.usedPercent))
            guard let reset = resetText(now: now) else {
                return String(localized: "You've used \(percent)% of \(limit) limit.")
            }
            return String(localized: "You've used \(percent)% of \(limit) limit. It resets \(reset).")
        }
        if onFallback {
            let replying = String(localized: "\(agentName) is replying on a fallback model.")
            return String(localized: "\(limit) limit is used up.") + " " + replying
                + (switchable ? "" : " " + String(localized: "Or switch its model."))
        }
        switch (resetText(now: now), switchable) {
        case (let reset?, true):
            return String(localized: "\(limit) limit is used up. \(agentName) can reply again \(reset).")
        case (let reset?, false):
            return String(
                localized:
                    "\(limit) limit is used up. \(agentName) can reply again \(reset). Or switch its model."
            )
        case (nil, true):
            // Short, so it stays on as few lines as before Switch Model took its room; and a
            // fallback model may still answer, so it doesn't say the Bot can't.
            return String(localized: "\(limit) limit is used up.")
        case (nil, false):
            return String(localized: "\(limit) limit is used up. Switch \(agentName) to another model.")
        }
    }

    /// "You've used 91% of Anthropic's weekly limit, which Forge and Atlas run on. It resets Mon 07:59."
    func roomText(members: [String], now: Date = .now) -> String {
        let limit = "\(provider)'s \(self.limit.name)"
        let names = members.formatted(.list(type: .and))
        let reset = resetText(now: now)
        guard self.limit.isUsedUp else {
            let percent = min(99, Int(self.limit.usedPercent))
            let used =
                members.count == 1
                ? String(localized: "You've used \(percent)% of \(limit) limit, which \(names) runs on.")
                : String(localized: "You've used \(percent)% of \(limit) limit, which \(names) run on.")
            guard let reset else { return used }
            return used + " " + String(localized: "It resets \(reset).")
        }
        guard let reset else {
            return String(localized: "\(limit) limit is used up, so \(names) can't reply.")
        }
        return String(localized: "\(limit) limit is used up, so \(names) can't reply until \(reset).")
    }

    /// "at 15:59" today, "Mon 07:59" after.
    private func resetText(now: Date) -> String? {
        guard let resetsAt = limit.resetsAt, resetsAt > now else { return nil }
        let time = resetsAt.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDate(resetsAt, inSameDayAs: now) { return String(localized: "at \(time)") }
        return resetsAt.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }
}
