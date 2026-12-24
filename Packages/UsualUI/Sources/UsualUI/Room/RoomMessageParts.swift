import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// What a member's reply answers, over the reply: a line of the original in its writer's colour.
/// Clicking it shows the original. Only there when something came between the two (`RoomReplies`).
struct RoomReplyQuote: View {
    let author: String
    let text: String
    let color: Color
    let show: () -> Void

    var body: some View {
        Button(action: show) {
            HStack(spacing: 6) {
                Capsule().fill(color.opacity(0.7)).frame(width: 2)
                Image(systemName: "arrowshape.turn.up.left")
                    .imageScale(.small)
                    .foregroundStyle(Theme.secondaryInk)
                (Text(author).foregroundStyle(color).fontWeight(.semibold)
                    + Text(verbatim: "  ") + Text(text).foregroundStyle(Theme.secondaryInk))
                    .scaledFont(size: 12.5)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            .fixedSize(horizontal: false, vertical: true)
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Answering \(author): \(text)"))
        .accessibilityHint(Text("Shows that message"))
    }
}

/// The files that came with a room message, as tiles: images as pictures, the rest by name. They
/// load from the gateway as they're shown (`groups.attachment.download`).
struct RoomFilesRow: View {
    let files: [RoomFile]
    let room: RoomThread
    /// Yours sit against the trailing edge, as your bubble does.
    let isMine: Bool

    var body: some View {
        HStack(spacing: 0) {
            if isMine { Spacer(minLength: 64) }
            AttachmentRows(spacing: 6) {
                ForEach(files) { RoomFileTile(file: $0, room: room) }
            }
            if !isMine { Spacer(minLength: 0) }
        }
    }
}

/// One file from a room message. An image shows a small copy and opens in the picture viewer (full
/// size in a sheet where there's none); any other file opens in a sheet to share or save once it's read.
private struct RoomFileTile: View {
    let file: RoomFile
    let room: RoomThread

    @Environment(\.openPicture) private var openPicture
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var thumbnail: Image?
    @State private var opened: Opened?
    @State private var problem: String?
    @State private var loading = false

    /// What's open, with its bytes.
    private struct Opened: Identifiable {
        let id = UUID()
        let data: Data
    }

    var body: some View {
        Button(action: open) {
            if file.kind == .image, let thumbnail {
                thumbnail.resizable().scaledToFill()
                    .zoomedFrame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            } else {
                named
            }
        }
        .buttonStyle(.clickable)
        .disabled(!room.opensFiles || loading)
        .tip(room.opensFiles ? "" : String(localized: "This gateway can't send files back"), hint: false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(file.kind == .image ? "Image \(file.name)" : "File \(file.name)"))
        .accessibilityHint(room.opensFiles ? Text("Opens it") : Text(""))
        .task(id: file.id) { await showThumbnail() }
        .sheet(item: $opened) { opened in
            if file.kind == .image {
                MediaViewer(data: opened.data, name: file.name)
            } else {
                RoomFileSheet(name: file.name, size: file.size, data: opened.data)
            }
        }
        .alert(
            "The file didn't open", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(problem ?? "")
        }
    }

    private var named: some View {
        HStack(spacing: 8) {
            if loading {
                ProgressView().controlSize(.small)
            } else {
                Image(systemName: file.kind == .image ? "photo" : FileKind(path: file.name)?.symbol ?? "doc")
                    .scaledFont(size: 15)
                    .foregroundStyle(Theme.secondaryInk)
            }
            VStack(alignment: .leading, spacing: 1) {
                let name = Text(file.name)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1, accessibility: 3)
                    .truncationMode(.middle)
                // At the accessibility sizes it wraps in the width offered, as a chat's does
                // (`AttachmentTile`): there the name's own width ran past an iPhone's edge.
                if dynamicTypeSize.isAccessibilitySize {
                    UpToWidth(maximum: 220) { name }
                } else {
                    name
                        .frame(maxWidth: 220, alignment: .leading)
                        .fixedSize(horizontal: true, vertical: false)
                }
                Text(file.size.formatted(.byteCount(style: .file)))
                    .scaledFont(size: 11)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .padding(.horizontal, 12)
        .zoomedFrame(minHeight: 40)
        .background(Theme.selection, in: RoundedRectangle(cornerRadius: 12))
    }

    /// Images show as pictures once read; a failure leaves the name.
    private func showThumbnail() async {
        guard file.kind == .image, room.opensFiles, thumbnail == nil,
            let data = try? await room.data(of: file)
        else { return }
        thumbnail = await MediaLoading.decodedAway(data, maxPixels: 400)?.image
    }

    private func open() {
        // A picture opens in the picture viewer, among the room's others, which reads it itself.
        if file.kind == .image, let openPicture {
            openPicture(
                PictureRequest(source: .gateway(file.name), name: file.name, profile: nil, roomFileID: file.id))
            return
        }
        loading = true
        Task {
            defer { loading = false }
            do {
                opened = Opened(data: try await room.data(of: file))
            } catch {
                problem = String(
                    localized: "“\(file.name)” couldn't be read from the gateway. \(AppModel.describe(error))")
            }
        }
    }
}

/// A file from a room that isn't a picture: its name and size, to share or save.
private struct RoomFileSheet: View {
    let name: String
    let size: Int
    let data: Data

    @Environment(\.dismiss) private var dismiss
    @State private var file: URL?
    #if os(macOS)
        @State private var saving = false
    #endif

    var body: some View {
        NavigationStack {
            VStack(spacing: 10) {
                Image(systemName: FileKind(path: name)?.symbol ?? "doc")
                    .scaledFont(size: 40)
                    .foregroundStyle(Theme.secondaryInk)
                Text(name)
                    .scaledFont(size: 15, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                Text(size.formatted(.byteCount(style: .file)))
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                if let file {
                    ShareLink(item: file) { Label("Share", systemImage: "square.and.arrow.up") }
                        .buttonStyle(.clickable(.bordered))
                        .padding(.top, 8)
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .navigationTitle(name)
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                }
                #if os(macOS)
                    ToolbarItem(placement: .primaryAction) {
                        Button("Save", systemImage: "square.and.arrow.down") { saving = true }
                    }
                #endif
            }
        }
        .tint(Theme.ink)
        #if os(macOS)
            .frame(minWidth: 360, idealWidth: 420, minHeight: 280)
            .fileExporter(
                isPresented: $saving, item: data,
                contentTypes: [UTType(filenameExtension: (name as NSString).pathExtension) ?? .data],
                defaultFilename: name
            ) { _ in }
        #endif
        .task { file = MediaLoading.temporaryFile(data, name: name) }
    }
}
