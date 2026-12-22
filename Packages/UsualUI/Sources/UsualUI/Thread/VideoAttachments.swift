import CoreTransferable
import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
    import UIKit
#endif

/// Videos from Photos or the camera being made small enough to send (`VideoPreparing`). Each
/// shows in the box at once and joins the attachments when it's ready. Removing it, or the box
/// moving to another conversation or going away, stops it; its work files go with it.
@MainActor @Observable final class PreparingVideos {
    struct Item: Identifiable {
        let id = UUID()
        let name: String
        var still: CGImage?
        var seconds: Double?
        /// `nil` while the original is still coming from Photos.
        var progress: Double?
    }

    /// What a prepared video's chip shows besides its size.
    struct Ready {
        let still: CGImage?
        let seconds: Double
    }

    private(set) var items: [Item] = []
    private(set) var ready: [Attachment.ID: Ready] = [:]
    /// Why the last video couldn't be added: too long, or the export failed.
    var problem: String?
    @ObservationIgnored private var tasks: [Item.ID: Task<Void, Never>] = [:]

    /// What an earlier run left, if the app stopped mid-export, goes before anything is prepared.
    private static let swept: Void = VideoPreparing.sweep()

    init() { _ = Self.swept }

    isolated deinit { cancelAll() }

    var isPreparing: Bool { !items.isEmpty }

    /// Starts preparing one. `load` hands over the original as a file in `VideoPreparing.folder`,
    /// which is deleted once the video is ready or given up on.
    func add(
        name: String, budget: Int, load: @escaping @Sendable () async throws -> URL,
        attach: @escaping ([Attachment]) -> Void
    ) {
        problem = nil
        let item = Item(name: name)
        items.append(item)
        let id = item.id
        tasks[id] = Task { [weak self] in
            var source: URL?
            defer { if let source { try? FileManager.default.removeItem(at: source) } }
            do {
                let url = try await load()
                source = url
                try Task.checkCancellation()
                let preview = await VideoPreparing.preview(of: url)
                self?.update(id) {
                    $0.still = preview.still
                    $0.seconds = preview.seconds
                    $0.progress = 0
                }
                let attachment = try await Self.prepare(url, name: name, budget: budget) { progress in
                    Task { @MainActor in self?.update(id) { $0.progress = progress } }
                }
                guard let self, !Task.isCancelled else { return }
                ready[attachment.id] = Ready(still: preview.still, seconds: preview.seconds)
                finish(id)
                attach([attachment])
            } catch {
                guard let self, !Task.isCancelled, !(error is CancellationError) else { return }
                finish(id)
                problem = VideoPreparing.problem(error)
            }
        }
    }

    /// Stops one and deletes its work files.
    func remove(_ id: Item.ID) {
        tasks[id]?.cancel()
        finish(id)
    }

    func cancelAll() {
        for task in tasks.values { task.cancel() }
        tasks = [:]
        items = []
        problem = nil
    }

    /// Forgets the chips of videos no longer in the box.
    func keep(_ ids: [Attachment.ID]) {
        ready = ready.filter { ids.contains($0.key) }
    }

    private func update(_ id: Item.ID, _ change: (inout Item) -> Void) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        change(&items[index])
    }

    private func finish(_ id: Item.ID) {
        tasks[id] = nil
        items.removeAll { $0.id == id }
    }

    /// iPhone: the video encoder isn't the app's while it's off the screen, so an export that
    /// stopped there starts again once the app is back, twice at most.
    private nonisolated static func prepare(
        _ url: URL, name: String, budget: Int, progress: @escaping @Sendable (Double) -> Void
    ) async throws -> Attachment {
        var tries = 0
        while true {
            do {
                return try await VideoPreparing.prepare(url, name: name, budget: budget, progress: progress)
            } catch {
                guard tries < 2, !(error is CancellationError), !(error is VideoPreparing.TooLong),
                    await waitedForTheScreen(after: error)
                else { throw error }
                tries += 1
            }
        }
    }

    /// Whether the export failed because the app left the screen, after waiting for it to be back.
    private static func waitedForTheScreen(after error: any Error) async -> Bool {
        #if os(iOS)
            let away = UIApplication.shared.applicationState != .active
            guard away || VideoPreparing.wasInterrupted(error) else { return false }
            if away {
                for await _ in NotificationCenter.default.notifications(
                    named: UIApplication.didBecomeActiveNotification)
                {
                    break
                }
            }
            return !Task.isCancelled
        #else
            return false
        #endif
    }
}

/// A video from the Photos picker, copied as a file into `VideoPreparing.folder`: the picker's
/// own copy is deleted once this returns, and the original never comes into memory whole.
struct PickedMovie: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { received in
            let copy = VideoPreparing.newFile(extension: received.file.pathExtension)
            try FileManager.default.copyItem(at: received.file, to: copy)
            return PickedMovie(url: copy)
        }
    }
}

/// A video in the message box: a still from it, its length and, once it's ready, its size; while
/// it's being prepared, how far along it is.
struct VideoChip: View {
    let name: String
    let still: CGImage?
    let seconds: Double?
    /// Set while it's being prepared; `nil` progress until the export starts.
    var preparing: Bool = false
    var progress: Double?
    var bytes: Int?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 12).fill(Theme.selection)
            if let still {
                Image(decorative: still, scale: 1).resizable().scaledToFill()
            }
            if preparing {
                Color.black.opacity(0.35)
                ring
            }
        }
        .overlay(alignment: .bottom) { caption }
        .zoomedFrame(width: 104, height: 64)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
    }

    @ViewBuilder private var ring: some View {
        if let progress {
            ZStack {
                Circle().stroke(.white.opacity(0.35), lineWidth: 3)
                Circle().trim(from: 0, to: max(0.02, progress)).stroke(
                    .white, style: StrokeStyle(lineWidth: 3, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .animation(.linear(duration: 0.2), value: progress)
            }
            .zoomedFrame(width: 22, height: 22)
        } else {
            ProgressView().controlSize(.small).tint(.white)
        }
    }

    private var caption: some View {
        HStack(spacing: 3) {
            Image(systemName: "video.fill")
            Text(shown)
                .lineLimit(1)
                .monospacedDigit()
        }
        .scaledFont(size: 10, weight: .semibold)
        .foregroundStyle(.white)
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        // The still may be light or dark: the words get their own shade.
        .background(LinearGradient(colors: [.clear, .black.opacity(0.6)], startPoint: .top, endPoint: .bottom))
    }

    private var shown: String {
        let time = seconds.map(PlayableText.time) ?? ""
        guard let bytes else { return time }
        return time + " · " + bytes.formatted(.byteCount(style: .file))
    }

    private var spoken: String {
        let length = seconds.map(PlayableText.spokenTime)
        if preparing {
            let percent = progress.map { String(localized: "\(Int($0 * 100)) percent") }
            return [String(localized: "Video \(name), preparing"), percent].compactMap(\.self).joined(separator: ", ")
        }
        let size = bytes.map { $0.formatted(.byteCount(style: .file)) }
        return ([String(localized: "Video \(name)"), length, size].compactMap(\.self)).joined(separator: ", ")
    }
}
