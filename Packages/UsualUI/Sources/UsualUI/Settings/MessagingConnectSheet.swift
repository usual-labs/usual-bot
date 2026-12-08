import CoreImage
import CoreImage.CIFilterBuiltins
import HermesKit
import SwiftUI

/// Connect Telegram or WhatsApp with Hermes's own steps: a link or code to open on the phone,
/// then Connect, which saves it and restarts Hermes after you say yes. Telegram can take a token
/// from @BotFather instead, in a masked field; it goes to Hermes and nowhere else.
struct MessagingConnectSheet: View {
    let apps: MessagingApps
    let platform: MessagingSetup.Platform
    /// The token would cross the network unencrypted, so it needs your say-so.
    let isUnencrypted: Bool
    let close: () -> Void

    private enum Way: Hashable {
        case newBot, token
    }

    @State private var setup: MessagingSetup?
    @State private var way = Way.newBot
    @State private var number = MessagingSetup.WhatsAppNumber.separate
    @State private var userIDs = ""
    @State private var token = ""
    @State private var allowsUnencrypted = false
    @State private var confirmsRestart = false
    @State private var isSaving = false
    @State private var tokenOutcome: MessagingRestart?
    @Environment(\.gatewayOnline) private var online
    @Environment(\.openURL) private var openURL

    private var name: String { platform == .telegram ? "Telegram" : "WhatsApp" }

    var body: some View {
        SheetForm(title: Text("Connect \(name)"), cancel: isDone ? nil : close, action: action, busy: busy) {
            Form {
                if platform == .telegram && (setup == nil || way == .token) {
                    Section {
                        Picker("How", selection: $way) {
                            Text("New bot").tag(Way.newBot)
                            Text("Bot token").tag(Way.token)
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                        .disabled(tokenOutcome != nil)
                    }
                }
                if way == .token {
                    tokenForm
                } else if let setup {
                    steps(setup)
                } else if platform == .whatsapp {
                    numberChoice
                } else {
                    Section {
                        Text("Telegram makes a new bot for Hermes. You open a link and tap Start.")
                    }
                }
                if let problem = apps.problem, way == .token {
                    Section { Text(problem).foregroundStyle(Theme.danger) }
                }
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 440, height: 520)
        #endif
        .alert("Connect \(name)?", isPresented: $confirmsRestart) {
            Button("Connect") { Task { await setup?.connect(allowedUserIDs: ids) } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Hermes restarts to start it.")
        }
        .onDisappear { setup?.cancel() }
    }

    // MARK: - Steps

    @ViewBuilder private func steps(_ setup: MessagingSetup) -> some View {
        switch setup.step {
        case .starting:
            Section {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Asking Hermes…").foregroundStyle(Theme.secondaryInk)
                }
            }
        case .waiting(let code, let link):
            Section {
                MessagingCode(text: code, label: Text("Code to scan in \(name)"))
                    .frame(maxWidth: .infinity)
                if let link {
                    Button("Open in Telegram") { openURL(link) }
                }
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Waiting for \(name)…").foregroundStyle(Theme.secondaryInk)
                }
            } footer: {
                if platform == .telegram {
                    Text("Scan it with your phone's camera, or open it here, then tap Start in Telegram.")
                } else {
                    Text("In WhatsApp, open Settings › Linked Devices › Link a Device, and scan it.")
                }
            }
        case .linked(let linkedName, let ownerID):
            Section {
                if let linkedName { Text("Linked: \(linkedName)") } else { Text("Linked.") }
                if platform == .telegram {
                    TextField("Your Telegram user ID", text: $userIDs, prompt: Text("123456789"))
                        .onAppear { if userIDs.isEmpty, let ownerID { userIDs = ownerID } }
                }
            } footer: {
                if platform == .telegram {
                    Text("Only these IDs can message it. Others ask, and you approve them here.")
                } else {
                    Text("Connect saves it, and Hermes restarts.")
                }
            }
        case .connecting:
            Section {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Connecting…").foregroundStyle(Theme.secondaryInk)
                }
            }
        case .done(let outcome):
            Section { Text(Self.outcome(outcome, name: name)) }
        case .failed(let reason):
            Section {
                Text(reason)
                Button("Start Again") { Task { await setup.start() } }.disabled(!online)
            }
        }
    }

