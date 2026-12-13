#if os(macOS)
    import HermesKit
    import SwiftUI

    /// "I'm new to this" on the Mac: Hermes's own installer does the installing, and this screen
    /// keeps looking for it, then signs in by itself once Hermes offers sign-in.
    struct GetHermesView: View {
        @Bindable var model: AppModel
        let presenter: any SignInPresenter
        let back: () -> Void

        /// What the last look found; `nil` before the first one finishes.
        @State private var found: Found?
        @State private var copied = false
        @Environment(\.openURL) private var openURL

        enum Found: Equatable {
            case nothing
            case withoutSignIn
            case ready(LocalHermes)
        }

        var body: some View {
            Form {
                Section {
                } header: {
                    FirstRunHeading(
                        title: Text("Get Hermes"), line: Text("Your Bots run on Hermes, a free app for this Mac."),
                        back: back)
                }
                Section {
                    step(1, Text("Download Hermes"), Text("From Nous Research"), downloads: true)
                    step(2, Text("Open it and choose how to power it"), Text("“Free, start now” is fine to begin"))
                    step(3, Text("In Hermes, turn on Web Access"), Text("Settings › Web Access › Start"))
                } footer: {
                    status
                }
                Section {
                } footer: {
                    VStack(spacing: 12) {
                        Button(copyTitle, action: copyCommand)
                            .buttonStyle(.clickable(.borderless))
                            .foregroundStyle(Theme.secondaryInk)
                        IndependentLine()
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .formStyle(.grouped)
            .thinScroller()
            .zoomedFrame(maxWidth: 480)
            .frame(maxWidth: .infinity)
            .task { await keepLooking() }
        }

        private func step(_ number: Int, _ title: Text, _ line: Text, downloads: Bool = false) -> some View {
            HStack(spacing: 12) {
                Text(number, format: .number)
                    .scaledFont(size: 13, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .zoomedFrame(width: 26, height: 26)
                    .background(.fill.tertiary, in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    title
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(Theme.ink)
                    line
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                .accessibilityLabel(Text("Step \(number): \(title)"))
                .accessibilityValue(line)
                if downloads {
                    Button("Download") { openURL(FirstRunLinks.hermesDownload) }
                        .buttonStyle(.clickable(.bordered))
                        .buttonBorderShape(.capsule)
                        .accessibilityHint(Text("Opens Hermes's download page"))
                }
            }
            .padding(.vertical, 2)
        }

        @ViewBuilder private var status: some View {
            HStack(spacing: 8) {
                switch found {
                case .ready(let local):
                    Text("Hermes is ready on this Mac.")
                    Button("Connect") { connect(to: local) }
                        .buttonStyle(.clickable(.borderless))
                        .foregroundStyle(Theme.ink)
                case .withoutSignIn:
                    ProgressView().controlSize(.small)
                    Text("Hermes is running. Turn on Web Access to connect.")
                case .nothing, nil:
                    ProgressView().controlSize(.small)
                    Text("Looking for Hermes on this Mac. We'll connect when it's ready.")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }

        /// Asks every few seconds while the screen shows. A Hermes that becomes ready while it waits
        /// is signed in to at once; one that was ready already waits for Connect, so coming Back
        /// from a sign-in you stopped doesn't start another.
        private func keepLooking() async {
            while !Task.isCancelled {
                let local = await model.lookForLocalHermes(waiting: true)
                let next: Found =
                    switch local {
                    case .some(let local) where local.canSignIn: .ready(local)
                    case .some: .withoutSignIn
                    case nil: .nothing
                    }
                let waited = found != nil
                if next != found {
                    found = next
                    if waited { AccessibilityNotification.Announcement(announcement(for: next)).post() }
                }
                if case .ready(let local) = next, waited {
                    connect(to: local)
                    return
                }
                try? await Task.sleep(for: .seconds(3))
            }
        }

        private func announcement(for found: Found) -> String {
            switch found {
            case .ready: String(localized: "Hermes is ready on this Mac.")
            case .withoutSignIn: String(localized: "Hermes is running. Turn on Web Access to connect.")
            case .nothing: String(localized: "Looking for Hermes on this Mac.")
            }
        }

        private func connect(to local: LocalHermes) {
            model.signIn(to: local, presenter: presenter)
        }

        private var copyTitle: LocalizedStringKey {
            copied ? "Copied" : "Using Terminal? Copy the install command"
        }

        private func copyCommand() {
            Clipboard.copy(FirstRunLinks.installCommand)
            copied = true
        }
    }
#endif
