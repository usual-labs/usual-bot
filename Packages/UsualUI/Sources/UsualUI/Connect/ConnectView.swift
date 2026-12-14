import HermesKit
import SwiftUI

/// Find your Hermes: pick it from the machines the app found (the tailnet's on iPhone, this
/// Mac's on the Mac), scan its code (iPhone) or read it from a picture (Mac), or type its
/// address, then finish signing in in the browser. `options` are the app's own settings for
/// reaching it, such as the iPhone's built-in Tailscale, shown where the tailnet's machines go.
struct ConnectView<Options: View>: View {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter
    /// Why the Welcome screen sent you here, in place of the line under the title.
    var note: ConnectNote?
    /// Back to the Welcome screen's step before this one.
    var back: (() -> Void)?
    @ViewBuilder let options: () -> Options

    @FocusState private var addressFocused: Bool
    #if os(iOS)
        @State private var position = ScrollPosition()
    #endif

    var body: some View {
        // A form scrolls, so the keyboard can't hide the button or a problem under the field: on
        // iPhone it's taken to its end as the keyboard comes up for the address (`keepsSignInInSight`).
        Form {
            Section {
            } header: {
                heading
            }
            if case .signingIn(let gateway) = model.session {
                Section { waiting(for: gateway) }
            } else {
                HermesList(finder: model.hermesFinder, connect: connect, options: options)
                if model.returnGatewayID != nil {
                    // The Hermes Cloud machines of the Hermes you came from, if it lists any.
                    CloudMachinesSection(model: model, offersSignIn: false)
                }
                #if os(iOS)
                    Section {
                    } footer: {
                        // Or the address from another device's setup code, asked about before use.
                        SetupScanButton(model: model, prominent: true)
                    }
                #endif
                Section {
                    TextField(
                        "Hermes address", text: $model.gatewayInput,
                        prompt: Text("hermes.example.com")
                    )
                    .textInputTint()
                    .autocorrectionDisabled()
                    #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                    #endif
                    .focused($addressFocused)
                    .onSubmit(signIn)
                } header: {
                    Text("Or type its address")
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
                        #if os(macOS)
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
        #if os(iOS)
            .modifier(keepsSignInInSight)
        #endif
        .zoomedFrame(maxWidth: 480)
        .frame(maxWidth: .infinity)
        // Looks again whenever looking becomes possible, such as built-in Tailscale coming on.
        .task(id: model.hermesFinder?.isAvailable) { model.hermesFinder?.look() }
        .onDisappear { model.hermesFinder?.stop() }
        #if os(macOS)
            // On iPhone the field comes last, under the machines: the keyboard would cover them.
            .onAppear { addressFocused = true }
        #endif
    }

    #if os(iOS)
        /// The field, its problem, Sign In and the line under it are the form's last rows. iOS
        /// scrolls only the focused field into sight, and not all of it: Sign In stayed under the
        /// keyboard. So the form goes to its end whenever it loses room to the keyboard while you're
        /// at the address. Those rows take about 200 pt, and an iPhone SE has about 380 above the
        /// keys, so they fit on every iPhone in portrait.
        private var keepsSignInInSight: KeepsEndInSight {
            KeepsEndInSight(position: $position, active: addressFocused)
        }
    #endif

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
            Text(isAdding ? "Add a Gateway" : "Find your Hermes")
                .scaledFont(size: 22, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            // The Welcome screen's reason for sending you here replaces the usual line.
            Text(note?.text ?? "Pick it, scan it or type it.")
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

    /// Signs in to a machine from the list as a setup code would: one already signed in is
    /// switched to, and the new entry takes the machine's name.
    private func connect(_ found: FoundHermes) {
        let name = model.hermesFinder?.place == .tailnet ? found.name : nil
        model.gatewayInput = found.address.baseURL.absoluteString
        model.acceptSetup(GatewaySetup(address: found.address, name: name), presenter: presenter)
        // Not taken, say as a third gateway: signing in says why.
        if case .signedOut = model.session, model.problem == nil, !model.isRestoring {
            model.signIn(presenter: presenter)
        }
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

#if os(iOS)
    /// Scrolls a form to its end when it gets shorter while `active`, as when the keyboard comes up.
    private struct KeepsEndInSight: ViewModifier {
        @Binding var position: ScrollPosition
        let active: Bool

        func body(content: Content) -> some View {
            content
                .scrollPosition($position)
                .onScrollGeometryChange(for: CGFloat.self) {
                    $0.containerSize.height
                } action: { old, new in
                    guard active, new < old else { return }
                    withAnimation(.smooth(duration: 0.25)) { position.scrollTo(edge: .bottom) }
                }
                // Focus can come to keys already up, which change no height.
                .onChange(of: active) { _, active in
                    guard active else { return }
                    withAnimation(.smooth(duration: 0.25)) { position.scrollTo(edge: .bottom) }
                }
        }
    }
#endif
