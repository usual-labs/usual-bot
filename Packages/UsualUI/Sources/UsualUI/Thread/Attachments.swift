import HermesKit
import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// What a message box needs to send files with a message, in a chat or a room whose gateway
/// takes them.
struct AttachmentSending {
    @Binding var attachments: [Attachment]
    /// Between turns, or into the queue behind a reply, and not already uploading.
    let canSend: Bool
    let isUploading: Bool
    let send: (String, [Attachment]) async -> Bool
    /// Chats only: a voice note goes with its transcript from the Bot's own speech-to-text. A room
    /// has no one Bot to hear it, and shows its files as tiles with no player.
    var takesVoiceNotes = false
    /// The largest file that can go: what a video from Photos or the camera is made to fit
    /// (`VideoPreparing`). A room takes less than a chat.
    var fileLimit = Attachment.fileSizeLimit
}

// MARK: - Reading files

enum AttachmentLoader {
    /// Reads a file the user picked or dropped. Off the main thread: files can be large.
    static func load(_ url: URL) async -> Attachment? {
        await Task.detached(priority: .userInitiated) {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else { return nil }
            return make(name: url.lastPathComponent, data: data)
        }.value
    }

    /// A file ready for the gateway: photos (HEIC) and TIFFs become JPEG.
    static func make(name: String, data: Data) -> Attachment {
        .converting(name: name, data: data)
    }

    /// Files dropped or pasted: Finder and Files hand over URLs; browsers and Photos often only
    /// image data. On the main actor, where the providers come from; the loading itself runs in
    /// the providers' own callbacks.
    @MainActor static func load(_ providers: [NSItemProvider]) async -> [Attachment] {
        var attachments: [Attachment] = []
        for provider in providers {
            if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
                let url = await fileURL(from: provider), let attachment = await load(url)
            {
                attachments.append(attachment)
            } else if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier),
                let data = await imageData(from: provider)
            {
                let ext = provider.registeredContentTypes.first { $0.conforms(to: .image) }?.preferredFilenameExtension
                attachments.append(make(name: (provider.suggestedName ?? "Image") + "." + (ext ?? "png"), data: data))
            }
        }
        return attachments
    }

    @MainActor private static func fileURL(from provider: NSItemProvider) async -> URL? {
        await withCheckedContinuation { continuation in
            _ = provider.loadObject(ofClass: URL.self) { url, _ in continuation.resume(returning: url) }
        }
    }

    @MainActor private static func imageData(from provider: NSItemProvider) async -> Data? {
        await withCheckedContinuation { continuation in
            _ = provider.loadDataRepresentation(for: .image) { data, _ in continuation.resume(returning: data) }
        }
    }
}

// MARK: - Picking files

/// The + at the start of the message box. On the Mac it opens a file picker, or a menu of that
/// and a voice note; on iPhone it offers Photos, the camera, a document scan, Files and a voice note.
struct AttachButton: View {
    let add: ([Attachment]) -> Void
    /// Starts recording a voice note; `nil` where one can't be made now.
    var voiceNote: (() -> Void)?
    /// iPhone: starts preparing a video by its name, from a file the closure hands over
    /// (`PreparingVideos`); `nil` offers photos only.
    var addVideo: ((String, @escaping @Sendable () async throws -> URL) -> Void)?
    /// The largest file that can go, which caps a recording's length.
    var fileLimit = Attachment.fileSizeLimit

    @State private var choosingFiles = false
    #if os(iOS)
        @State private var choosingPhotos = false
        @State private var photos: [PhotosPickerItem] = []
        @State private var takingPhoto = false
        @State private var scanning = false
    #endif

    var body: some View {
        picker
            .fileImporter(isPresented: $choosingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) {
                result in
                guard case .success(let urls) = result else { return }
                Task {
                    var picked: [Attachment] = []
                    for url in urls {
                        if let attachment = await AttachmentLoader.load(url) { picked.append(attachment) }
                    }
                    add(picked)
                }
            }
    }

