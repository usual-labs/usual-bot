import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// Ask Hermes: a message to the main Bot for setup the app has no screen of its own for. It opens
/// on a short list of prepared messages, or on the message a caller wrote (`askHermes(_:)`), which
/// you can change before Send puts it in the main Bot's chat and opens that chat.
struct AskHermesSheet: View {
    let model: AppModel
    let close: () -> Void
    let sent: () -> Void

    /// Where it opened: the list, or straight on a caller's message.
    private let opensOnMessage: Bool
    @State private var message: String
    @State private var command: String?
    @State private var isWriting: Bool
    @State private var isSending = false
    @State private var problem: String?

    init(model: AppModel, request: AskHermesRequest, close: @escaping () -> Void, sent: @escaping () -> Void) {
        self.model = model
        self.close = close
        self.sent = sent
        opensOnMessage = request.message != nil
        _message = State(initialValue: request.message ?? "")
        _command = State(initialValue: request.command)
        _isWriting = State(initialValue: request.message != nil)
    }

    var body: some View {
        SheetForm(
            title: Text("Ask Hermes"),
            back: isWriting && !opensOnMessage
                ? SheetBack(label: Text("Back to the list")) { isWriting = false } : nil,
            cancel: close,
            action: isWriting ? SheetAction(title: "Send", isEnabled: canSend, perform: send) : nil,
            busy: isSending ? "Sending…" : nil
        ) {
            Form {
                if isWriting { writing } else { topics }
            }
        }
        .task { model.prepareAskHermes() }
    }

    // MARK: - The list

    private var topics: some View {
        Section {
            ForEach(AskHermesTopic.allCases) { topic in
                Button {
                    message = model.askHermesMessage(topic)
                    command = topic.command
                    problem = nil
                    isWriting = true
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: topic.symbol)
                            .frame(width: 24)
                            .foregroundStyle(Theme.secondaryInk)
                            .accessibilityHidden(true)
                        Text(topic.title).foregroundStyle(Theme.ink)
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.forward")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.secondaryInk)
                            .accessibilityHidden(true)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.clickable(.plain))
            }
        } header: {
            Text("What should Hermes set up?")
        } footer: {
            Text("Your main Bot does it in its chat. You see the message first.")
        }
    }

    // MARK: - The message

    @ViewBuilder private var writing: some View {
        Section {
            TextEditor(text: $message)
                .frame(minHeight: 120)
                .textInputTint()
                .accessibilityLabel(Text("Message"))
        } header: {
            Text("This goes to your main Bot. Change it if you like.")
        }
        Section {
            Label("It may run commands on \(machine). You approve each one.", systemImage: "terminal")
            if model.hasSecretTool {
                Label("Keys go in a private card, never in the chat.", systemImage: "key")
            } else {
                Label(
                    "Install the Usual Bot plugin, so keys go in a private card, not the chat.",
                    systemImage: "key")
            }
        }
        .foregroundStyle(Theme.secondaryInk)
        // Settings › Gateway's own row, with its Install or Update.
        if !model.hasSecretTool, let plugin = pluginRow {
            Section {
                WorthDoingRow(model: model, row: plugin) { drafted in
                    message = drafted
                    isWriting = true
                }
            }
        }
        if let sandbox {
            Section {
                Text("Your main Bot runs commands in \(sandbox.displayName), so it can't change Hermes.")
                if let command {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Run this on \(machine) instead:")
                        Text(command)
                            .font(.system(.callout, design: .monospaced))
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 8))
                        CopyButton(command: command, label: "Copy")
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        if let status { Section { status } }
        if let problem {
            Section { Text(problem).foregroundStyle(Theme.danger) }
        }
    }

    /// The main Bot paused, hidden or missing, or Hermes offline: what's wrong and one thing to do.
    private var status: AnyView? {
        switch model.mainBotState {
        case .ready(let bot):
            guard model.link.isOnline else { return AnyView(Text("The gateway is offline. Send once it's back.")) }
            // A reply running: the message waits in the chat's queue (`sendFromShortcut`).
            guard model.thread(for: bot).canQueue else { return nil }
            return AnyView(Text("\(bot.name) is replying. Your message goes next."))
        case .paused(let bot):
            return AnyView(
                HStack {
                    Text("\(bot.name) is paused. Messages still reach it.")
                    Spacer(minLength: 8)
                    Button("Resume") { Task { await model.resumeBot(bot) } }
                        #if os(iOS)
                            .buttonStyle(.borderless)
                        #endif
                })
        case .hidden(let bot):
            return AnyView(
                HStack {
                    Text("\(bot.name), your main Bot, is hidden.")
                    Spacer(minLength: 8)
                    Button("Show") { show(bot) }
                        .accessibilityLabel(Text("Show \(bot.name)"))
                        #if os(iOS)
                            .buttonStyle(.borderless)
                        #endif
                })
        case .missing:
            return AnyView(Text("Your main Bot hasn't loaded yet. Try again soon."))
        }
    }

    private var canSend: Bool {
        guard model.link.isOnline, !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return false
        }
        switch model.mainBotState {
        case .ready, .paused: return true
        case .hidden, .missing: return false
        }
    }

    private var pluginRow: WorthDoing? {
        model.worthDoing.first {
            switch $0 {
            case .pluginMissing, .pluginBroken, .usualPluginUpdate: true
            default: false
            }
        }
    }

    /// Where the main Bot's commands run, when that isn't the gateway's own computer.
    private var sandbox: TerminalBackend? {
        model.mainBotTerminal.flatMap { $0.isLocal ? nil : $0 }
    }

    private var machine: String {
        model.activeGateway?.displayName ?? String(localized: "your Hermes")
    }

    private func send() {
        isSending = true
        problem = nil
        let text = message
        Task {
            do {
                try await model.sendAskHermes(text)
                sent()
            } catch {
                problem = error.localizedDescription
            }
            isSending = false
        }
    }

    private func show(_ bot: Contact) {
        Task {
            do {
                try await model.showBot(bot)
            } catch {
                problem = String(localized: "\(bot.name) couldn't be shown. \(error.localizedDescription)")
            }
        }
    }
}

