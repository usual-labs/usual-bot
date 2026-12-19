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
        // Bring Over's Connect or Get Hermes, before sign-in.
        .onChange(of: model.requestedWelcomeStep) { _, step in
            guard let step else { return }
            model.requestedWelcomeStep = nil
            model.firstRunPath = .moving
            switch step {
            case .connect: if !isOnAddress { steps.append(.address(.moving)) }
            case .getHermes: steps.append(.getHermes)
            }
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

    /// "I'm moving from another bot": Bring Over, whose first step connects Hermes or gets it
    /// (`requestedWelcomeStep`). Signing in brings it back (`AppModel.startAfterSignIn`).
    private func startMoving() {
        model.requestedBringOver = true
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
            return ConnectNote(text: "Connect to Hermes, then bring your bot over.")
        case .cloud:
            return ConnectNote(
                text: "Paste your Hermes Cloud machine's address from Nous Portal.",
                link: (title: "Open Nous Portal", url: FirstRunLinks.nousPortal))
        case .server:
            return ConnectNote(
                text: "Start Hermes on your other computer, then enter its address.",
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