    #if os(macOS)
        /// Continuity Camera's Scan Documents isn't here: AppKit offers it only to an editable
        /// view's own context menu, not to a SwiftUI menu.
        @ViewBuilder private var picker: some View {
            if let voiceNote {
                Menu {
                    Button("Choose Files…", systemImage: "folder") { choosingFiles = true }
                    Button("Record Voice Note", systemImage: "waveform", action: voiceNote)
                } label: {
                    icon
                }
                .menuStyle(.button)
                .menuIndicator(.hidden)
                .composerGlass()
                .tip("Attach", hint: false)
                .accessibilityLabel(Text("Attach"))
            } else {
                Button {
                    choosingFiles = true
                } label: {
                    icon
                }
                .composerGlass()
                .tip("Attach Files")
                .accessibilityLabel(Text("Attach Files"))
            }
        }
    #else
        private var picker: some View {
            Menu {
                Button("Photo Library", systemImage: "photo.on.rectangle") { choosingPhotos = true }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    if recordsVideo {
                        Button("Take Photo or Video", systemImage: "camera") { takingPhoto = true }
                    } else {
                        Button("Take Photo", systemImage: "camera") { takingPhoto = true }
                    }
                }
                if ScannedDocument.isSupported {
                    Button("Scan Document", systemImage: "doc.viewfinder") { scanning = true }
                }
                Button("Choose Files…", systemImage: "folder") { choosingFiles = true }
                if let voiceNote {
                    Divider()
                    Button("Record Voice Note", systemImage: "waveform", action: voiceNote)
                }
            } label: {
                icon
            }
            .menuStyle(.button)
            .composerGlass()
            .accessibilityLabel(Text("Attach"))
            // As stored: a video is made smaller here anyway, and Photos converting it first would
            // only add a wait.
            .photosPicker(
                isPresented: $choosingPhotos, selection: $photos, maxSelectionCount: 10,
                matching: addVideo == nil ? .images : .any(of: [.images, .videos]), preferredItemEncoding: .current
            )
            .onChange(of: photos) { _, items in
                guard !items.isEmpty else { return }
                photos = []
                Task { add(await load(items)) }
            }
            .fullScreenCover(isPresented: $takingPhoto) {
                CameraPicker(
                    recordsVideo: recordsVideo, longestVideo: VideoPlan.longestSeconds(budget: fileLimit)
                ) { taken in
                    switch taken {
                    case .photo(let data): add([AttachmentLoader.make(name: "Photo.jpg", data: data)])
                    case .video(let url): addVideo?("Video") { url }
                    }
                }
                .ignoresSafeArea()
            }
            .fullScreenCover(isPresented: $scanning) {
                DocumentScanner { pages in
                    Task { add(await Task.detached { await ScannedDocument.attachments(pages: pages) }.value) }
                }
                .ignoresSafeArea()
            }
        }

        /// The camera offers video where there's somewhere to prepare it and the camera records.
        private var recordsVideo: Bool {
            addVideo != nil
                && UIImagePickerController.availableMediaTypes(for: .camera)?.contains(UTType.movie.identifier) == true
        }

        /// Photos are read whole, as they're small; each video starts preparing at once, from a
        /// file, and its chip shows meanwhile. A Live Photo is a photo.
        private func load(_ items: [PhotosPickerItem]) async -> [Attachment] {
            var attachments: [Attachment] = []
            var videos = 0
            for item in items {
                if let addVideo, Self.isVideo(item) {
                    videos += 1
                    addVideo("Video \(videos)") {
                        guard let movie = try await item.loadTransferable(type: PickedMovie.self) else {
                            throw CocoaError(.fileReadNoSuchFile)
                        }
                        return movie.url
                    }
                    continue
                }
                guard let data = try? await item.loadTransferable(type: Data.self) else { continue }
                let ext = item.supportedContentTypes.first?.preferredFilenameExtension ?? "jpg"
                attachments.append(AttachmentLoader.make(name: "Photo \(attachments.count + 1).\(ext)", data: data))
            }
            return attachments
        }

        static func isVideo(_ item: PhotosPickerItem) -> Bool {
            let types = item.supportedContentTypes
            return types.contains { $0.conforms(to: .movie) } && !types.contains { $0.conforms(to: .image) }
        }
    #endif

    private var icon: some View {
        ComposerGlyph(systemImage: "plus")
    }
}

