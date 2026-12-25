import HermesKit
import SwiftUI

#if os(iOS)
    import VisionKit
#endif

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
    /// How much of the window the keyboard covers above the home indicator (iPhone and iPad).
    @State private var keyboardHeight: CGFloat = 0
    /// iPhone: the address cell's frame and the bar's, so the bar's button lines up with the cell.
    @State private var cellFrame: CGRect?
    @State private var barFrame: CGRect = .zero
    /// The typing layout as on screen: it lets go a turn after the keys go down, so Go's
    /// `onSubmit`, which comes after the field let go and the keys started down, still sees it.
    @State private var showsTyping = false
    @State private var hold = TypingHold()
    @Environment(\.dynamicTypeSize) private var textSize

    /// Typing in the address with the on-screen keys up.
    private var keysUp: Bool {
        ConnectLayout.isTyping(
            addressFocused: addressFocused, keyboardHeight: keyboardHeight, signingIn: isSigningIn,
            textSize: textSize)
    }

    /// Only the field stays, and Sign In rides the keys (`ConnectLayout`).
    private var typing: Bool {
        ConnectLayout.showsTypingLayout(typing: keysUp || showsTyping, held: hold.holds, textSize: textSize)
    }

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
                if !typing {
                    HermesList(finder: model.hermesFinder, connect: connect, options: options)
                    if isAdding {
                        // The Hermes Cloud machines of the Hermes you came from, if it lists any.
                        #if os(iOS)
                            CloudMachinesSection(model: model, offersSignIn: false, loads: false)
                        #else
                            CloudMachinesSection(model: model, offersSignIn: false)
                        #endif
                    }
                    #if os(iOS)
                        Section {
                        } footer: {
                            // Or the address from another device's setup code, asked about before use.
                            SetupScanButton(model: model, prominent: true)
                        }
                    #endif
                }
                Section {
                    TextField(
                        "Hermes address", text: $model.gatewayInput,
                        prompt: Text("hermes.example.com")
                            #if os(iOS)
                                .foregroundStyle(Theme.placeholderInk)
                            #endif
                    )
                    .textInputTint()
                    .autocorrectionDisabled()
                    #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        // Go only with the typing layout; elsewhere the screen is as it was.
                        .submitLabel(ConnectLayout.hasTypingLayout(textSize) ? .go : .return)
                        .listRowBackground(measuredCellBackground)
                    #endif
                    .focused($addressFocused)
                    .onSubmit(signIn)
                } header: {
                    // "Or" only after another way in above it.
                    if typing {
                        Text("Hermes address")
                    } else {
                        Text("Or type its address")
                    }
                } footer: {
                    if let problem = model.problem {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(problem).foregroundStyle(Theme.danger)
                            if let code = model.problemCode { ErrorCodeLine(code: code) }
                        }
                    }
                }
                if !typing {
                    Section {
                    } footer: {
                        VStack(spacing: 12) {
                            signInButton
                            #if os(macOS)
                                SetupPictureReader(model: model)
                            #endif
                            if isAdding { cancelButton }
                        }
                    }
                }
            }
            if !typing {
                Section {
                } footer: {
                    IndependentLine()
                }
            }
        }
        .formStyle(.grouped)
        .thinScroller()
        #if os(macOS)
            .readsSetupCodeDrops(model)
        #else
            // Typing, Sign In sits on the keys, so it's never under them. An inset, not a
            // `safeAreaBar`: that one's empty host stays an accessibility element with the keys
            // down.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if typing, !isSigningIn { bar }
            }
            .readsKeyboardHeight($keyboardHeight)
            // A sign-in that ended after the waiting card.
            .onChange(of: isSigningIn) { was, now in
                if was, !now { attemptEnded() }
            }
            .onChange(of: keysUp) { _, up in
                if up {
                    showsTyping = true
                    hold.keysCameUp()
                } else {
                    Task { @MainActor in if !keysUp { showsTyping = false } }
                }
            }
            // As the section did on `main`: on arriving, and again after a sign-in, not each time
            // it comes back with the keys down.
            .task(id: isAdding ? "\(model.cloudHomeGateway?.id ?? "")-\(isSigningIn)" : nil) {
                if isAdding, !isSigningIn { await model.cloudMachines.load() }
            }
        #endif
        .scrollDismissesKeyboard(.interactively)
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
        /// Sign In, 12 pt above the keys, its edges on the address cell's. On the form's colour,
        /// so nothing shows through.
        private var bar: some View {
            let insets = ConnectLayout.barInsets(cell: cellFrame, bar: barFrame)
            return
                signInButton
                .padding(.leading, insets.leading)
                .padding(.trailing, insets.trailing)
                .padding(.top, 8)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    barFrame = $0
                }
                .background(Color(uiColor: .systemGroupedBackground).ignoresSafeArea(.container, edges: .bottom))
        }

        /// The address cell's usual background, measured for the bar.
        private var measuredCellBackground: some View {
            Color(uiColor: .secondarySystemGroupedBackground)
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    cellFrame = $0
                }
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
            } else if typing, isAdding, !isSigningIn {
                // Its row has stepped out, so it takes Back's place.
                cancelButton.frame(maxWidth: .infinity, alignment: .leading)
            }
            if !typing {
                HermesMark().zoomedFrame(width: 96, height: 96).padding(.bottom, 18)
            }
            Text(isAdding ? "Add a Gateway" : "Find your Hermes")
                .scaledFont(size: 22, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
                // Without the mark, Back or Cancel keeps 20 pt from the title.
                .padding(.top, typing && hasTopAction ? 14 : 0)
            // The Welcome screen's reason for sending you here replaces the usual line.
            Text(note?.text ?? waysLine)
                .scaledFont(size: 14)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
            if let link = note?.link, !typing {
                Link(destination: link.url) { Text(link.title) }
                    .scaledFont(size: 14, weight: .medium)
                    .foregroundStyle(Theme.ink)
            }
        }
        .textCase(nil)
        .frame(maxWidth: .infinity)
        .padding(.top, hasTopAction ? 12 : 32)
        .padding(.bottom, 8)
    }

    private var isAdding: Bool { model.returnGatewayID != nil }

    /// The ways in this screen shows right now, and no others.
    private var waysLine: LocalizedStringKey {
        #if os(iOS)
            if typing { return "Type its address." }
            let picks = model.hermesFinder.map { $0.isAvailable && !$0.found.isEmpty } ?? false
            switch (picks, DataScannerViewController.isSupported) {
            case (true, true): return "Pick it, scan it or type it."
            case (true, false): return "Pick it or type its address."
            case (false, true): return "Scan its code or type its address."
            case (false, false): return "Look on your tailnet or type its address."
            }
        #else
            return "Pick it, scan it or type it."
        #endif
    }

    /// Back, or Add Gateway's Cancel while typing.
    private var hasTopAction: Bool { back != nil || (typing && isAdding && !isSigningIn) }

    private var isSigningIn: Bool {
        if case .signingIn = model.session { return true }
        return false
    }

    /// Add Gateway brought you here from a gateway you can go back to.
    private var cancelButton: some View {
        Button("Cancel", action: model.cancelAddingGateway)
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.secondaryInk)
    }

    private var signInButton: some View {
        let empty = model.gatewayInput.trimmingCharacters(in: .whitespaces).isEmpty
        return Button(action: signIn) {
            Text("Sign In with Browser")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.inkProminent)
        .buttonBorderShape(.capsule)
        .controlSize(.large)
        .disabled(empty)
        #if os(iOS)
            .overlay {
                // Greyed out, the shared style is #161617 on #262629 (1.2:1). This draws over
                // it, at its size, `Theme.secondaryInk` on `Theme.selection`: 5.4:1 dark, 5.6:1
                // light. VoiceOver still hears the button below, dimmed.
                if empty {
                    Text("Sign In with Browser")
                    .font(.body.weight(.semibold))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.secondaryInk)
                    .padding(.horizontal, 20)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.selection, in: .capsule)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }
            }
        #endif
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
        #if os(iOS)
            // Go or the bar's button: the keys go down for the sign-in, the layout stays.
            hold.start(typing: typing)
        #endif
        model.signIn(presenter: presenter)
        #if os(iOS)
            // One that ended at once, such as an address that doesn't parse.
            if !isSigningIn { attemptEnded() }
        #endif
    }

    #if os(iOS)
        /// After a held sign-in failed, puts the cursor back in the address, so the keys come
        /// back with the problem under the field. Asked for on the next main-actor turn, once
        /// Go's return is done with the field; if the keys aren't up `TypingHold.refocusWait`
        /// later, the hold lets go and the screen is whole again.
        private func attemptEnded() {
            guard hold.end(failed: model.problem != nil, keysUp: keysUp, textSize: textSize) else { return }
            let attempt = hold.attempt
            Task { @MainActor in addressFocused = true }
            Task { @MainActor in
                try? await Task.sleep(for: TypingHold.refocusWait)
                hold.waited(for: attempt)
            }
        }
    #endif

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
