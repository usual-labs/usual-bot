#if os(iOS)
    import AVFoundation
    import HermesKit
    import SwiftUI
    import UIKit
    import Vision
    import VisionKit

    /// "Scan Code" on the connect screen: reads the setup code another device shows, then asks
    /// before adding its gateway. The camera is asked for only here, the first time it's used.
    struct SetupScanButton: View {
        let model: AppModel
        /// The connect screen's main way in, with where the Mac shows its code under it.
        var prominent = false
        @State private var scanning = false
        @State private var cameraDenied = false
        /// Screen Time or a profile doesn't allow the camera, or it's busy: Settings can't help.
        @State private var cameraUnavailable = false
        /// What the camera read, offered once the camera has gone, so the question isn't lost
        /// under it.
        @State private var scanned: GatewaySetup?

        var body: some View {
            // No camera that reads codes (the Simulator, some iPads): no button.
            if DataScannerViewController.isSupported {
                VStack(spacing: 8) {
                    scanButton
                    if prominent {
                        Text("On your Mac: Usual Bot › Add iPhone")
                            .scaledFont(size: 13)
                            .foregroundStyle(Theme.secondaryInk)
                            .multilineTextAlignment(.center)
                    }
                }
                .fullScreenCover(
                    isPresented: $scanning,
                    onDismiss: {
                        if let scanned { model.offerSetup(scanned) }
                        scanned = nil
                    }
                ) {
                    SetupScannerSheet { setup in
                        scanned = setup
                        scanning = false
                    } cancel: {
                        scanning = false
                    }
                }
                .alert("Usual Bot Can't Use the Camera", isPresented: $cameraDenied) {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("Allow the camera in Settings to scan a code, or type the address instead.")
                }
                .alert("The Camera Isn't Available", isPresented: $cameraUnavailable) {
                    Button("OK", role: .cancel) {}
                } message: {
                    Text("This iPhone doesn't let Usual Bot use the camera right now. Type the address instead.")
                }
            }
        }

        @ViewBuilder private var scanButton: some View {
            let button = Button(action: scan) {
                Label("Scan Code", systemImage: "qrcode.viewfinder")
                    .font(prominent ? .body.weight(.semibold) : nil)
                    .frame(maxWidth: .infinity)
            }
            Group {
                if prominent {
                    button.buttonStyle(.inkProminent)
                } else {
                    button.buttonStyle(.clickable(.bordered))
                }
            }
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .accessibilityHint(Text("Reads a Hermes setup code with the camera"))
        }

        private func scan() {
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized:
                open()
            case .notDetermined:
                Task {
                    let allowed = await AVCaptureDevice.requestAccess(for: .video)
                    if allowed { open() } else { cameraDenied = true }
                }
            case .denied:
                cameraDenied = true
            default:
                cameraUnavailable = true
            }
        }

        /// The scanner, if the camera can be used now.
        private func open() {
            guard DataScannerViewController.isAvailable else {
                cameraUnavailable = true
                return
            }
            scanned = nil
            scanning = true
        }
    }

    /// The camera, full screen, with Cancel and a line saying what it sees.
    private struct SetupScannerSheet: View {
        let found: (GatewaySetup) -> Void
        let cancel: () -> Void
        @State private var problem: String?

        var body: some View {
            NavigationStack {
                SetupScannerView { payload in read(payload) }
                    .ignoresSafeArea()
                    .overlay(alignment: .bottom) { caption }
                    .navigationTitle("Scan Code")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            Button("Cancel", action: cancel)
                        }
                    }
            }
            .tint(Theme.ink)
        }

        private var caption: some View {
            Text(problem ?? Self.hint)
                .scaledFont(size: 15)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
                .padding(24)
        }

        private static var hint: String {
            String(localized: "Point the camera at the code from Usual Bot › Add iPhone on your Mac.")
        }

        private func read(_ payload: String) {
            do throws(GatewaySetup.Problem) {
                found(try GatewaySetup(scanned: payload))
            } catch {
                // Keep looking: the camera may have caught another code first.
                let text = AppModel.describe(error)
                guard text != problem else { return }
                problem = text
                AccessibilityNotification.Announcement(text).post()
            }
        }
    }

    /// VisionKit's live scanner, for QR codes only, handing each new code's text to `read`.
    private struct SetupScannerView: UIViewControllerRepresentable {
        let read: @MainActor (String) -> Void

        func makeUIViewController(context: Context) -> DataScannerViewController {
            let scanner = DataScannerViewController(
                recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced,
                isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
            scanner.delegate = context.coordinator
            return scanner
        }

        func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
            context.coordinator.read = read
            // Started once it's on screen; it can't start before.
            if !scanner.isScanning { try? scanner.startScanning() }
        }

        static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
            scanner.stopScanning()
        }

        func makeCoordinator() -> Coordinator { Coordinator(read: read) }

        @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
            var read: @MainActor (String) -> Void

            init(read: @escaping @MainActor (String) -> Void) { self.read = read }

            func dataScanner(
                _ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                allItems: [RecognizedItem]
            ) {
                for case .barcode(let code) in addedItems {
                    if let text = code.payloadStringValue { read(text) }
                }
            }
        }
    }
#endif
