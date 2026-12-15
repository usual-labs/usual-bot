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
        /// Where the field starts and Sign In and what's under it end, on screen.
        @State private var fieldTop: CGFloat?
        @State private var buttonsBottom: CGFloat?
    #endif

    var body: some View {
        // A form scrolls, so the keyboard can't hide the button or a problem under the field: on
        // iPhone it's scrolled to show them once the keyboard is up (`ShowsSignInOverKeyboard`).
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
                    #if os(iOS)
                        .id(ShowsSignInOverKeyboard.field)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .global).minY
                        } action: {
                            fieldTop = $0
                        }
                    #endif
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
                    #if os(iOS)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .global).maxY
                        } action: {
                            buttonsBottom = $0
                        }
                    #endif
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
            .modifier(
                ShowsSignInOverKeyboard(active: addressFocused, fieldTop: fieldTop, buttonsBottom: buttonsBottom))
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
    /// iPhone: iOS scrolls only the focused field into sight, and Sign In, in the section under it,
    /// stayed under the keyboard (iPhone 16 Pro and SE, December 2026). Once the keyboard is up for
    /// the address, the form scrolls just far enough to show Sign In and what's under it above the
    /// keys, if the field still fits above them too; otherwise, as in landscape, at a large text
    /// size or with a problem and Cancel showing, it's left to iOS, which keeps the field in sight.
    /// The keyboard's room reaches a form as an inset, not a smaller container, so the keyboard's
    /// notification says when. A form doesn't follow `ScrollPosition`: asked to, it stayed put
    /// (iOS 27 Simulator), so it's scrolled by its row, the field, put at the top of what shows;
    /// the form can't scroll past its end, which is under Sign In. Unverified: that it follows that.
    private struct ShowsSignInOverKeyboard: ViewModifier {
        static let field = "connect.address"
        let active: Bool
        let fieldTop: CGFloat?
        let buttonsBottom: CGFloat?
        @State private var offset: CGFloat = 0
        /// The form's offset when the field and buttons were last measured: rows in a form needn't
        /// be measured again as it scrolls, and iOS scrolls the field into sight as the keys rise.
        @State private var measuredAt: CGFloat = 0
        /// The top of what the form shows, under the status bar, on screen.
        @State private var visibleTop: CGFloat = 0
        @Environment(\.verticalSizeClass) private var verticalSizeClass

        func body(content: Content) -> some View {
            ScrollViewReader { proxy in
                reading(content, proxy)
            }
        }

        private func reading(_ content: Content, _ proxy: ScrollViewProxy) -> some View {
            content
                .onScrollGeometryChange(for: ScrollGeometry.self) {
                    $0
                } action: { _, g in
                    FeelProbe.note(
                        "connect geometry offset=\(g.contentOffset.y) insetTop=\(g.contentInsets.top) "
                            + "insetBottom=\(g.contentInsets.bottom) container=\(g.containerSize.height) "
                            + "content=\(g.contentSize.height)")
                    offset = g.contentOffset.y + g.contentInsets.top
                }
                .onChange(of: fieldTop) { measuredAt = offset }
                .onChange(of: buttonsBottom) { measuredAt = offset }
                .onGeometryChange(for: CGFloat.self) {
                    $0.frame(in: .global).minY + $0.safeAreaInsets.top
                } action: {
                    visibleTop = $0
                }
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) {
                    guard let frame = $0.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
                    // After what else the keyboard's arrival set off in this turn, such as iOS's own
                    // scroll to the field: a request made inside it didn't move the form on first
                    // focus, and one made with the keys already up did (iOS 27 Simulator).
                    Task { @MainActor in show(keyboardTop: frame.minY, proxy) }
                }
        }

        private func show(keyboardTop: CGFloat, _ proxy: ScrollViewProxy) {
            let margin: CGFloat = 12
            guard active, UIDevice.current.userInterfaceIdiom == .phone, verticalSizeClass != .compact,
                let fieldTop, let buttonsBottom
            else {
                FeelProbe.note("connect skip active=\(active) compact=\(verticalSizeClass == .compact)")
                return
            }
            let moved = offset - measuredAt
            let hidden = buttonsBottom - moved + margin - keyboardTop
            let fits = fieldTop - moved - hidden >= visibleTop + margin
            FeelProbe.note(
                "connect keyboardTop=\(keyboardTop) visibleTop=\(visibleTop) field=\(fieldTop) "
                    + "buttons=\(buttonsBottom) offset=\(offset) measuredAt=\(measuredAt) hidden=\(hidden) fits=\(fits)"
            )
            guard hidden > 0, fits else { return }
            let target = offset + hidden
            withAnimation(.smooth(duration: 0.25)) { proxy.scrollTo(Self.field, anchor: .top) }
            FeelProbe.note("connect scroll asked field to top, at least to=\(target) animated")
            // TEMPORARY (FeelProbe): whether the request took.
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(400))
                FeelProbe.note("connect scroll after 400ms offset=\(offset) target=\(target)")
            }
        }
    }
#endif