#if os(iOS)
    /// The system camera, returning a photo as JPEG, or a video as a file in
    /// `VideoPreparing.folder`, to be made smaller before it goes.
    private struct CameraPicker: UIViewControllerRepresentable {
        enum Taken {
            case photo(Data)
            case video(URL)
        }

        var recordsVideo = false
        /// A recording stops by itself once it couldn't be sent.
        var longestVideo: Double = 0
        let take: (Taken) -> Void
        @Environment(\.dismiss) private var dismiss

        func makeUIViewController(context: Context) -> UIImagePickerController {
            let picker = UIImagePickerController()
            picker.sourceType = .camera
            if recordsVideo {
                picker.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
                // It's made smaller to send; this is what it's made from.
                picker.videoQuality = .typeHigh
                picker.videoMaximumDuration = longestVideo
            }
            picker.delegate = context.coordinator
            return picker
        }

        func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

        func makeCoordinator() -> Coordinator { Coordinator(self) }

        final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
            let parent: CameraPicker
            init(_ parent: CameraPicker) { self.parent = parent }

            func imagePickerController(
                _ picker: UIImagePickerController,
                didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
            ) {
                if let movie = info[.mediaURL] as? URL {
                    // The camera's own file goes when this returns.
                    let copy = VideoPreparing.newFile(extension: movie.pathExtension)
                    if (try? FileManager.default.copyItem(at: movie, to: copy)) != nil { parent.take(.video(copy)) }
                } else if let image = info[.originalImage] as? UIImage,
                    let data = image.jpegData(compressionQuality: 0.85)
                {
                    parent.take(.photo(data))
                }
                parent.dismiss()
            }

            func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
        }
    }
#endif

// MARK: - Showing attachments

/// Attachments waiting in the message box, each with a button to remove it, and pictures with one
/// to mark them up (`MarkupSheet`). A long paste shows its first line and opens to change it; a
/// voice note shows what was heard in it.
struct AttachmentChips: View {
    @Binding var attachments: [Attachment]
    var voiceNotes: VoiceNoteRecorder?
    /// Videos being made small enough to send, after the attachments; and the stills of those ready.
    var videos: PreparingVideos?
    /// Takes a paste out of the attachments and puts its text in the box.
    var putBack: ((Attachment, String) -> Void)?

    @Environment(\.pictureViewing) var pictureViewing

    /// The picture being marked up.
    @State private var marking: Attachment?
    /// Marked-up pictures' originals and marks, by the marked copy's ID, to carry on from.
    @State private var marked: [Attachment.ID: MarkedPicture] = [:]

    struct MarkedPicture {
        let original: Attachment
        let markup: Markup
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(attachments) { attachment in
                    chipTile(attachment)
                        .overlay(alignment: .bottomTrailing) {
                            if attachment.kind == .image { markUpButton(attachment) }
                        }
                        .overlay(alignment: .topTrailing) {
                            removeButton(attachment.name) { attachments.removeAll { $0.id == attachment.id } }
                        }
                }
                if let videos {
                    ForEach(videos.items) { video in
                        VideoChip(
                            name: video.name, still: video.still, seconds: video.seconds, preparing: true,
                            progress: video.progress
                        )
                        .overlay(alignment: .topTrailing) {
                            // Stops the export, and its work files go.
                            removeButton(video.name) { videos.remove(video.id) }
                        }
                    }
                }
            }
            .padding(.horizontal, Self.margin)
            .padding(.top, Self.margin)
        }
        .sheet(item: $marking) { attachment in
            let before = marked[attachment.id]
            MarkupSheet(original: before?.original ?? attachment, markup: before?.markup ?? Markup()) { copy, markup in
                replace(attachment, with: copy, original: before?.original ?? attachment, markup: markup)
            }
        }
        .onChange(of: attachments.map(\.id)) { _, ids in
            marked = marked.filter { ids.contains($0.key) }
            videos?.keep(ids)
        }
    }

    private func removeButton(_ name: String, remove: @escaping () -> Void) -> some View {
        Button(action: remove) {
            Image(systemName: "xmark")
                .zoomedFont(size: 9, weight: .bold)
                .foregroundStyle(Theme.primaryInk)
                .zoomedFrame(width: 18, height: 18)
                .background(Theme.primary, in: Circle())
                .padding(4)
                .contentShape(Circle())
                .touchTarget(width: 26, height: 26)
        }
        .buttonStyle(.clickable)
        .macTip("Remove", hint: false)
        .accessibilityLabel(Text("Remove \(name)"))
    }

    private func markUpButton(_ attachment: Attachment) -> some View {
        Button {
            marking = attachment
        } label: {
            Image(systemName: "pencil.tip")
                .zoomedFont(size: 9, weight: .bold)
                .foregroundStyle(Theme.primaryInk)
                .zoomedFrame(width: 18, height: 18)
                .background(Theme.primary, in: Circle())
                .padding(4)
                .contentShape(Circle())
                .touchTarget(width: 26, height: 26)
        }
        .buttonStyle(.clickable)
        .tip("Mark Up", hint: false)
        .accessibilityLabel(Text("Mark Up \(attachment.name)"))
        .accessibilityHint(Text("Draw on it and add numbered notes"))
    }

    /// Puts the marked-up copy where the picture was, or the original back when the marks were
    /// all taken away.
    private func replace(_ attachment: Attachment, with copy: Attachment?, original: Attachment, markup: Markup) {
        guard let index = attachments.firstIndex(where: { $0.id == attachment.id }) else { return }
        marked[attachment.id] = nil
        let now = copy ?? original
        attachments[index] = now
        if copy != nil { marked[now.id] = MarkedPicture(original: original, markup: markup) }
    }

    /// Mac: a picture waiting here opens in the window's picture viewer, among the box's others.
    /// iPhone keeps its sheet.
    func viewing(_ attachment: Attachment) -> (() -> Void)? {
        #if os(macOS)
            let pictures = attachments.filter { $0.kind == .image }
            guard let pictureViewing, let start = pictures.firstIndex(where: { $0.id == attachment.id }) else {
                return nil
            }
            return { pictureViewing.show(pictures.map(ChatPicture.init(waiting:)), start) }
        #else
            return nil
        #endif
    }

    #if os(iOS)
        /// Inside the scroll view, where the remove buttons' hit areas reach past the tiles.
        private static let margin: CGFloat = 10
    #else
        private static let margin: CGFloat = 4
    #endif
}

