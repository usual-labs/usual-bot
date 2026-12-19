import HermesKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

extension EnvironmentValues {
    /// Reads files agents name in chats from the gateway; set by the signed-in window.
    @Entry var media: MediaStore?
    /// GPT-Live sessions for voice calls; set by the app.
    @Entry var voiceLive: VoiceLiveService?
    /// Speech to text on the gateway, for dictation; set by the app.
    @Entry var transcriber: GatewayTranscriber?
    /// Text to speech on the gateway, for Gateway calls; set by the app.
    @Entry var speaker: GatewaySpeaker?
    /// The profile whose files a message names: the chat's agent, or a room reply's author.
    @Entry var mediaProfile: String?
    /// Transcripts of the voice memos in a reply, by path (`SpokenAudio.transcripts`).
    @Entry var spokenTexts: [String: String] = [:]
    /// Where audio and video play: the main window, or the ⌥Space panel. Leaving one stops only
    /// what plays there.
    @Entry var playbackScope = "window"
}

enum MediaLoading {
    enum Kind {
        case image, audio, video, file

        var isPlayable: Bool { self == .audio || self == .video }
    }

    /// Image types that draw inline; anything else is a file to save.
    static let imageExtensions: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "tif", "tiff"]
    /// Types that get a player. Some, like Ogg or WebM, may not play here; those say so and can
    /// still be shared.
    static let audioExtensions: Set<String> = [
        "mp3", "m4a", "aac", "wav", "aif", "aiff", "aifc", "caf", "flac", "ogg", "oga", "opus",
    ]
    static let videoExtensions: Set<String> = ["mp4", "m4v", "mov", "webm", "mkv", "avi", "3gp"]

    static func isImage(_ path: String) -> Bool {
        imageExtensions.contains((path as NSString).pathExtension.lowercased())
    }

    static func kind(of path: String) -> Kind {
        let ext = (path as NSString).pathExtension.lowercased()
        if imageExtensions.contains(ext) { return .image }
        if audioExtensions.contains(ext) { return .audio }
        if videoExtensions.contains(ext) { return .video }
        return .file
    }

    @MainActor static func data(
        _ source: MediaSource, store: MediaStore?, profile: String?
    ) async throws -> Data {
        switch source {
        case .gateway(let path):
            guard let store, let profile else { throw GatewayError.disconnected }
            return try await store.file(at: path, profile: profile)
        case .web(let url):
            let (data, response) = try await URLSession.shared.data(from: url)
            guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else {
                throw GatewayError.invalidResponse
            }
            return data
        }
    }

    /// A decoded copy no larger than `maxPixels` on its long side, the right way up. Decoded away
    /// from the main thread: a chat's photos took tens of milliseconds there each time it opened.
    static func image(_ data: Data, maxPixels: Int) async -> Image? {
        await decodedAway(data, maxPixels: maxPixels)?.image
    }

    /// `decoded`, away from the main thread.
    static func decodedAway(_ data: Data, maxPixels: Int) async -> (image: Image, pixels: CGSize)? {
        await Task.detached(priority: .userInitiated) { decoded(data, maxPixels: maxPixels) }.value
    }

    /// The decoded copy and its size in pixels.
    static func decoded(_ data: Data, maxPixels: Int) -> (image: Image, pixels: CGSize)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let image = CGImageSourceCreateThumbnailAtIndex(
                source, 0,
                [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceThumbnailMaxPixelSize: maxPixels,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                ] as CFDictionary)
        else { return nil }
        return (Image(decorative: image, scale: 1), CGSize(width: image.width, height: image.height))
    }

    /// How big an image shows in a reply: its own shape, at most `limit`, and no bigger than its
    /// pixels at 2× (so a small icon stays small).
    static func displaySize(pixels: CGSize, limit: CGSize) -> CGSize {
        guard pixels.width > 0, pixels.height > 0 else { return limit }
        let scale = min(limit.width / pixels.width, limit.height / pixels.height, 0.5)
        return CGSize(width: (pixels.width * scale).rounded(), height: (pixels.height * scale).rounded())
    }

    /// Writes the bytes to a temporary file named `name`, for Share and Save.
    static func temporaryFile(_ data: Data, name: String) -> URL? {
        let folder = FileManager.default.temporaryDirectory.appending(
            path: "UsualBot-media", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: name.isEmpty ? "image" : name)
        return (try? data.write(to: url)) != nil ? url : nil
    }
}

/// A `MEDIA:` file in a reply: an image inline, audio and video with a player, anything else as
/// a file you can save.
struct MediaView: View {
    let path: String
    /// The reply asked for its audio as a voice message.
    var voice = false

    @Environment(\.spokenTexts) private var spokenTexts

    var body: some View {
        switch MediaLoading.kind(of: path) {
        case .image:
            ReplyImage(source: .gateway(path), name: (path as NSString).lastPathComponent)
        case .audio:
            let transcript = spokenTexts[path]
            AudioMessage(
                path: path, isVoice: voice || transcript != nil || SpokenAudio.isSpeechFile(path),
                transcript: transcript)
        case .video:
            VideoMessage(path: path)
        case .file:
            MediaFile(path: path)
        }
    }
}

/// An image in a reply: loads, shows inline, and opens in the file viewer on tap (full size in a
/// sheet where there's no viewer).
struct ReplyImage: View {
    let source: MediaSource
    let name: String

