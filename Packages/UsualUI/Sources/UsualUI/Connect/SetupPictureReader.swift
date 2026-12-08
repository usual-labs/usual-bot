#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import UniformTypeIdentifiers

    /// The Mac's way to use a setup code: from a picture of it, chosen, pasted or dropped on the
    /// connect screen. It reads the picture on this Mac and asks before adding the gateway. It
    /// doesn't look at the screen, which would need Screen Recording.
    struct SetupPictureReader: View {
        let model: AppModel
        @State private var choosing = false
        @State private var problem: String?

        var body: some View {
            VStack(spacing: 6) {
                HStack(spacing: 12) {
                    Button("Read Code from Picture…") { choosing = true }
                    Button("Paste Picture", action: paste)
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.secondaryInk)
                if let problem {
                    Text(problem)
                        .foregroundStyle(Theme.danger)
                        .multilineTextAlignment(.center)
                }
            }
            .frame(maxWidth: .infinity)
            .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { result in
                guard case .success(let url) = result else { return }
                read(url)
            }
        }

        private func paste() {
            let board = NSPasteboard.general
            if let url = board.readObjects(forClasses: [NSURL.self])?.first as? URL, url.isFileURL {
                return read(url)
            }
            guard let data = board.data(forType: .png) ?? board.data(forType: .tiff) else {
                problem = String(localized: "There's no picture to paste. Copy a picture of the code first.")
                return
            }
            read(data)
        }

        private func read(_ url: URL) {
            let reading = url.startAccessingSecurityScopedResource()
            defer { if reading { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else {
                problem = String(localized: "Usual Bot couldn't open that picture.")
                return
            }
            read(data)
        }

        private func read(_ data: Data) {
            problem = nil
            Task {
                switch await SetupCode.read(data) {
                case .success(let setup): model.offerSetup(setup)
                case .failure(let failure): problem = failure.text
                }
            }
        }
    }

    extension View {
        /// A picture of a setup code dropped here is read as if chosen with Read Code from Picture.
        func readsSetupCodeDrops(_ model: AppModel) -> some View {
            onDrop(of: [.image, .fileURL], isTargeted: nil) { providers in
                guard let provider = providers.first else { return false }
                if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                    _ = provider.loadObject(ofClass: URL.self) { url, _ in
                        // A file on this Mac only: a web address would be fetched.
                        guard let url, url.isFileURL, let data = try? Data(contentsOf: url) else { return }
                        Task { @MainActor in offerDroppedSetup(data, to: model) }
                    }
                    return true
                }
                _ = provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                    guard let data else { return }
                    Task { @MainActor in offerDroppedSetup(data, to: model) }
                }
                return true
            }
        }
    }

    /// A dropped picture: a setup code is offered, anything else says why it wasn't used.
    @MainActor private func offerDroppedSetup(_ data: Data, to model: AppModel) {
        Task {
            switch await SetupCode.read(data) {
            case .success(let setup): model.offerSetup(setup)
            case .failure(let failure): model.showSetupProblem(failure.text)
            }
        }
    }
#endif
