#if os(macOS)
    import AppKit
    import HermesKit
    import UniformTypeIdentifiers

    extension DroppedItems {
        /// What a chat's drop takes: files, images, and files promised by apps that write them
        /// only once dropped.
        static let types: [UTType] = [.fileURL, .image] + promiseTypes

        static var promiseTypes: [UTType] { NSFilePromiseReceiver.readableDraggedTypes.compactMap { UTType($0) } }

        /// Reads the drag's own pasteboard, which SwiftUI's providers stand in for: they load only
        /// after the drop has ended. Each item: a file that could vanish is cloned now (`take`);
        /// image data is left to its provider, as before (browsers, Photos); a promised file starts
        /// coming into `folder`.
        static func capture(_ pasteboard: NSPasteboard, providers: [NSItemProvider], into folder: URL) -> DroppedItems {
            let items = pasteboard.pasteboardItems ?? []
            let urls = fileURLs(on: pasteboard, items: items)
            // The providers are the pasteboard's items in order. With another count they can't be
            // matched up: files are still taken from the pasteboard, anything else from the providers.
            var providers = providers
            if providers.count != items.count {
                let allFiles = !items.isEmpty && urls.allSatisfy { $0 != nil }
                Trace.event(
                    "attach.drop",
                    "items=\(items.count) providers=\(providers.count) route=\(allFiles ? "pasteboard" : "providers")")
                guard allFiles else { return DroppedItems(sources: providers.map { .provider($0) }, folder: folder) }
                providers = []
            }
            var promises =
                (pasteboard.readObjects(forClasses: [NSFilePromiseReceiver.self]) as? [NSFilePromiseReceiver])
                ?? []
            var sources: [Source] = []
            for (index, item) in items.enumerated() {
                let provider = providers.indices.contains(index) ? providers[index] : nil
                let types = item.types.map(\.rawValue)
                let source: Source
                if let url = urls[index] {
                    source = take(url, into: folder)
                } else if let provider, provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    source = .provider(provider)
                } else if types.contains(where: { NSFilePromiseReceiver.readableDraggedTypes.contains($0) }),
                    !promises.isEmpty
                {
                    source = .promise(receive(promises.removeFirst(), into: folder))
                } else if let provider {
                    source = .provider(provider)
                } else {
                    source = .unreadable(name: nil)
                }
                Trace.event("attach.drop", "item=\(index) route=\(source.route) types=\(Self.traced(types))")
                sources.append(source)
            }
            return DroppedItems(sources: sources, folder: folder)
        }

        /// Each item's file URL, by the pasteboard's own reading, which is how a sandboxed app gets
        /// its grant to the file, as paste reads them (`PastedAttachments`). It returns the URLs of
        /// the items that have one, in order. Resolved: Finder's are references
        /// (`file:///.file/id=…`), which name no file.
        private static func fileURLs(on pasteboard: NSPasteboard, items: [NSPasteboardItem]) -> [URL?] {
            var read =
                (pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL])
                ?? []
            let carrying = items.map { $0.types.contains(.fileURL) }
            guard read.count == carrying.filter({ $0 }).count else {
                Trace.event("attach.drop", "urls=\(read.count) carrying=\(carrying.filter { $0 }.count) route=none")
                return items.map { _ in nil }
            }
            return carrying.map { has in
                guard has else { return nil }
                let url = read.removeFirst()
                return (url as NSURL).filePathURL ?? url
            }
        }

        /// Cloned now only if it could vanish: a single file, in a temporary folder or of a kind
        /// that can't be told, on this disk, where a clone is instant. A lasting file, or one on
        /// another disk (never a staged one), is read where it is, after the drop, off the main
        /// thread. A folder can't be attached.
        private static func take(_ url: URL, into folder: URL) -> Source {
            let start = ContinuousClock.now
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let values = try? url.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey])
            if values?.isDirectory == true {
                Trace.event("attach.drop.file", "copied=0 reason=folder")
                return .folder(name: url.lastPathComponent)
            }
            if values?.isRegularFile == true, !DroppedFiles.isTemporary(url) {
                Trace.event("attach.drop.file", "copied=0 reason=lasting")
                return .file(url)
            }
            guard values?.isRegularFile != false, sameVolume(url, folder) else {
                Trace.event("attach.drop.file", "copied=0 reason=otherDisk")
                return .file(url)
            }
            var holder: URL?
            do {
                let made = try DroppedFiles.holder(in: folder)
                holder = made
                let copy = made.appending(path: url.lastPathComponent)
                try FileManager.default.copyItem(at: url, to: copy)
                let bytes = (try? copy.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                Trace.event(
                    "attach.drop.file",
                    "copied=1 bytes=\(bytes) ms=\(Trace.milliseconds(ContinuousClock.now - start))")
                return .copy(copy, original: url)
            } catch {
                if let holder { try? FileManager.default.removeItem(at: holder) }
                let error = error as NSError
                Trace.event(
                    "attach.drop.file",
                    "copied=0 exists=\(FileManager.default.fileExists(atPath: url.path) ? 1 : 0) error=\(error.domain):\(error.code)"
                )
                // Gone already, or not ours to copy: read where it is, which says so if it can't.
                return .file(url)
            }
        }

        private static func sameVolume(_ url: URL, _ folder: URL) -> Bool {
            try? DroppedFiles.prepare(folder)
            let key = URLResourceKey.volumeIdentifierKey
            guard let here = try? url.resourceValues(forKeys: [key]).volumeIdentifier,
                let there = try? folder.resourceValues(forKeys: [key]).volumeIdentifier
            else { return false }
            return here.isEqual(there)
        }

        /// Starts the promised file coming, during the drop, as the receiver requires.
        private static func receive(_ receiver: NSFilePromiseReceiver, into folder: URL) -> PromisedFile {
            guard let holder = try? DroppedFiles.holder(in: folder) else {
                let promised = PromisedFile(name: receiver.fileNames.first)
                promised.land(.failure(CocoaError(.fileWriteUnknown)))
                return promised
            }
            let promised = PromisedFile(name: receiver.fileNames.first, holder: holder)
            let start = ContinuousClock.now
            receiver.receivePromisedFiles(atDestination: holder, options: [:], operationQueue: promiseQueue) {
                url, error in
                let ms = Trace.milliseconds(ContinuousClock.now - start)
                if let error {
                    let error = error as NSError
                    Trace.event("attach.drop.promise", "landed=0 ms=\(ms) error=\(error.domain):\(error.code)")
                    promised.land(.failure(error))
                } else {
                    let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                    // Too late, given up on already: nothing tells of it, so it goes.
                    let late = !promised.land(.success(url))
                    Trace.event("attach.drop.promise", "landed=1 bytes=\(bytes) ms=\(ms) late=\(late ? 1 : 0)")
                    // Only this one: a promise can bring several, and an earlier one may be being read.
                    if late { try? FileManager.default.removeItem(at: url) }
                }
            }
            return promised
        }

        private static let promiseQueue: OperationQueue = {
            let queue = OperationQueue()
            queue.qualityOfService = .userInitiated
            return queue
        }()

        /// Types alone, never names: a file's type and the app's own pasteboard types are all that's here.
        private static func traced(_ types: [String]) -> String {
            types.prefix(12).joined(separator: ",")
        }
    }

    extension DroppedItems.Source {
        var route: String {
            switch self {
            case .copy: "copy"
            case .file: "file"
            case .promise: "promise"
            case .provider: "provider"
            case .folder: "folder"
            case .unreadable: "none"
            }
        }
    }
#endif