/// One attachment: an image as a thumbnail, anything else as a named file. An image, PDF or
/// Markdown file on the gateway opens in the file viewer; with no viewer, an image opens full size.
struct AttachmentTile: View {
    let kind: Attachment.Kind
    let name: String
    /// The image's bytes when this device has them.
    var imageData: Data?
    /// Where the file is on the gateway: to load an image this device doesn't have, and to open
    /// the file in the viewer.
    var gatewayPath: String?
    /// Opens a picture that isn't on the gateway yet in the window's picture viewer.
    var view: (() -> Void)?

    @Environment(\.media) private var store
    @Environment(\.mediaProfile) private var profile
    @Environment(\.openFile) private var openFile
    @State private var loaded: Data?
    @State private var thumbnail: Image?
    @State private var failed = false
    @State private var viewing = false
    @ScaledSize(relativeTo: .footnote) private var nameWidth: CGFloat = 180

    private var data: Data? { imageData ?? loaded ?? cached?.data }

    private static let thumbnailPixels = 400

    /// A gateway image's thumbnail made before, shown at once (`DecodedImages`).
    private var cached: DecodedImages.Entry? {
        guard imageData == nil, let gatewayPath else { return nil }
        return DecodedImages.shared.entry(
            DecodedImages.key(.gateway(gatewayPath), profile: profile, maxPixels: Self.thumbnailPixels))
    }

    var body: some View {
        Group {
            if kind == .image, !failed, data != nil || gatewayPath != nil {
                Button {
                    openImage()
                } label: {
                    ZStack {
                        RoundedRectangle(cornerRadius: 12).fill(Theme.selection)
                        (thumbnail ?? cached?.image)?.resizable().scaledToFill()
                    }
                    .zoomedFrame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                }
                .buttonStyle(.clickable)
                // On the button, not around it, so VoiceOver can still open it.
                .accessibilityLabel(Text("Image \(name)"))
                .accessibilityHint(canOpenImage ? Text("Opens it full size") : Text(""))
                .task(id: imageData) { await show() }
                .sheet(isPresented: $viewing) {
                    if let data { MediaViewer(data: data, name: name) }
                }
            } else if kind == .file, let document {
                Button {
                    openFile?(document)
                } label: {
                    named
                }
                .buttonStyle(.clickable)
                .accessibilityHint(Text("Opens it in the viewer"))
            } else {
                named
            }
        }
    }

    private var named: some View {
        HStack(spacing: 8) {
            Image(systemName: symbol)
                .scaledFont(size: 15)
                .foregroundStyle(Theme.secondaryInk)
            Text(shownName)
                .scaledFont(size: 13)
                .foregroundStyle(Theme.ink)
                .lineLimit(1, accessibility: 3)
                .truncationMode(.middle)
                // As wide as the name, up to a limit that grows with the text; longer names
                // shorten in the middle.
                .frame(maxWidth: min(nameWidth, 300), alignment: .leading)
                .fixedSize(horizontal: true, vertical: false)
        }
        .padding(.horizontal, 12)
        .zoomedFrame(minHeight: 40)
        .background(Theme.selection, in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(kind == .image ? "Image \(shownName)" : "File \(shownName)"))
    }