    private var numberChoice: some View {
        Section {
            Picker("Number", selection: $number) {
                Text("A separate number").tag(MessagingSetup.WhatsAppNumber.separate)
                Text("My own number").tag(MessagingSetup.WhatsAppNumber.own)
            }
            .pickerStyle(.inline)
            .labelsHidden()
        } header: {
            Text("Which number answers?")
        } footer: {
            Text("With your own number, you message yourself to reach Hermes.")
        }
    }

    @ViewBuilder private var tokenForm: some View {
        if let tokenOutcome {
            Section { Text(Self.outcome(tokenOutcome, name: name)) }
        } else {
            Section {
                SecureField("Bot token", text: $token)
                    .autocorrectionDisabled()
                TextField("Your Telegram user ID", text: $userIDs, prompt: Text("123456789"))
            } footer: {
                Text("Get a token from @BotFather in Telegram. Only these IDs can message the bot.")
            }
            if isUnencrypted {
                Section { UnencryptedConsent(isAllowed: $allowsUnencrypted) }
            }
        }
    }

    // MARK: - The button

    private var isDone: Bool {
        if tokenOutcome != nil { return true }
        if case .done = setup?.step { return true }
        return false
    }

    private var action: SheetAction? {
        if isDone { return SheetAction(title: "Done", perform: close) }
        if way == .token {
            let ready =
                !token.trimmingCharacters(in: .whitespaces).isEmpty && !ids.isEmpty
                && (!isUnencrypted || allowsUnencrypted)
            return SheetAction(title: "Connect", isEnabled: ready && online && !isSaving, perform: saveToken)
        }
        guard let setup else {
            return SheetAction(
                title: platform == .telegram ? "Get Link" : "Show Code", isEnabled: online, perform: start)
        }
        if case .linked = setup.step {
            let ready = platform == .whatsapp || !ids.isEmpty
            return SheetAction(title: "Connect", isEnabled: ready && online) { confirmsRestart = true }
        }
        return nil
    }

    private var busy: LocalizedStringKey? {
        if isSaving { return "Connecting…" }
        return nil
    }

    private func start() {
        let setup = apps.setup(platform, number: number)
        self.setup = setup
        Task { await setup.start() }
    }

    private func saveToken() {
        isSaving = true
        let token = token
        Task {
            tokenOutcome = await apps.connectTelegram(token: token, userIDs: ids)
            if tokenOutcome != nil { self.token = "" }
            isSaving = false
        }
    }

    /// Telegram user IDs, as typed: numbers, split at commas or spaces.
    private var ids: [String] {
        userIDs.split(whereSeparator: { $0 == "," || $0.isWhitespace }).map(String.init)
            .filter { $0.allSatisfy(\.isNumber) }
    }

    static func outcome(_ outcome: MessagingRestart, name: String) -> String {
        switch outcome {
        case .applied: String(localized: "\(name) is connected.")
        case .restarting: String(localized: "\(name) is connected. Hermes is restarting to start it.")
        case .needsRestart(let reason?):
            String(localized: "Saved, but Hermes didn't restart: \(reason). Restart Hermes to start \(name).")
        case .needsRestart(nil): String(localized: "Saved. \(name) starts when Hermes restarts.")
        }
    }
}

/// A link or pairing code as a QR code, dark on light so phones read it.
struct MessagingCode: View {
    let text: String
    let label: Text

    var body: some View {
        if let image = Self.image(for: text) {
            Image(image, scale: 1, label: label)
                .interpolation(.none)
                .resizable()
                .scaledToFit()
                .frame(width: 180, height: 180)
                .padding(16)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
        } else {
            Text("Usual Bot couldn't draw the code.").foregroundStyle(Theme.secondaryInk)
        }
    }

    static func image(for text: String) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        return CIContext().createCGImage(output, from: output.extent)
    }
}
