import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import HermesKit
import ImageIO
import SwiftUI
import Vision

/// Setup codes: the QR a Mac shows for its gateway, and reading one from a picture.
enum SetupCode {
    /// `setup`'s link as a QR code, one pixel per module: draw it with `.interpolation(.none)`.
    static func image(for setup: GatewaySetup) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(setup.url.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        return CIContext().createCGImage(output, from: output.extent)
    }

    /// The text of each QR code in a picture's bytes (PNG, JPEG, TIFF, HEIC), read on this device.
    static func payloads(in data: Data) -> [String] {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
        else { return [] }
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        try? VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results ?? []).compactMap(\.payloadStringValue)
    }

    /// The first setup code in a picture, or why there isn't one.
    @MainActor static func read(_ data: Data) async -> Result<GatewaySetup, ReadProblem> {
        let payloads = await Task.detached(priority: .userInitiated) { SetupCode.payloads(in: data) }.value
        guard !payloads.isEmpty else { return .failure(ReadProblem(text: noCode)) }
        var problem = GatewaySetup.Problem.notSetupCode
        for payload in payloads {
            do throws(GatewaySetup.Problem) {
                return .success(try GatewaySetup(scanned: payload))
            } catch {
                problem = error
            }
        }
        return .failure(ReadProblem(text: AppModel.describe(problem)))
    }

    struct ReadProblem: Error {
        let text: String
    }

    static var noCode: String {
        String(localized: "There's no code in that picture. Try one where the whole code shows.")
    }
}

/// "Add hermes.example.com?" for a scanned code or a `usualbot://setup` link, wherever the app is.
/// Nothing connects until you say yes. The title names the host as the link spells it; the name a
/// link gives is anyone's choice, so it shows only below.
struct SetupConfirmation: ViewModifier {
    @Bindable var model: AppModel
    let presenter: any SignInPresenter

    func body(content: Content) -> some View {
        content
            .alert(title, isPresented: offering, presenting: model.setupOffer) { setup in
                switch model.setupChoice(for: setup) {
                case .add:
                    Button("Add") { model.acceptSetup(setup, presenter: presenter) }
                    Button("Cancel", role: .cancel, action: model.dismissSetup)
                case .switchTo:
                    Button("Switch") { model.acceptSetup(setup, presenter: presenter) }
                    Button("Cancel", role: .cancel, action: model.dismissSetup)
                case .inUse, .full:
                    Button("OK", role: .cancel, action: model.dismissSetup)
                }
            } message: { setup in
                Text(message(for: setup))
            }
            .alert("Can't Use This Code", isPresented: failing) {
                Button("OK", role: .cancel, action: model.dismissSetup)
            } message: {
                Text(model.setupProblem ?? "")
            }
    }

    /// Held while the saved sign-in is read at launch, which accepting would cut short.
    private var offering: Binding<Bool> {
        Binding(
            get: { model.setupOffer != nil && !model.isRestoring },
            set: { if !$0 { model.dismissSetup() } })
    }

    private var failing: Binding<Bool> {
        Binding(
            get: { model.setupProblem != nil && model.setupOffer == nil },
            set: { if !$0 { model.dismissSetup() } })
    }

    private var title: Text {
        guard let setup = model.setupOffer else { return Text(verbatim: "") }
        switch model.setupChoice(for: setup) {
        case .add: return Text("Add \(setup.host)?")
        case .switchTo: return Text("Switch to \(setup.host)?")
        case .inUse: return Text("You're Using \(setup.host)")
        case .full: return Text("Can't Add \(setup.host)")
        }
    }

    private func message(for setup: GatewaySetup) -> String {
        let address = setup.address.baseURL.absoluteString
        var text: String
        switch model.setupChoice(for: setup) {
        case .add:
            text = String(localized: "\(address). You'll sign in to it in your browser next.")
            if setup.address.isUnencrypted {
                text += "\n\n"
                text += String(
                    localized:
                        "It uses plain http, so others on the same network could read what you send. Add it only if you trust this network."
                )
            }
        case .switchTo:
            return String(localized: "\(address) is already on this device.")
        case .inUse:
            return String(localized: "This device is already connected to \(address).")
        case .full:
            return String(localized: "Usual Bot connects to two gateways at most. Sign out of one in Settings first.")
        }
        if let name = setup.name {
            text += "\n\n" + String(localized: "The code calls it “\(name)”, the name it will have on this device.")
        }
        return text
    }
}

extension View {
    func setupConfirmation(model: AppModel, presenter: any SignInPresenter) -> some View {
        modifier(SetupConfirmation(model: model, presenter: presenter))
    }
}
