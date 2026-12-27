import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// Usual Bot Desktop in the Share menu. It hands what you shared to the app, which asks who it's for
/// and puts it in that chat's message box: nothing is sent from here.
final class ShareViewController: NSViewController {
    override func loadView() {
        view = NSHostingView(rootView: HandingOver())
        preferredContentSize = NSSize(width: 280, height: 90)
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        Task { await handOver() }
    }

    private func handOver() async {
        let items = (extensionContext?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }
        do {
            let folder = try SharedFolder.newItem()
            var texts: [String] = []
            var files: [String] = []
            for provider in items.flatMap({ $0.attachments ?? [] }) {
                if let words = await words(of: provider) {
                    texts.append(words)
                } else if let name = await copyFile(of: provider, into: folder, taken: files) {
                    files.append(name)
                }
            }
            // Safari gives a selection as the item's own text.
            if texts.isEmpty, files.isEmpty {
                texts = items.compactMap { $0.attributedContentText?.string }.filter { !$0.isEmpty }
            }
            guard !texts.isEmpty || !files.isEmpty else { throw CocoaError(.fileReadUnknown) }
            try SharedFolder.finish(folder, from: "share", text: texts.joined(separator: "\n"), files: files)
            await SharedFolder.tellApp(bringForward: true)
            extensionContext?.completeRequest(returningItems: nil)
        } catch {
            extensionContext?.cancelRequest(withError: error)
        }
    }

    /// A link or plain text; `nil` for a file, a file's address included.
    private func words(of provider: NSItemProvider) async -> String? {
        if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) { return nil }
        if provider.canLoadObject(ofClass: URL.self) {
            return await withCheckedContinuation { done in
                _ = provider.loadObject(ofClass: URL.self) { url, _ in done.resume(returning: url?.absoluteString) }
            }
        }
        guard provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) else { return nil }
        return await withCheckedContinuation { done in
            _ = provider.loadObject(ofClass: String.self) { text, _ in done.resume(returning: text) }
        }
    }

    /// Copies the file next to the item; it's gone once this returns.
    private func copyFile(of provider: NSItemProvider, into folder: URL, taken: [String]) async -> String? {
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        guard
            let type = types.first(where: { $0.conforms(to: .image) || $0.conforms(to: .data) && $0 != .fileURL })
                ?? types.first
        else { return nil }
        if type == .fileURL {
            return await withCheckedContinuation { done in
                _ = provider.loadObject(ofClass: URL.self) { url, _ in
                    done.resume(returning: url.flatMap { Self.copy($0, into: folder, taken: taken, suggested: nil) })
                }
            }
        }
        let suggested = provider.suggestedName
        return await withCheckedContinuation { done in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                done.resume(returning: url.flatMap { Self.copy($0, into: folder, taken: taken, suggested: suggested) })
            }
        }
    }

    private nonisolated static func copy(_ url: URL, into folder: URL, taken: [String], suggested: String?) -> String? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        var name = url.lastPathComponent
        if let suggested, !suggested.isEmpty {
            name =
                suggested.contains(".") || url.pathExtension.isEmpty ? suggested : "\(suggested).\(url.pathExtension)"
        }
        name = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        // The app leaves out hidden names, and its own `item.json` can't be one of the files.
        if name.hasPrefix(".") || name == "item.json" { name = "Shared \(name)" }
        if taken.contains(name) { name = "\(taken.count + 1) \(name)" }
        do {
            try FileManager.default.copyItem(at: url, to: folder.appending(path: name))
            return name
        } catch {
            return nil
        }
    }
}

private struct HandingOver: View {
    var body: some View {
        HStack(spacing: 10) {
            ProgressView().controlSize(.small)
            Text("Opening Usual Bot Desktop…")
        }
        .frame(width: 280, height: 90)
    }
}
