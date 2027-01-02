import AppKit
import HelperCore
import PhotosUI
import UniformTypeIdentifiers

/// Apple's photo picker, which Electron hasn't got. It runs outside the app and gives only what you
/// pick, so macOS asks for nothing. A process of its own for each time it's open
/// (`usual-bot-helper photos <folder> <x> <y> <width> <height>`): the window it belongs over, in the
/// page's coordinates, from the top left. Any line on standard input brings it to the front, and its
/// end, with the app's, ends this too.
@MainActor
final class Photos: NSObject, PHPickerViewControllerDelegate {
    private static let most = 10
    private let folder: URL
    private let panel: Panel
    private var isDone = false

    /// Takes the keyboard for its search without putting the app behind.
    private final class Panel: NSPanel {
        var cancelled: (() -> Void)?
        override var canBecomeKey: Bool { true }
        override func cancelOperation(_ sender: Any?) { cancelled?() }
    }

    static func run(_ arguments: [String]) -> Never {
        let numbers = arguments.dropFirst().compactMap(Double.init)
        guard let folder = arguments.first, numbers.count == 4 else { exit(2) }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let photos = Photos(
            folder: URL(fileURLWithPath: folder, isDirectory: true),
            over: NSRect(x: numbers[0], y: numbers[1], width: numbers[2], height: numbers[3]))
        photos.show()
        let input = FileHandle.standardInput
        Thread.detachNewThread {
            while !input.availableData.isEmpty {
                Task { @MainActor in photos.show() }
            }
            exit(0)
        }
        app.run()
        exit(0)
    }

    private init(folder: URL, over: NSRect) {
        self.folder = folder
        var choices = PHPickerConfiguration()
        choices.selectionLimit = Self.most
        choices.selection = .ordered
        choices.filter = .any(of: [.images, .videos])
        // HEIC comes as JPEG, which every model reads.
        choices.preferredAssetRepresentationMode = .compatible
        let picker = PHPickerViewController(configuration: choices)
        let size = NSSize(width: min(820, max(560, over.width - 80)), height: min(600, max(420, over.height - 80)))
        // macOS counts up from the bottom of the first screen.
        let top = (NSScreen.screens.first?.frame.maxY ?? 0) - over.minY
        panel = Panel(
            contentRect: NSRect(
                x: over.midX - size.width / 2, y: top - over.height / 2 - size.height / 2, width: size.width, height: size.height),
            styleMask: [.titled, .resizable, .fullSizeContentView, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        picker.delegate = self
        panel.title = "Photos"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        let frame = panel.frame
        panel.contentViewController = picker
        panel.setFrame(frame, display: false)
        panel.cancelled = { [weak self] in self?.finish([]) }
    }

    private func show() {
        guard !isDone else { return }
        panel.makeKeyAndOrderFront(nil)
        panel.orderFrontRegardless()
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        finish(results.map(\.itemProvider))
    }

    private func finish(_ picked: [NSItemProvider]) {
        guard !isDone else { return }
        isDone = true
        panel.orderOut(nil)
        guard !picked.isEmpty else { exit(0) }
        say(PhotosLine(coming: picked.count))
        let folder = folder
        Task {
            var files: [PhotosLine.File] = []
            for (index, provider) in picked.enumerated() {
                if let file = await Self.copy(provider, index, to: folder) { files.append(file) }
            }
            say(PhotosLine(files: files, failed: picked.count - files.count))
            exit(0)
        }
    }

    private static func copy(_ provider: NSItemProvider, _ index: Int, to folder: URL) async -> PhotosLine.File? {
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        // A Live Photo is a photo.
        guard let type = types.first(where: { $0.conforms(to: .image) }) ?? types.first(where: { $0.conforms(to: .movie) })
        else { return nil }
        let suggested = provider.suggestedName
        return await withCheckedContinuation { done in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { file, _ in
                // Photos deletes its own once this returns.
                guard let file else { return done.resume(returning: nil) }
                let kept = PhotosLine.File(index, suggested: suggested, pathExtension: type.preferredFilenameExtension ?? file.pathExtension)
                let copied: Void? = try? FileManager.default.copyItem(at: file, to: folder.appendingPathComponent(kept.file))
                done.resume(returning: copied == nil ? nil : kept)
            }
        }
    }

    private func say(_ line: PhotosLine) {
        FileHandle.standardOutput.write(Data((line.line + "\n").utf8))
    }
}
