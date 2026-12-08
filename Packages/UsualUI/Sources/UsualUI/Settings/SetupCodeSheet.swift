#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// Settings › Connection › Show Code for iPhone: the gateway in use as a setup code, for the
    /// iPhone's Camera or its Scan Code. It holds the address and name, never the sign-in.
    struct SetupCodeSheet: View {
        let setup: GatewaySetup
        let done: () -> Void

        var body: some View {
            SheetForm(title: Text("Code for iPhone"), action: SheetAction(title: "Done", perform: done)) {
                Form {
                    Section {
                        code
                            .frame(maxWidth: .infinity)
                        LabeledContent("Address") {
                            Text(setup.address.baseURL.absoluteString).textSelection(.enabled)
                        }
                        if let name = setup.name { LabeledContent("Name", value: name) }
                        Button("Copy Link") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(setup.url.absoluteString, forType: .string)
                        }
                    } footer: {
                        Text(
                            "Point your iPhone's camera at the code, or tap Scan Code in Usual Bot on the iPhone. The code holds only this address, so you'll still sign in on the iPhone."
                        )
                    }
                }
            }
            // Shorter than Settings' 560-point pages, so the sheet stays inside the window.
            .zoomedFrame(width: 420, height: 490)
        }

        @ViewBuilder private var code: some View {
            if let image = SetupCode.image(for: setup) {
                Image(image, scale: 1, label: Text("Setup code for \(setup.name ?? setup.host)"))
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 180, height: 180)
                    // Dark on light, with a margin, in dark mode too: cameras read it that way.
                    .padding(16)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
            } else {
                Text("Usual Bot couldn't draw the code. Copy the link instead.")
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
    }
#endif