    @Environment(\.media) private var store
    @Environment(\.mediaProfile) private var profile
    @Environment(\.openFile) private var openFile
    @State private var phase = Phase.loading
    @State private var viewing = false

    enum Phase {
        case loading
        case loaded(Data, Image, CGSize)
        case failed(String)
    }

    /// Decoded at most this big, for showing in a reply.
    private static let maxPixels = 1400

    private var cacheKey: String { DecodedImages.key(source, profile: profile, maxPixels: Self.maxPixels) }

    /// What's shown: an image decoded before draws at once, while `load` confirms it.
    private var shown: Phase {
        if case .loading = phase, let cached = DecodedImages.shared.entry(cacheKey) {
            return .loaded(cached.data, cached.image, cached.pixels)
        }
        return phase
    }

    var body: some View {
        Group {
            switch shown {
            case .loading:
                RoundedRectangle(cornerRadius: 14)
                    .fill(Theme.selection)
                    .zoomedFrame(width: 280, height: 180)
                    .overlay { ProgressView().controlSize(.small) }
            case .loaded(_, let image, let pixels):
                // Sized to the image's own shape, so the rounded border hugs it, and narrower on a
                // screen too narrow for that size.
                let size = MediaLoading.displaySize(pixels: pixels, limit: CGSize(width: 420, height: 360))
                Button {
                    open()
                } label: {
                    image.resizable()
                        .aspectRatio(size, contentMode: .fit)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.border))
                        .frame(maxWidth: size.width)
                }
                .buttonStyle(.clickable)
                .accessibilityHint(Text("Open \(name)"))
            case .failed(let reason):
                AttachmentTile(kind: .image, name: name)
                    .tip(reason)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityLabel(Text("Image \(name)"))
        .task(id: source) { await load() }
        .sheet(isPresented: $viewing) {
            if case .loaded(let data, _, _) = shown { MediaViewer(data: data, name: name) }
        }
    }

    private func open() {
        guard let openFile else {
            viewing = true
            return
        }
        guard case .loaded(let data, _, _) = shown else { return }
        openFile(ViewedFile(source: source, name: name, profile: profile, kind: .image, data: data))
    }

    private func load() async {
        let key = cacheKey
        // Already showing from the cache: nothing to read, and no second layout.
        if DecodedImages.shared.entry(key) != nil { return }
        do {
            let data = try await MediaLoading.data(source, store: store, profile: profile)
            guard let decoded = await MediaLoading.decodedAway(data, maxPixels: Self.maxPixels) else {
                phase = .failed(String(localized: "This isn't an image Usual Bot can show."))
                return
            }
            DecodedImages.shared.keep(.init(data: data, image: decoded.image, pixels: decoded.pixels), as: key)
            phase = .loaded(data, decoded.image, decoded.pixels)
        } catch {
            phase = .failed(AppModel.describe(error))
        }
    }
}

/// A non-image file in a reply: its name, which opens a PDF or Markdown file in the viewer, and a
/// way to save it.
struct MediaFile: View {
    let path: String

    @Environment(\.media) private var store
    @Environment(\.mediaProfile) private var profile
    @State private var file: URL?
    @State private var problem: String?

    private var name: String { (path as NSString).lastPathComponent }

    var body: some View {
        HStack(spacing: 8) {
            AttachmentTile(kind: .file, name: name, gatewayPath: path)
            if let file {
                ShareLink(item: file) { Image(systemName: "square.and.arrow.up") }
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(.secondary)
                    .tip("Share", hint: false)
                    .accessibilityLabel(Text("Share \(name)"))
            } else {
                Button("Get File", systemImage: "arrow.down.circle") { Task { await fetch() } }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(.secondary)
                    .tip(problem ?? String(localized: "Get File"), hint: false)
                    .accessibilityHint(Text(problem ?? String(localized: "Get \(name) from the gateway")))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func fetch() async {
        do {
            let data = try await MediaLoading.data(.gateway(path), store: store, profile: profile)
            file = MediaLoading.temporaryFile(data, name: name)
        } catch {
            problem = AppModel.describe(error)
        }
    }
}

/// An image full size, with Share, and Save on the Mac.
struct MediaViewer: View {
    let data: Data
    let name: String

    @Environment(\.dismiss) private var dismiss
    @State private var image: Image?
    @State private var file: URL?
    #if os(macOS)
        @State private var saving = false
    #endif

    var body: some View {
        NavigationStack {
            ZStack {
                if let image {
                    image.resizable().scaledToFit()
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding([.horizontal, .bottom], 18)
            .navigationTitle(name)
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                }
                if let file {
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(item: file) { Label("Share", systemImage: "square.and.arrow.up") }
                            .tip("Share")
                    }
                }
                #if os(macOS)
                    ToolbarItem(placement: .primaryAction) {
                        Button("Save…", systemImage: "square.and.arrow.down") { saving = true }
                    }
                #endif
            }
        }
        .tint(Theme.ink)
        #if os(macOS)
            .frame(minWidth: 520, idealWidth: 900, minHeight: 420, idealHeight: 700)
            .fileExporter(
                isPresented: $saving, item: data,
                contentTypes: [UTType(filenameExtension: (name as NSString).pathExtension) ?? .data],
                defaultFilename: name
            ) { _ in }
        #endif
        .task {
            image = await MediaLoading.image(data, maxPixels: 4096)
            file = MediaLoading.temporaryFile(data, name: name)
        }
    }
}
