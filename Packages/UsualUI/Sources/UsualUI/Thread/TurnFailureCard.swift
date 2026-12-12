import HermesKit
import SwiftUI

/// A turn that ended without a whole reply (`TurnFailure`): what happened in plain words, Hermes's
/// own words under it, and one button. It stands where the turn's notice is, until something
/// follows it; ✕ leaves the notice. A reply you stopped keeps its "Stopped" line, with Carry On.
struct TurnFailureCard: View {
    let thread: ChatThread
    let failure: TurnFailure
    let agentName: String
    @Environment(\.openURL) private var openURL
    /// Set where the app can open its Model page over the chat; not in the ⌥Space panel.
    @Environment(\.modelSetup) private var modelSetup
    @State private var picksModel = false
    @State private var showsModelSetup = false
    @State private var picking = ModelPicking()

    var body: some View {
        if failure.reason == .stopped {
            VStack(spacing: 6) {
                NoticeLine(text: String(localized: "Stopped"))
                carryOnButton
                    .buttonStyle(.clickable(.bordered))
                    .controlSize(.small)
            }
            .frame(maxWidth: .infinity)
        } else {
            card
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Label {
                    Text(title)
                        .scaledFont(size: 13.5, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: symbol).foregroundStyle(Theme.needsYouInk)
                }
                .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Button {
                    thread.dismissFailure()
                } label: {
                    Image(systemName: "xmark")
                        .zoomedFont(size: 10, weight: .semibold)
                        .zoomedFrame(width: 22, height: 22)
                        .contentShape(Rectangle())
                        .touchTarget(width: 22, height: 22)
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(.secondary)
                .macTip("Dismiss", hint: false)
                .accessibilityLabel(Text("Dismiss"))
            }
            if let detail = shownDetail {
                Text(detail)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(8)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let hint = failure.hint(opensHermes: hermesPage != nil || opensModelPage) {
                Text(hint)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            actionRow
            if let code = failure.errorCode { ErrorCodeLine(code: code) }
        }
        .cardSurface()
        .modelPickingAlerts(picking, thread: thread)
    }

    /// The button, or the retry waiting for a limit with a way to call it off.
    @ViewBuilder private var actionRow: some View {
        if let retryAt = thread.retryAt {
            HStack(spacing: 8) {
                Label {
                    Text("Trying again at \(retryAt.formatted(date: .omitted, time: .shortened))")
                } icon: {
                    Image(systemName: "clock")
                }
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                Spacer(minLength: 0)
                Button("Cancel") { thread.cancelRetryAtReset() }
                    .cardButton()
                    .accessibilityHint(Text("Doesn't try again by itself"))
            }
        } else if let action = failure.action() {
            // The Model page opens whatever the chat's state.
            let unavailable = modelPage(for: action) == nil ? thread.failureActionUnavailable : nil
            button(for: action)
                .disabled(unavailable != nil)
                .tip(unavailable ?? "", hint: false)
        }
    }

    @ViewBuilder private func button(for action: TurnFailure.Action) -> some View {
        switch action {
        case .signInAgain, .updateKey:
            if let modelSetup = modelPage(for: action) {
                Button {
                    showsModelSetup = true
                } label: {
                    action == .signInAgain ? Text("Sign In Again") : Text("Update Key")
                }
                .cardButton(prominent: true)
                .accessibilityHint(Text("Opens what powers Hermes"))
                .sheet(isPresented: $showsModelSetup) { ModelSetupSheet(setup: modelSetup) }
            } else if let page = hermesPage {
                Button {
                    openURL(page)
                } label: {
                    action == .signInAgain ? Text("Sign In Again") : Text("Update Key")
                }
                .cardButton(prominent: true)
                .accessibilityHint(Text("Opens Hermes's settings on your gateway in the browser"))
            } else {
                tryAgainButton
            }
        case .openBilling(let url):
            Button("Add Credit") { openURL(url) }
                .cardButton(prominent: true)
                .accessibilityHint(Text("Opens the provider's billing page in the browser"))
        case .switchModel:
            Button("Switch Model") { picksModel = true }
                .cardButton(prominent: true)
                .disabled(thread.model == nil)
                .popover(isPresented: $picksModel, arrowEdge: .bottom) {
                    ModelList(thread: thread, agentName: agentName, agentDefault: nil, picking: picking) {
                        picksModel = false
                    }
                    #if os(iOS)
                        .presentationDetents([.medium, .large])
                    #endif
                    .task { await thread.loadModels() }
                }
        case .setUpModel:
            if let modelSetup = modelPage(for: action) {
                Button("Set Up Model") { showsModelSetup = true }
                    .cardButton(prominent: true)
                    .accessibilityHint(Text("Opens what powers Hermes"))
                    .sheet(isPresented: $showsModelSetup) { ModelSetupSheet(setup: modelSetup) }
            } else {
                tryAgainButton
            }
        case .tryAgain:
            tryAgainButton
        case .tryAgainAt(let date):
            Button("Continue When the Limit Resets") { thread.tryAgainAt(date) }
                .cardButton(prominent: true)
                .accessibilityHint(
                    Text("Sends your message again at \(date.formatted(date: .omitted, time: .shortened))"))
        case .carryOn:
            carryOnButton.cardButton(prominent: true)
        }
    }

    private var tryAgainButton: some View {
        Button("Try Again") { Task { await thread.tryAgainAfterFailure() } }
            .cardButton(prominent: true)
    }

    private var carryOnButton: some View {
        Button("Carry On") { thread.carryOn() }
            .disabled(!thread.canSend || thread.state.isRunning)
            .accessibilityHint(Text("Asks \(agentName) to go on from where the reply stopped"))
    }

    private var hermesPage: URL? { thread.hermesPage(for: failure) }

    /// The Model page, where Hermes has its routes. It signs in and keeps keys for the main Bot: a
    /// sign-in is shared with Bots made here, but another Bot's key is its own copy.
    private func modelPage(for action: TurnFailure.Action) -> ModelSetup? {
        guard let modelSetup, modelSetup.phase != .unsupported else { return nil }
        switch action {
        case .signInAgain, .setUpModel: return modelSetup
        case .updateKey: return thread.contactID == "default" ? modelSetup : nil
        default: return nil
        }
    }

    private var opensModelPage: Bool { failure.action().map { modelPage(for: $0) != nil } ?? false }

    private var title: String {
        failure.title() ?? String(localized: "\(agentName) couldn't reply.")
    }

    /// Hermes's words, unless they're all the title would say.
    private var shownDetail: String? {
        guard let detail = failure.detail, detail != title else { return nil }
        return detail
    }

    private var symbol: String {
        switch failure.reason {
        case .signIn: "person.crop.circle.badge.exclamationmark"
        case .billing: "creditcard"
        case .limit: "hourglass"
        case .model, .noModel: "cpu"
        case .cutOff, .stopped: "text.append"
        case .other: "exclamationmark.triangle"
        }
    }
}

/// A turn the gateway lost when it stopped partway through it. Hermes won't run it again, and
/// the chat's queue waits behind it until it's let go.
struct LostTurnCard: View {
    let turn: LostTurn
    var unavailable: String?
    let discard: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label {
                Text("Turn lost during restart")
                    .scaledFont(size: 13.5, weight: .semibold)
                    .foregroundStyle(Theme.ink)
            } icon: {
                Image(systemName: "exclamationmark.arrow.circlepath").foregroundStyle(Theme.needsYouInk)
            }
            .accessibilityAddTraits(.isHeader)
            let text = turn.text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                Text("“\(text)”")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(3)
            }
            Text(
                "The gateway restarted while the Bot was on this, so Hermes can't tell whether it finished, and won't run it again. Messages waiting behind it go once you discard it."
            )
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
            Button("Discard", action: discard)
                .cardButton(prominent: true)
                .disabled(unavailable != nil)
                .tip(unavailable ?? "", hint: unavailable != nil)
        }
        .cardSurface()
    }
}