    /// A long paste (`PastedText`) by what it is rather than its generated name.
    private var shownName: String { PastedText.isPasted(name) ? String(localized: "Pasted text") : name }

    private var symbol: String {
        if kind == .image { return "photo" }
        if PastedText.isPasted(name) { return "text.alignleft" }
        return FileKind(path: name)?.symbol ?? "doc"
    }

    /// A PDF or Markdown file on the gateway, where there's a viewer to open it in.
    private var document: ViewedFile? {
        guard openFile != nil, let gatewayPath, let kind = FileKind(path: gatewayPath), kind != .image else {
            return nil
        }
        return ViewedFile(source: .gateway(gatewayPath), name: name, profile: profile, kind: kind)
    }

    private var canOpenImage: Bool { data != nil || (openFile != nil && gatewayPath != nil) }

    /// In the viewer when the image is on the gateway, or waiting in a Mac window's message box;
    /// otherwise (iPhone's message box, the ⌥Space panel, no viewer here) full size in a sheet.
    private func openImage() {
        if let openFile, let gatewayPath {
            openFile(ViewedFile(source: .gateway(gatewayPath), name: name, profile: profile, kind: .image, data: data))
        } else if let view {
            view()
        } else {
            viewing = data != nil
        }
    }

    /// A small decoded copy, so a 12-megapixel photo doesn't sit in memory at full size. Images
    /// sent from another device, or before a relaunch, load from the gateway; one that can't
    /// shows by name.
    private func show() async {
        if cached != nil { return }
        if data == nil, let gatewayPath {
            loaded = try? await MediaLoading.data(.gateway(gatewayPath), store: store, profile: profile)
        }
        var decoded: (image: Image, pixels: CGSize)?
        if let data { decoded = await MediaLoading.decodedAway(data, maxPixels: Self.thumbnailPixels) }
        if let decoded, imageData == nil, let gatewayPath, let data {
            DecodedImages.shared.keep(
                .init(data: data, image: decoded.image, pixels: decoded.pixels),
                as: DecodedImages.key(.gateway(gatewayPath), profile: profile, maxPixels: Self.thumbnailPixels))
        }
        thumbnail = decoded?.image
        failed = thumbnail == nil
    }
}

extension EnvironmentValues {
    /// Images this device sent, by their path on the gateway (`ChatThread.sentImages`).
    @Entry var sentImages: [String: Data] = [:]
}

/// A message's attachment tiles in rows, each row against the trailing edge, as your bubble is.
/// One row that never wraps made photos that could only show by name widen the whole
/// conversation past an iPhone's screen.
struct AttachmentRows: Layout {
    var spacing: CGFloat = 6

    /// The tiles of each row, by index: as many as fit in `width`, in order; at least one a row.
    static func rows(_ widths: [CGFloat], in width: CGFloat, spacing: CGFloat) -> [[Int]] {
        var rows: [[Int]] = []
        var used: CGFloat = 0
        for (index, tile) in widths.enumerated() {
            if let last = rows.indices.last, used + spacing + tile <= width {
                rows[last].append(index)
                used += spacing + tile
            } else {
                rows.append([index])
                used = tile
            }
        }
        return rows
    }

    private func sizes(_ subviews: Subviews, in width: CGFloat) -> [CGSize] {
        subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let sizes = sizes(subviews, in: width)
        let rows = Self.rows(sizes.map(\.width), in: width, spacing: spacing)
        let widths = rows.map { row in row.map { sizes[$0].width }.reduce(0, +) + CGFloat(row.count - 1) * spacing }
        let heights = rows.map { row in row.map { sizes[$0].height }.max() ?? 0 }
        return CGSize(
            width: widths.max() ?? 0, height: heights.reduce(0, +) + CGFloat(max(rows.count - 1, 0)) * spacing)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let sizes = sizes(subviews, in: bounds.width)
        var y = bounds.minY
        for row in Self.rows(sizes.map(\.width), in: bounds.width, spacing: spacing) {
            var x = bounds.maxX
            for index in row.reversed() {
                x -= sizes[index].width
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(sizes[index]))
                x -= spacing
            }
            y += (row.map { sizes[$0].height }.max() ?? 0) + spacing
        }
    }
}
