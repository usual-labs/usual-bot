import HermesKit
import SwiftUI

/// The first screen when nobody is signed in: how are you starting? On the Mac, a Hermes running
/// on this Mac shows on top, to connect to in one click.
struct WelcomeView: View {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter
    let choose: (FirstRunPath) -> Void

    #if os(macOS)
        @State private var local: LocalHermes?
    #endif

    var body: some View {
        Form {
            Section {
            } header: {
                FirstRunHeading(title: Text("Usual Bot"), line: Text(tagline), showsMark: true)
            }
            #if os(macOS)
                if let local {
                    Section { LocalHermesCard(local: local, connect: { connect(to: local) }) }
                }
            #endif
            Section {
                FirstRunButton(title: Text(hermesTitle), line: Text("Connect to it")) { choose(.hermes) }
                FirstRunButton(
                    // ellipsis: a list cut short, not the button's name.
                    title: Text("I'm moving from another bot"), line: Text("OpenClaw, Grok Bot, OpenBot…")
                ) { choose(.moving) }
                FirstRunButton(title: Text("I'm new to this"), line: Text("Start from scratch")) { choose(.new) }
            } header: {
                Text(choicesHeader)
            }
            Section {
            } footer: {
                VStack(spacing: 12) {
                    #if os(iOS)
                        SetupScanButton(model: model)
                    #else
                        Text("Have a setup code? Drop it here.")
                            .frame(maxWidth: .infinity)
                    #endif
                    IndependentLine()
                }
            }
        }
        .formStyle(.grouped)
        .thinScroller()
        #if os(macOS)
            .readsSetupCodeDrops(model)
            // Asks again now and then, so turning on Web Access shows here without a click.
            .task {
                while !Task.isCancelled {
                    let found = await model.lookForLocalHermes()
                    if found != local { local = found }
                    try? await Task.sleep(for: .seconds(4))
                }
            }
        #endif
        .zoomedFrame(maxWidth: 480)
        .frame(maxWidth: .infinity)
    }

    private var tagline: LocalizedStringKey {
        #if os(macOS)
            "Your AI Bots, on Mac and iPhone."
        #else
            "Your AI Bots, on iPhone and Mac."
        #endif
    }

    private var hermesTitle: LocalizedStringKey {
        #if os(macOS)
            local == nil ? "I use Hermes" : "I use Hermes somewhere else"
        #else
            "I use Hermes"
        #endif
    }

    private var choicesHeader: LocalizedStringKey {
        #if os(macOS)
            local == nil ? "How are you starting?" : "Or"
        #else
            "How are you starting?"
        #endif
    }

    #if os(macOS)
        private func connect(to local: LocalHermes) {
            model.firstRunPath = .hermes
            model.signIn(to: local, presenter: presenter)
        }
    #endif
}

#if os(macOS)
    /// "Hermes is on this Mac", with Connect, or what to turn on first.
    struct LocalHermesCard: View {
        let local: LocalHermes
        let connect: () -> Void

        var body: some View {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Hermes is on this Mac")
                        .scaledFont(size: 15, weight: .medium)
                        .foregroundStyle(Theme.ink)
                    detail
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                if local.canSignIn {
                    Button("Connect", action: connect)
                        .buttonStyle(.inkProminent)
                        .buttonBorderShape(.capsule)
                        .accessibilityHint(Text("Signs in with your browser"))
                }
            }
            .padding(.vertical, 4)
        }

        @ViewBuilder private var detail: some View {
            if !local.canSignIn {
                Text("In Hermes: Settings › Web Access › Start.")
            } else if let version = local.version {
                Text("Hermes \(version)")
            } else {
                Text("Ready to connect")
            }
        }
    }
#endif
