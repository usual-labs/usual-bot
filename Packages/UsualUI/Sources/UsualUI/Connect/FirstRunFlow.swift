import HermesKit
import SwiftUI

/// Signed out, with nobody signed in: the Welcome screen and where its rows go, each with Back.
/// Add Gateway skips it for the address screen.
struct FirstRunFlow<Options: View>: View {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter
    @ViewBuilder let options: () -> Options
    /// The screens over the Welcome screen, last on top.
    @State private var steps: [FirstRunStep]

    init(model: AppModel, presenter: any SignInPresenter, @ViewBuilder options: @escaping () -> Options) {
        self.model = model
        self.presenter = presenter
        self.options = options
        // A sign-in under way, or a gateway that asked you to sign in again, belongs on the address screen.
        var signingIn = false
        if case .signingIn = model.session { signingIn = true }
        _steps = State(initialValue: signingIn || model.problem != nil ? [.address(.hermes)] : [])
    }

    var body: some View {
        Group {
            switch steps.last {
            case nil:
                WelcomeView(model: model, presenter: presenter, choose: choose)
            case .address(let reason):
                ConnectView(model: model, presenter: presenter, note: note(for: reason), back: back, options: options)
            case .getHermes:
                #if os(macOS)
                    GetHermesView(model: model, presenter: presenter, back: back)
                #else
                    HermesOnComputerView(model: model, enterAddress: { steps.append(.address($0)) }, back: back)
                #endif
            }
        }
        // A setup code, the Connect card or Get Hermes started a sign-in: it shows, and ends, on the
        // address screen, where Back is.
        .onChange(of: model.session) { _, session in
            guard case .signingIn = session, !isOnAddress else { return }
            steps.append(.address(model.firstRunPath == .moving ? .moving : .hermes))
        }
    }

    private var isOnAddress: Bool {
        if case .address = steps.last { return true }
        return false
    }

    private func choose(_ path: FirstRunPath) {
        model.firstRunPath = path
        switch path {
        case .hermes: steps.append(.address(.hermes))
        case .moving: startMoving()
        case .new: steps.append(.getHermes)
        }
    }

    /// "I'm moving from another bot". Moving needs a Hermes to move into, so for now it's the address
    /// screen with a line saying so; bringing the bot over comes after sign-in.
    private func startMoving() {
        steps.append(.address(.moving))
    }

    private func back() {
        if case .signingIn = model.session { model.cancelSignIn() }
        model.dismissProblem()
        if !steps.isEmpty { steps.removeLast() }
        if steps.isEmpty { model.firstRunPath = nil }
    }

    private func note(for reason: FirstRunAddressReason) -> ConnectNote? {
        switch reason {
        case .hermes:
            return nil
        case .moving:
            return ConnectNote(text: "Connect to Hermes first. Then bring your bot over.")
        case .cloud:
            return ConnectNote(
                text: "Paste your Hermes Cloud machine's address from Nous Portal.",
                link: (title: "Open Nous Portal", url: FirstRunLinks.nousPortal))
        case .server:
            return ConnectNote(
                text: "Once Hermes runs on your server, paste its address.",
                link: (title: "Open the Guide", url: FirstRunLinks.hermesGuide))
        }
    }
}

/// A screen over the Welcome screen.
enum FirstRunStep: Hashable {
    case address(FirstRunAddressReason)
    /// Get Hermes on the Mac, "Hermes runs on a computer" on iPhone.
    case getHermes
}

/// Why the address screen shows, which picks its line.
enum FirstRunAddressReason: Hashable {
    case hermes
    case moving
    case cloud
    case server
}
