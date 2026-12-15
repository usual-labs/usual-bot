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
    /// How much of the window the keyboard covers above the home indicator (iPhone and iPad).
    @State private var keyboardHeight: CGFloat = 0
    /// The form's side margin, measured on the address cell, so the bar's button lines up with
    /// the cells on every width (16 pt on most iPhones, 20 on the largest).
    @State private var cellMargin: CGFloat = 16
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var layout: ConnectLayout {
        ConnectLayout(
            addressFocused: addressFocused, keyboardHeight: keyboardHeight, signingIn: isSigningIn,
            largeText: dynamicTypeSize.isAccessibilitySize)
    }

    var body: some View {
        ScrollViewReader { scroller in
            form
                #if os(iOS)
                    // A problem after Go, or one the screen opened with, shows under the field: brought
                    // into view when the form runs under the bar. Afterwards, so the rows that came
                    // back with the keys are in place.
                    .onChange(of: model.problem, initial: true) { _, problem in
                        guard problem != nil else { return }
                        Task { @MainActor in scroller.scrollTo(Self.addressRow, anchor: .top) }
                    }
                #endif
        }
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

    private static var addressRow: String { "address" }

    private var form: some View {
        let layout = self.layout
        return Form {
            Section {
            } header: {
                heading(layout)
            }
            if case .signingIn(let gateway) = model.session {
                Section { waiting(for: gateway) }
            } else {
                if layout.showsFinder {
                    HermesList(finder: model.hermesFinder, connect: connect, options: options)
                }
                if isAdding, layout.showsCloudMachines {
                    // The Hermes Cloud machines of the Hermes you came from, if it lists any.
                    #if os(iOS)
                        CloudMachinesSection(model: model, offersSignIn: false, loads: false)
                    #else
                        CloudMachinesSection(model: model, offersSignIn: false)
                    #endif
                }
                #if os(iOS)
                    if layout.showsScanCode {
                        Section {
                        } footer: {
                            // Or the address from another device's setup code, asked about before use.
                            SetupScanButton(model: model, prominent: true)
                        }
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
                        .submitLabel(.go)
                        .listRowBackground(measuredCellBackground)
                    #endif
                    .focused($addressFocused)
                    .onSubmit(signIn)
                    .id(Self.addressRow)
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
                #if os(macOS)
                    Section {
                    } footer: {
                        VStack(spacing: 12) {
                            signInButton
                            SetupPictureReader(model: model)
                            if isAdding { cancelButton }
                        }
                    }
                #endif
            }
            #if os(macOS)
                Section {
                } footer: {
                    IndependentLine()
                }
            #else
                if layout.showsIndependentLineInForm {
                    Section {
                    } footer: {
                        IndependentLine().foregroundStyle(Theme.secondaryInk)
                    }
                }
            #endif
        }
        .formStyle(.grouped)
        .thinScroller()
        #if os(macOS)
            .readsSetupCodeDrops(model)
        #else
            // On iPhone Sign In sits at the foot of the screen, so the keyboard lifts it. The form
            // scrolls under the bar, which hides it as the chat's message box does, and the form
            // leaves room for the bar under its last row.
            .safeAreaBar(edge: .bottom, spacing: 0) {
                if !layout.barIsEmpty { bar(layout) }
            }
            .softScrollEdges()
            .readsKeyboardHeight($keyboardHeight)
            // Once per visit, not each time the section comes back with the keys down.
            .task(id: isAdding ? model.cloudHomeGateway?.id ?? "" : nil) {
                if isAdding { await model.cloudMachines.load() }
            }
        #endif
        .scrollDismissesKeyboard(.interactively)
    }

    #if os(iOS)
        /// Sign In, 12 pt above the keys while typing; with the keys down, "Not made by Nous
        /// Research." under it. Signing in, only that line. On the form's colour, fading into it
        /// above, and it takes every tap on it, so none reaches a row under it.
        private func bar(_ layout: ConnectLayout) -> some View {
            VStack(spacing: 8) {
                if layout.showsButton { signInButton }
                if layout.showsIndependentLine {
                    IndependentLine()
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
            .padding(.horizontal, cellMargin)
            .padding(.top, 8)
            .padding(.bottom, layout.isTyping ? 12 : 8)
            .background {
                Color.clear
                    .contentShape(.rect)
                    .onTapGesture {}
                    .accessibilityHidden(true)
            }
            .background {
                ComposerFloor(colour: Self.formColour)
                    .padding(.top, -ComposerFloor.fade)
                    .ignoresSafeArea(.container, edges: .bottom)
            }
        }

        /// A grouped form's own background.
        private static var formColour: Color { Color(uiColor: .systemGroupedBackground) }

        /// The address cell's usual background, which also tells how far the form insets its cells.
        private var measuredCellBackground: some View {
            Color(uiColor: .secondarySystemGroupedBackground)
                .onGeometryChange(for: CGFloat.self) {
                    $0.frame(in: .scrollView).minX
                } action: { margin in
                    // Anything odd keeps the usual 16 pt.
                    cellMargin = (8...40).contains(margin) ? margin : 16
                }
        }
    #endif

    private func heading(_ layout: ConnectLayout) -> some View {
        VStack(spacing: 6) {
            if let back {
                // In the page, not over it: the Mac's window buttons sit in the top corner.
                Button(action: back) {
                    Label("Back", systemImage: "chevron.left")
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
            } else if showsTopCancel {
                // Add Gateway has no Back: Cancel takes its place, in reach while you type.
                cancelButton.frame(maxWidth: .infinity, alignment: .leading)
            }
            if layout.showsMark {
                HermesMark().zoomedFrame(width: 96, height: 96).padding(.bottom, 18)
            }
            Text(isAdding ? "Add a Gateway" : "Find your Hermes")
                .scaledFont(size: 22, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
                // Without the mark, Back keeps 20 pt from the title.
                .padding(.top, layout.showsMark || !hasTopAction ? 0 : 14)
            // The Welcome screen's reason for sending you here replaces the usual line.
            Text(note?.text ?? "Pick it, scan it or type it.")
                .scaledFont(size: 14)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
            if let link = note?.link, layout.showsNoteLink {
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

    private var isSigningIn: Bool {
        if case .signingIn = model.session { return true }
        return false
    }

    /// iPhone: Add Gateway's Cancel at the top left, where Back would be. Signing in, the
    /// waiting card's own Cancel is the one.
    private var showsTopCancel: Bool {
        #if os(iOS)
            back == nil && isAdding && !isSigningIn
        #else
            false
        #endif
    }

    private var hasTopAction: Bool { back != nil || showsTopCancel }

    /// Add Gateway brought you here from a gateway you can go back to.
    private var cancelButton: some View {
        Button("Cancel", action: model.cancelAddingGateway)
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.secondaryInk)
    }

    private var signInButton: some View {
        let button = Button(action: signIn) {
            Text("Sign in with browser")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        #if os(iOS)
            return button.buttonStyle(SignInBarButtonStyle())
                .disabled(model.gatewayInput.trimmingCharacters(in: .whitespaces).isEmpty)
        #else
            return button.buttonStyle(.inkProminent)
                .buttonBorderShape(.capsule)
                .controlSize(.large)
                .disabled(model.gatewayInput.trimmingCharacters(in: .whitespaces).isEmpty)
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
