#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// Add iPhone (Settings › Gateway, and Usual Bot › Add iPhone…): the Hermes in use as a
    /// setup code for the iPhone's Scan Code or Camera, and whether the iPhone can use it. The code
    /// holds the address and name, never the sign-in.
    struct AddPhoneSheet: View {
        let model: AppModel
        let done: () -> Void
        /// What Hermes said about its sign-in; `nil` while asking.
        @State private var signIn: SignInCheck?

        enum SignInCheck {
            case on
            case off
            case noAnswer
        }

        var body: some View {
            VStack(spacing: 16) {
                VStack(spacing: 6) {
                    Text("Add your iPhone")
                        .scaledFont(size: 20, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text("Open Usual Bot on your iPhone and tap Scan Code.")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.center)
                }
                if let saved = model.activeGateway {
                    code(for: GatewaySetup(address: saved.address, name: saved.name))
                    VStack(spacing: 0) {
                        reachRow(saved)
                        Divider().padding(.leading, 40)
                        signInRow
                    }
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                } else {
                    Text("Sign in to Hermes on this Mac first.")
                        .foregroundStyle(Theme.secondaryInk)
                        .frame(maxHeight: .infinity)
                }
                Spacer(minLength: 0)
                HStack {
                    Spacer()
                    Button("Later", action: done)
                        .keyboardShortcut(.cancelAction)
                    Button("Done", action: done)
                        .keyboardShortcut(.defaultAction)
                        .buttonStyle(.inkProminent)
                }
            }
            .padding(20)
            // Shorter than Settings' 560-point pages, so the sheet stays inside the window.
            .zoomedFrame(width: 420, height: 520)
            .background(Theme.window)
            .task(id: model.activeGateway?.address) {
                signIn = nil
                guard model.activeGateway != nil else { return }
                let answer = await model.probeActiveGateway()
                signIn = answer.map { $0.signInRequired ? .on : .off } ?? .noAnswer
            }
        }

        @ViewBuilder private func code(for setup: GatewaySetup) -> some View {
            if let image = SetupCode.image(for: setup) {
                Image(image, scale: 1, label: Text("Setup code for \(setup.name ?? setup.host)"))
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 160, height: 160)
                    // Dark on light, with a margin, in dark mode too: cameras read it that way.
                    .padding(14)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
            } else {
                Text("Usual Bot couldn't draw the code. Type the address on the iPhone instead.")
                    .foregroundStyle(Theme.secondaryInk)
                    .multilineTextAlignment(.center)
            }
        }

        private func reachRow(_ saved: SavedGateway) -> some View {
            let reach = GatewayReach(saved.address)
            let detail: LocalizedStringKey =
                switch reach {
                case .tailnet: "Over Tailscale"
                case .localNetwork: "On your local network"
                case .internet: "Over the internet, encrypted"
                case .thisMachineOnly: "In Hermes, turn on Web Access"
                }
            return CheckRow(
                state: reach.reachesOtherDevices ? .ok : .problem,
                title: reach.reachesOtherDevices
                    ? Text("iPhone can reach \(saved.displayName)")
                    : Text("iPhone can't reach \(saved.address.displayName)"),
                detail: Text(detail))
        }

        @ViewBuilder private var signInRow: some View {
            switch signIn {
            case nil:
                CheckRow(state: .checking, title: Text("Checking sign-in…"), detail: nil)
            case .on:
                CheckRow(state: .ok, title: Text("Sign-in is on"), detail: Text("Each device signs in once"))
            case .off:
                CheckRow(state: .problem, title: Text("Sign-in is off"), detail: Text("In Hermes, turn on Web Access"))
            case .noAnswer:
                CheckRow(
                    state: .problem, title: Text("Couldn't check sign-in"),
                    detail: Text("Hermes didn't answer. Check that it's running."))
            }
        }
    }

    /// Usual Bot › Add iPhone…: the same as Settings' sheet, in a window of its own.
    public struct AddPhoneWindow: View {
        /// The window's scene ID, for `openWindow`.
        public static let id = "add-iphone"

        let model: AppModel
        @Environment(\.dismissWindow) private var dismissWindow

        public init(model: AppModel) {
            self.model = model
        }

        public var body: some View {
            AddPhoneSheet(model: model) { dismissWindow(id: Self.id) }
                .appPreferences()
        }
    }

    /// One line of Add iPhone's checks: a mark, what's true, and what to do when it isn't.
    private struct CheckRow: View {
        enum Mark {
            case checking
            case ok
            case problem
        }

        let state: Mark
        let title: Text
        let detail: Text?

        var body: some View {
            HStack(alignment: .top, spacing: 10) {
                Group {
                    switch state {
                    case .checking:
                        ProgressView().controlSize(.small)
                    case .ok:
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.online)
                    case .problem:
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.needsYouInk)
                    }
                }
                .frame(width: 20, height: 20)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    title.foregroundStyle(Theme.ink)
                    if let detail {
                        detail
                            .scaledFont(size: 12)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .accessibilityElement(children: .combine)
        }
    }
#endif
