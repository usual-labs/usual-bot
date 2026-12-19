#if os(iOS)
    import HermesKit
    import SwiftUI

    /// "I'm new to this" on iPhone: Hermes can't run here, so three honest ways to get one.
    struct HermesOnComputerView: View {
        let model: AppModel
        /// The address screen, for Hermes Cloud or a server of your own.
        let enterAddress: (FirstRunAddressReason) -> Void
        let back: () -> Void
        @Environment(\.openURL) private var openURL

        var body: some View {
            Form {
                Section {
                } header: {
                    FirstRunHeading(
                        title: Text("Hermes runs on a computer"),
                        line: Text("Your Bots live there. This iPhone talks to them."), back: back)
                }
                Section {
                    // Usual Bot for Mac sets Hermes up and shows a code, which this iPhone then scans.
                    ShareLink(item: FirstRunLinks.macApp, subject: Text("Usual Bot for Mac")) {
                        FirstRunRow(title: Text("I have a Mac"), line: Text("Set it up there, then scan"))
                    }
                    .buttonStyle(.clickable)
                    FirstRunButton(title: Text("Hermes Cloud"), line: Text("Paste its address from Nous Portal")) {
                        enterAddress(.cloud)
                    }
                    FirstRunButton(title: Text("Another computer"), line: Text("Follow the guide")) {
                        openURL(FirstRunLinks.hermesGuide)
                        enterAddress(.server)
                    }
                }
                Section {
                } footer: {
                    VStack(spacing: 12) {
                        ShareLink(item: FirstRunLinks.macApp, subject: Text("Usual Bot for Mac")) {
                            Text("Send Me the Mac Link")
                                .font(.body.weight(.semibold))
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.inkProminent)
                        .buttonBorderShape(.capsule)
                        .controlSize(.large)
                        SetupScanButton(model: model)
                        IndependentLine()
                    }
                }
            }
            .formStyle(.grouped)
            .scrollDismissesKeyboard(.interactively)
            .zoomedFrame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
    }
#endif
