import CoreTransferable
import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
    import UIKit
#endif

/// Videos from Photos or the camera being made small enough to send. Each shows in the box at
/// once and joins the attachments when it's ready. They're prepared one at a time, in the order
/// they arrive from Photos, which needn't be the order picked: the encoder does one as fast as
/// several, so the first is ready sooner. The others wait, showing a still.
///
/// Removing one, or the box moving to another conversation or going away, stops it; its work
/// files go with it. A copy still coming from Photos isn't stopped, which could leave it behind
/// unnamed: it's deleted as it lands.
@MainActor @Observable final class PreparingVideos {
    struct Item: Identifiable {
        enum Phase: Hashable {
            /// The original is still coming from Photos.
            case loading
            /// Behind another being prepared.
            case waiting
            case preparing(Double)
        }

        let id = UUID()
        let name: String
        var still: CGImage?
        var seconds: Double?
        var phase = Phase.loading

        var chipState: VideoChip.State {
            switch phase {
            case .loading: .loading
            case .waiting: .waiting
            case .preparing(let progress): .preparing(progress)
            }
        }
    }

    /// What a prepared video's chip shows besides its size.
    struct Ready {
        let still: CGImage?
        let seconds: Double
    }

    /// Where a video goes once it's ready, and how much room it has there.
    struct Destination {
        /// The most it may take, given what's attached when its turn comes: a room's message
        /// holds 25 MB in all.
        let budget: @MainActor () -> Int
        /// The most any one file may take there.
        let fileLimit: Int
        /// Why it can't join what's attached now, if it can't.
        var problem: @MainActor (Attachment) -> String? = { _ in nil }
        let attach: @MainActor (Attachment) -> Void
    }

    typealias Prepare = @Sendable (URL, String, Int, @escaping @Sendable (Double) -> Void) async throws -> Attachment

    private(set) var items: [Item] = []
    private(set) var ready: [Attachment.ID: Ready] = [:]
    /// Why the last video couldn't be added: too long, no room, or the export failed.
    var problem: String?
    @ObservationIgnored private var sources: [Item.ID: URL] = [:]
    @ObservationIgnored private var destinations: [Item.ID: Destination] = [:]
    @ObservationIgnored private var running: (id: Item.ID, task: Task<Void, Never>)?
    @ObservationIgnored private let prepare: Prepare

    /// What an earlier run left, if the app stopped mid-export, goes before anything is prepared.
    private static let swept: Void = VideoPreparing.sweep()

    init(prepare: @escaping Prepare = PreparingVideos.prepare) {
        _ = Self.swept
        self.prepare = prepare
    }

    isolated deinit { cancelAll() }

    var isPreparing: Bool { !items.isEmpty }

    /// Adds one. `load` hands over the original as a file in `VideoPreparing.folder`, which is
    /// deleted once the video is ready or given up on.
    func add(name: String, to destination: Destination, load: @escaping @Sendable () async throws -> URL) {
        problem = nil
        if let full = Self.noRoom(budget: destination.budget()) {
            problem = full
            return
        }
        let item = Item(name: name)
        items.append(item)
        destinations[item.id] = destination
        let id = item.id
        Task { [weak self] in
            let url: URL
            do {
                url = try await load()
            } catch {
                self?.failed(id, VideoPreparing.problem(error))
                return
            }
            let preview = await VideoPreparing.preview(of: url)
            guard let self, self.has(id) else {
                try? FileManager.default.removeItem(at: url)
                return
            }
            sources[id] = url
            update(id) {
                $0.still = preview.still
                $0.seconds = preview.seconds
                $0.phase = .waiting
            }
            startNext()
        }
    }

    /// Stops one and deletes its work files.
    func remove(_ id: Item.ID) {
        drop(id)
        if running?.id == id { running?.task.cancel() }
        turnEnded(id)
    }

    func cancelAll() {
        for id in items.map(\.id) { drop(id) }
        running?.task.cancel()
        running = nil
        problem = nil
    }

    /// Forgets the chips of videos no longer in the box.
    func keep(_ ids: [Attachment.ID]) {
        ready = ready.filter { ids.contains($0.key) }
    }

    /// The one way on after a video's turn, however it ended (ready, refused, failed, removed):
    /// the next waiting one starts.
    private func turnEnded(_ id: Item.ID) {
        if running?.id == id { running = nil }
        startNext()
    }

    /// The first waiting one, once nothing else is being prepared. One with no room left is
    /// refused, and the one after it tried.
    private func startNext() {
        while running == nil, let item = items.first(where: { $0.phase == .waiting }) {
            guard let source = sources[item.id], let destination = destinations[item.id] else {
                drop(item.id)
                continue
            }
            let budget = destination.budget()
            if let full = Self.noRoom(budget: budget) {
                failed(item.id, full)
                continue
            }
            start(item, from: source, budget: budget, to: destination)
        }
    }

    private func start(_ item: Item, from source: URL, budget: Int, to destination: Destination) {
        let id = item.id
        // What's attached took some of the room.
        let shared = budget < destination.fileLimit
        update(id) { $0.phase = .preparing(0) }
        let prepare = prepare
        let task = Task { [weak self] in
            defer { try? FileManager.default.removeItem(at: source) }
            let result: Result<Attachment, any Error>
            do {
                result = .success(
                    try await prepare(source, item.name, budget) { progress in
                        Task { @MainActor in self?.update(id) { $0.phase = .preparing(progress) } }
                    })
            } catch {
                result = .failure(error)
            }
            // Removed meanwhile: `remove` has moved on already.
            guard let self, !Task.isCancelled else { return }
            switch result {
            case .success(let attachment):
                if let problem = destination.problem(attachment) {
                    failed(id, problem)
                } else {
                    ready[attachment.id] = Ready(still: item.still, seconds: item.seconds ?? 0)
                    drop(id)
                    destination.attach(attachment)
                }
            case .failure(let error):
                failed(id, VideoPreparing.problem(error, withOthers: shared))
            }
            turnEnded(id)
        }
        running = (id, task)
    }

