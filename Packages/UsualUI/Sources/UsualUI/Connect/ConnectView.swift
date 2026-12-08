import HermesKit
import SwiftUI

/// The address screen: type the gateway's address, or scan it (iPhone) or read it from a picture
/// (Mac), then finish signing in in the browser. `options` are the app's own settings for reaching
/// it, such as the iPhone's built-in Tailscale.
struct ConnectView<Options: View>: View {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter
    /// Why the Welcome screen sent you here, in place of the line under the title.
    var note: ConnectNote?
    /// Back to the Welcome screen's step before this one.
    var back: (() -> Void)?
    @ViewBuilder let options: () -> Options

    @FocusState private var addressFocused: Bool

    var body: some View {
        // A form scrolls, so the keyboard can't hide the button or a problem under the field.
        Form {
            Section {
            } header: {
                heading
            }
            if case .signingIn(let gateway) = model.session {
                Section { waiting(for: gateway) }
            } else {
                Section {
                    TextField(
                        "Gateway address", text: $model.gatewayInput,
                        prompt: Text("100.64.0.1:9119 or hermes.example.com")
                    )
                    .textInputTint()
                    .autocorrectionDisabled()
                    #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                    #endif
                    .focused($addressFocused)
                    .onSubmit(signIn)
                    options()
                } footer: {
                    if let problem = model.problem {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(problem).foregroundStyle(Theme.danger)
                            if let code = model.problemCode { ErrorCodeLine(code: code) }
                        }
                    }
                }
                Section {
                } footer: {
                    VStack(spacing: 12) {
                        signInButton
                        // Or the address from another device's setup code, asked about before use.
                        #if os(iOS)
                            SetupScanButton(model: model)
                        #else
                            SetupPictureReader(model: model)
                        #endif
                        if model.returnGatewayID != nil {
                            // Add Gateway brought you here from a gateway you can go back to.
                            Button("Cancel", action: model.cancelAddingGateway)
                                .buttonStyle(.clickable(.borderless))
                                .foregroundStyle(Theme.secondaryInk)
                        }
                    }
                }
            }
            Section {
            } footer: {
                IndependentLine()
            }
        }
        .formStyle(.grouped)
        .thinScroller()
        #if os(macOS)
            .readsSetupCodeDrops(model)
        #endif
        .scrollDismissesKeyboard(.interactively)
        .zoomedFrame(maxWidth: 480)
        .frame(maxWidth: .infinity)
        .onAppear { addressFocused = true }
    }

    private var heading: some View {
        VStack(spacing: 6) {
            if let back {
                // In the page, not over it: the Mac's window buttons sit in the top corner.
                Button(action: back) {
                    Label("Back", systemImage: "chevron.left")
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            HermesMark().zoomedFrame(width: 96, height: 96).padding(.bottom, 18)
            Text(isAdding ? "Add a Gateway" : "Connect to Hermes")
                .scaledFont(size: 22, weight: .semibold)
                .foregroundStyle(Theme.ink)
            Group {
                if let note {
                    Text(note.text)
                } else {
                    Text(
                        isAdding
                            ? "Sign in to another Hermes gateway. You can switch between them at any time."
                            : "Sign in to your Hermes gateway to see your Bots."
                    )
                }
            }
            .scaledFont(size: 14)
            .foregroundStyle(Theme.secondaryInk)
            .multilineTextAlignment(.center)
            if let link = note?.link {
                Link(destination: link.url) { Text(link.title) }
                    .scaledFont(size: 14, weight: .medium)
                    .foregroundStyle(Theme.ink)
            }
        }
        .textCase(nil)
        .frame(maxWidth: .infinity)
        .padding(.top, back == nil ? 32 : 12)
        .padding(.bottom, 8)
    }

    private var isAdding: Bool { model.returnGatewayID != nil }

    private var signInButton: some View {
        Button(action: signIn) {
            Text("Sign in with browser")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.inkProminent)
        .buttonBorderShape(.capsule)
        .controlSize(.large)
        .disabled(model.gatewayInput.trimmingCharacters(in: .whitespaces).isEmpty)
    }

    private func waiting(for gateway: GatewayAddress) -> some View {
        VStack(spacing: 14) {
            ProgressView()
                .controlSize(.small)
            Text("Finish signing in to \(gateway.displayName) in your browser.")
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button("Cancel", action: model.cancelSignIn)
                .buttonStyle(.clickable(.bordered))
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    private func signIn() {
        guard !model.gatewayInput.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        model.signIn(presenter: presenter)
    }
}

/// A line over the address screen saying why you're there, and maybe where to find the address.
struct ConnectNote {
    let text: LocalizedStringKey
    var link: (title: LocalizedStringKey, url: URL)?
}

/// The Hermes doodle, the app's icon character, drawn without a background.
struct HermesMark: View {
    var body: some View {
        (AvatarArt.resource("hermes-mark") ?? Image(systemName: "person.crop.circle"))
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .accessibilityHidden(true)
    }
}

/// What shows while the app reads the saved sign-in at launch: the mark on the window colour,
/// where the iPhone launch screen put it, so launching looks like one still picture.
struct SplashView: View {
    var body: some View {
        HermesMark()
            .zoomedFrame(width: 120, height: 120)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.window)
            .ignoresSafeArea()
    }
}