extension View {
    /// Shows Ask Hermes here when something asks (`AppModel.askHermes(_:)`). On the Mac, only the
    /// window in front does, and Send brings the main window forward to the chat. `isActive` false
    /// leaves it to a sheet above this view. `sent` runs once the sheet has gone after Send.
    func asksHermes(model: AppModel, isActive: Bool = true, sent: @escaping () -> Void = {}) -> some View {
        modifier(AsksHermes(model: model, isActive: isActive, sent: sent))
    }
}

private struct AsksHermes: ViewModifier {
    let model: AppModel
    let isActive: Bool
    let sent: () -> Void
    /// What's on screen. Kept apart from the request, so the sheet stays up once its own window
    /// isn't key any more (a Mac sheet takes the key itself).
    @State private var shown: AskHermesRequest?
    /// The request on screen, still known once the sheet has let go of it.
    @State private var shownID: AskHermesRequest.ID?
    /// Send closed it: `sent` waits for the sheet to go, so iPhone's Settings can close after it.
    @State private var didSend = false
    #if os(macOS)
        @Environment(\.appearsActive) private var appearsActive
        @Environment(\.openWindow) private var openWindow
    #endif

    func body(content: Content) -> some View {
        content
            .sheet(item: $shown, onDismiss: dismissed) { request in
                AskHermesSheet(
                    model: model, request: request, close: { shown = nil },
                    sent: {
                        didSend = true
                        shown = nil
                    }
                )
                #if os(macOS)
                    // Fits inside Settings' window, which is 640 by 560.
                    .zoomedFrame(width: 480, height: 500)
                #else
                    .appPreferences()
                #endif
            }
            .onChange(of: model.askHermesRequest, initial: true) { take() }
            .onChange(of: isActive) { take() }
            #if os(macOS)
                .onChange(of: appearsActive) { take() }
            #endif
    }

    private var isInFront: Bool {
        #if os(macOS)
            isActive && appearsActive
        #else
            isActive
        #endif
    }

    /// One at a time: a request made while one is up waits until that one closes.
    private func take() {
        guard let request = model.askHermesRequest else {
            shown = nil
            return
        }
        guard shown == nil, isInFront, request.id != shownID else { return }
        shownID = request.id
        shown = request
    }

    /// Gone: sent, cancelled, swiped away or closed with Esc. Its request goes with it; one that
    /// came meanwhile shows next.
    private func dismissed() {
        if model.askHermesRequest?.id == shownID { model.askHermesRequest = nil }
        shownID = nil
        take()
        guard didSend else { return }
        didSend = false
        #if os(macOS)
            showMainWindow()
        #endif
        sent()
    }

    #if os(macOS)
        /// The chat opens in the main window, which may be behind Settings, or closed.
        private func showMainWindow() {
            NSApp.activate()
            if let window = NSApp.windows.first(where: { $0.identifier?.rawValue.hasPrefix("main") == true }) {
                window.makeKeyAndOrderFront(nil)
            } else {
                openWindow(id: "main")
            }
        }
    #endif
}

/// Settings › Connection's way in: one row, in a section of its own.
struct AskHermesSection: View {
    let model: AppModel

    var body: some View {
        Section {
            Button("Ask Hermes") { model.askHermes() }
                .foregroundStyle(Theme.ink)
        } footer: {
            Text("Your main Bot sets up what Usual Bot has no screen for.")
        }
    }
}
