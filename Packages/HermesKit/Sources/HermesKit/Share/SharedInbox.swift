import Foundation
import ImageIO
import Observation
import UniformTypeIdentifiers

/// What you shared to Usual Bot from other apps that the share sheet left for the app: to send to
/// the chat it picked (`AppModel.deliverShared`), or for you to choose a chat for
/// (`AppModel.putShared`). It also hands the share sheet the Bots to pick from (`publish`).
@MainActor
@Observable
public final class SharedInbox {
    public private(set) var items: [SharedItem] = []
    /// Closed without choosing a chat: it's asked again the next time the app comes to the front.
    var isPutOff = false
    /// `nil` in a build without the App Group; then nothing is shared.
    @ObservationIgnored let container: ShareContainer?
    /// What the share sheet was last given, so an unchanged list isn't written again.
    @ObservationIgnored private var published: ShareTargets?
    /// Items with a chat on their way to it now.
    @ObservationIgnored var delivering: Set<UUID> = []
    /// Items whose chat the app already opened, having been opened for them (`SharedItem.Target.shows`).
    @ObservationIgnored var opened: Set<UUID> = []
    /// Looks again while an item waits for its chat with the link down.
    @ObservationIgnored var retry: Task<Void, Never>?

    init(container: ShareContainer?) {
        self.container = container
        container?.removeLegacyFiles()
    }

    /// Reads what's in the folder. `askAgain`: what you closed Send to on is asked again.
    func load(askAgain: Bool = true) {
        if askAgain { isPutOff = false }
        let found = container?.items() ?? []
        if found != items { items = found }
    }

    /// Gives the share sheet `targets` to pick from, or with `nil` takes them away, so it goes back
    /// to opening the app.
    func publish(_ targets: ShareTargets?) {
        guard let container, targets != published else { return }
        if let targets {
            // Locked, it waits for the next change: the share sheet is only used unlocked.
            guard (try? container.saveTargets(targets)) != nil else { return }
        } else {
            container.removeTargets()
        }
        published = targets
    }

    /// Keeps a change to `item`, such as its target dropped.
    func update(_ item: SharedItem) {
        try? container?.save(item)
        if let index = items.firstIndex(where: { $0.id == item.id }) { items[index] = item }
    }

    /// It's in a message box now, or you chose not to send it, so its copy here goes.
    func remove(_ item: SharedItem) {
        container?.remove(item.id)
        items.removeAll { $0.id == item.id }
    }

    func fileURL(_ name: String, of item: SharedItem) -> URL? {
        container?.fileURL(name, of: item)
    }

    /// Forgets everything on signing out.
    func clear() {
        container?.clear()
        items = []
        published = nil
        retry?.cancel()
        retry = nil
        opened = []
    }
}

extension Attachment {
    /// A file ready for the gateway, which takes PNG, JPEG, GIF, WebP and BMP as images. Photos
    /// (HEIC) and TIFFs are converted to JPEG, so the agent sees them instead of getting a file
    /// it can't open.
    public static func converting(name: String, data: Data) -> Attachment {
        let name = named(name, for: data)
        let ext = (name as NSString).pathExtension.lowercased()
        guard convertedExtensions.contains(ext), let jpeg = jpeg(from: data) else {
            return Attachment(name: name, data: data)
        }
        return Attachment(name: ((name as NSString).deletingPathExtension) + ".jpg", data: jpeg)
    }

    /// `name` with the extension of the image in `data`, when its own names no type. A photo can
    /// come from Paste or another app as just "image"; without an extension it would go as a
    /// file the agent is told it can't see.
    static func named(_ name: String, for data: Data) -> String {
        let ext = (name as NSString).pathExtension
        if !ext.isEmpty, UTType(filenameExtension: ext)?.isDeclared == true { return name }
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let identifier = CGImageSourceGetType(source) as String?,
            let found = UTType(identifier)?.preferredFilenameExtension
        else { return name }
        let base = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return (base.isEmpty ? "Image" : base) + "." + found
    }

    /// Re-encodes an image as JPEG, keeping its orientation and metadata.
    private static func jpeg(from data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let output = NSMutableData()
        guard
            let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImageFromSource(
            destination, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(destination) ? output as Data : nil
    }
}
