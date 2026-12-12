import HermesKit
import SwiftUI

/// One step of a Bring Over plan: its number, or a check once it's done, then what it is.
struct BringOverStep<Trailing: View, Below: View>: View {
    let number: Int
    var isDone = false
    let title: Text
    var detail: Text?
    @ViewBuilder var trailing: () -> Trailing
    @ViewBuilder var below: () -> Below

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                Circle().fill(isDone ? Theme.online : Theme.selection)
                if isDone {
                    Image(systemName: "checkmark")
                        .scaledFont(size: 12, weight: .bold)
                        .foregroundStyle(.white)
                } else {
                    Text(verbatim: "\(number)")
                        .scaledFont(size: 13, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                }
            }
            .zoomedFrame(width: 24, height: 24)
            .accessibilityElement()
            .accessibilityLabel(isDone ? Text("Done") : Text("Step \(number)"))
            VStack(alignment: .leading, spacing: 4) {
                title.foregroundStyle(Theme.ink)
                if let detail {
                    detail
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                }
                below()
            }
            // The row's line starts under the title, not under a trailing button's text.
            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
            Spacer(minLength: 8)
            trailing()
        }
        .padding(.vertical, 2)
    }
}

extension BringOverStep where Below == EmptyView {
    init(
        number: Int, isDone: Bool = false, title: Text, detail: Text? = nil,
        @ViewBuilder trailing: @escaping () -> Trailing
    ) {
        self.init(
            number: number, isDone: isDone, title: title, detail: detail, trailing: trailing, below: { EmptyView() })
    }
}

extension BringOverStep where Below == EmptyView, Trailing == EmptyView {
    init(number: Int, isDone: Bool = false, title: Text, detail: Text? = nil) {
        self.init(
            number: number, isDone: isDone, title: title, detail: detail, trailing: { EmptyView() },
            below: { EmptyView() })
    }
}

/// Step 1, Hermes: connected, or Connect and Get Hermes from whoever opened Bring Over.
struct HermesStep: View {
    let model: AppModel
    let connect: (() -> Void)?
    let getHermes: (() -> Void)?

    var body: some View {
        if model.isSignedIn {
            BringOverStep(
                number: 1, isDone: true, title: Text("Hermes"),
                detail: Text("Connected to \(model.activeGateway?.displayName ?? String(localized: "Hermes"))"))
        } else {
            BringOverStep(number: 1, title: Text("Hermes"), detail: Text("Connect yours, or get it first")) {
                EmptyView()
            } below: {
                HStack(spacing: 8) {
                    if let connect {
                        Button("Connect", action: connect)
                            .buttonStyle(.clickable(.borderedProminent))
                    }
                    if let getHermes {
                        Button("Get Hermes", action: getHermes)
                            .buttonStyle(.clickable(.bordered))
                    }
                }
                .controlSize(.small)
                .padding(.top, 4)
            }
        }
    }
}

/// Copy, then Copied for a moment.
struct BringOverCopyButton: View {
    let text: String
    /// What VoiceOver says it copies.
    let label: Text
    @State private var copied = false

    var body: some View {
        Button {
            ReportPasteboard.copy(text)
            copied = true
        } label: {
            Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
        }
        .buttonStyle(.clickable(.bordered))
        .controlSize(.small)
        .accessibilityLabel(copied ? Text("Copied") : label)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}

/// The main Bot hidden, paused or missing: what's wrong, and the one thing to do about it.
struct MainBotNotice: View {
    let model: AppModel
    @State private var isFixing = false
    @State private var problem: String?

    var body: some View {
        let state = model.mainBotState
        if let text = state.bringOverProblem {
            Section {
                Text(text).foregroundStyle(Theme.ink)
                HStack(spacing: 8) {
                    Button(fixTitle(state)) { fix(state) }
                        .buttonStyle(.clickable(.bordered))
                        .disabled(isFixing)
                    if isFixing { ProgressView().controlSize(.small) }
                }
                if let problem { Text(problem).foregroundStyle(Theme.danger) }
            }
        }
    }

    private func fixTitle(_ state: MainBotState) -> LocalizedStringKey {
        switch state {
        case .hidden(let bot): "Show \(bot.name)"
        case .paused(let bot): "Resume \(bot.name)"
        case .missing, .ready: "Check Again"
        }
    }

    private func fix(_ state: MainBotState) {
        problem = nil
        switch state {
        case .hidden(let bot):
            isFixing = true
            Task {
                defer { isFixing = false }
                do { try await model.showBot(bot) } catch { problem = AppModel.describe(error) }
            }
        case .paused(let bot):
            isFixing = true
            Task {
                await model.resumeBot(bot)
                isFixing = false
            }
        case .missing:
            model.reconnect()
        case .ready:
            break
        }
    }
}

/// A file added to Bring Over, with a way to take it out again.
struct BringOverFileRow: View {
    let name: String
    var problem: String?
    let remove: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "doc")
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                if let problem {
                    Text(problem)
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.danger)
                }
            }
            Spacer(minLength: 8)
            Button("Remove", systemImage: "xmark.circle.fill", action: remove)
                .labelStyle(.iconOnly)
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.secondaryInk)
                .macTip("Remove", hint: false)
                .accessibilityLabel(Text("Remove \(name)"))
        }
    }
}

/// A count in the preview: an icon, what it is, and how many.
struct BringOverCountRow: View {
    let icon: String
    let title: Text
    let detail: Text

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .foregroundStyle(Theme.ink)
                .zoomedFrame(width: 24)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                title.foregroundStyle(Theme.ink)
                detail.scaledFont(size: 13).foregroundStyle(Theme.secondaryInk)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