    /// Less than a short clip's room is left in the message.
    private static func noRoom(budget: Int) -> String? {
        guard VideoPlan.longestSeconds(budget: budget) < 10 else { return nil }
        return String(localized: "There's no room left in this message for a video. Send what's attached first.")
    }

    private func has(_ id: Item.ID) -> Bool { items.contains { $0.id == id } }

    private func failed(_ id: Item.ID, _ message: String) {
        guard has(id) else { return }
        drop(id)
        problem = message
    }

    private func update(_ id: Item.ID, _ change: (inout Item) -> Void) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        change(&items[index])
    }

    /// Forgets one, deleting its original if it has come: a running export deletes its own.
    private func drop(_ id: Item.ID) {
        items.removeAll { $0.id == id }
        destinations[id] = nil
        if let source = sources.removeValue(forKey: id), running?.id != id {
            try? FileManager.default.removeItem(at: source)
        }
    }

    /// iPhone: the video encoder isn't the app's while it's off the screen, so an export that
    /// stopped there starts again once the app is back, twice at most.
    nonisolated static func prepare(
        _ url: URL, name: String, budget: Int, progress: @escaping @Sendable (Double) -> Void
    ) async throws -> Attachment {
        var tries = 0
        while true {
            do {
                return try await VideoPreparing.prepare(url, name: name, budget: budget, progress: progress)
            } catch {
                guard tries < 2, !(error is CancellationError), !(error is VideoPreparing.TooLong),
                    !VideoPreparing.cantPrepare(error),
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

/// A video in the message box: a still from it and, in the sent video card's pill, its length.
/// Until it's ready the still is dimmed: waiting says so in the pill, and while it's prepared a
/// ring above the pill says how far along it is. A ready tile is the bright one.
struct VideoChip: View {
    enum State: Equatable {
        /// Still coming from Photos: no still or length yet.
        case loading
        case waiting
        case preparing(Double)
        case ready(bytes: Int)
    }

    let name: String
    let still: CGImage?
    let seconds: Double?
    let state: State

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// The pill's height with its 4 pt inset: the ring is centred in what's left above it.
    private static let pillSpace: CGFloat = 24

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 12).fill(Theme.selection)
            if let still {
                Image(decorative: still, scale: 1).resizable().scaledToFill()
            }
            if !isReady { Color.black.opacity(0.45) }
        }
        .zoomedFrame(width: 104, height: 64)
        // After the frame: a still filling the tile is wider than it, and these go by the tile.
        .overlay {
            VStack(spacing: 0) {
                switch state {
                case .loading: ring(nil)
                case .preparing(let progress): ring(progress)
                case .waiting, .ready: Color.clear
                }
                Color.clear.zoomedFrame(height: Self.pillSpace)
            }
        }
        .overlay(alignment: .bottomLeading) { pill }
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
    }

    private var isReady: Bool {
        if case .ready = state { return true }
        return false
    }

    /// 3 pt white over a 3 pt track at 45 % white, 28 pt across. Before there's progress, a part
    /// of the ring turns, or stands still with Reduce Motion.
    private func ring(_ progress: Double?) -> some View {
        ZStack {
            Circle().stroke(.white.opacity(0.45), lineWidth: 3)
            if let progress {
                Circle().trim(from: 0, to: max(0.02, progress))
                    .stroke(.white, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(reduceMotion ? nil : .linear(duration: 0.2), value: progress)
            } else if reduceMotion {
                arc
            } else {
                TimelineView(.animation) { context in
                    let turn = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)
                    arc.rotationEffect(.degrees(turn * 360))
                }
            }
        }
        .zoomedFrame(width: 28, height: 28)
        .frame(maxHeight: .infinity)
    }

    private var arc: some View {
        Circle().trim(from: 0, to: 0.25)
            .stroke(.white, style: StrokeStyle(lineWidth: 3, lineCap: .round))
            .rotationEffect(.degrees(-90))
    }

    /// The sent video card's pill, 4 pt in from the corner: the length, the same on every tile,
    /// or "Waiting". The size is for VoiceOver.
    @ViewBuilder private var pill: some View {
        if let words = pillWords {
            Text(words)
                .monospacedDigit()
                .lineLimit(1)
                .zoomedFont(size: 11.5, weight: .semibold)
                .foregroundStyle(.white)
                .padding(.horizontal, 7)
                .padding(.vertical, 3)
                .background(.black.opacity(0.6), in: Capsule())
                .zoomedFrame(maxWidth: 96, alignment: .leading)
                .padding(4)
        }
    }

    private var pillWords: String? {
        switch state {
        case .loading: nil
        case .waiting: String(localized: "Waiting")
        case .preparing, .ready: seconds.map(PlayableText.time)
        }
    }

    /// "Video 1, 1 minute 30 seconds, preparing, 40 percent": the name once, then its length
    /// and where it is.
    private var spoken: String {
        let length = seconds.map(PlayableText.spokenTime)
        let status: [String] =
            switch state {
            case .loading: [String(localized: "loading")]
            case .waiting: [String(localized: "waiting")]
            case .preparing(let progress):
                [String(localized: "preparing"), String(localized: "\(Int(progress * 100)) percent")]
            case .ready(let bytes): [bytes.formatted(.byteCount(style: .file))]
            }
        return ([name, length].compactMap(\.self) + status).joined(separator: ", ")
    }
}
