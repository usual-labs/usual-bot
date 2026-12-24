import AVFoundation
import CoreGraphics
import Foundation
import Synchronization

/// Makes a picked or recorded video small enough to send (`VideoStep`). The original is read as a
/// file, never whole into memory; only the finished `.mp4`, within the upload limit, becomes the
/// attachment's data, and its file is deleted at once.
///
/// The export writes no metadata, so the video's location and the date it was taken stay on the
/// phone. Work files live in `folder`, which `sweep()` empties at launch in case the app died
/// mid-export.
public enum VideoPreparing {
    /// Where originals copied from Photos or the camera, and exports under way, are kept.
    public static var folder: URL {
        FileManager.default.temporaryDirectory.appending(path: "Preparing videos", directoryHint: .isDirectory)
    }

    /// A new file in `folder` for a video being prepared.
    public static func newFile(extension ext: String, in folder: URL = folder) -> URL {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appending(path: UUID().uuidString).appendingPathExtension(ext.isEmpty ? "mov" : ext)
    }

    /// Deletes what an earlier run left; call before any video is prepared.
    public static func sweep() {
        try? FileManager.default.removeItem(at: folder)
    }

    /// `AVError.operationInterrupted`, which the Mac's SDK doesn't name: the app left the screen.
    static let interrupted = -11847

    public struct TooLong: LocalizedError, Equatable {
        public let budget: Int
        public var errorDescription: String? { VideoPlan.tooLong(budget: budget) }
    }

    /// A still from the start of the video and its length, for the box to show while it's prepared.
    public static func preview(of url: URL, maxPixels: Int = 300) async -> (still: CGImage?, seconds: Double) {
        let asset = AVURLAsset(url: url)
        let seconds = (try? await asset.load(.duration)).map(CMTimeGetSeconds) ?? 0
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: maxPixels, height: maxPixels)
        let still = try? await generator.image(at: .zero).image
        return (still, seconds.isFinite ? seconds : 0)
    }

    /// The video at `source` as an `.mp4` attachment named `name` that fits in `budget` bytes.
    /// Throws `TooLong` when no step makes it small enough. `progress` gets 0–1 as it goes; a
    /// cancelled task stops the export and leaves no file behind.
    public static func prepare(
        _ source: URL, name: String, budget: Int, in folder: URL = folder,
        progress: @escaping @Sendable (Double) -> Void = { _ in }
    ) async throws -> Attachment {
        let asset = AVURLAsset(url: source)
        let seconds = CMTimeGetSeconds(try await VideoExport.unpreparable { try await asset.load(.duration) })
        var step = VideoPlan.step(seconds: seconds, budget: budget)
        while let current = step {
            // A folder of its own: the writer's moving the index to the front leaves a work file
            // beside the output (`….mp4.sb-…`), which can outlive `finishWriting`.
            let work = folder.appending(path: UUID().uuidString, directoryHint: .isDirectory)
            try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: work) }
            let output = work.appending(path: "video.mp4")
            try await VideoExport(asset: asset, output: output, step: current, progress: progress).run()
            let size = (try? output.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? .max
            if size <= budget {
                let data = try Data(contentsOf: output)
                return Attachment(name: (name as NSString).deletingPathExtension + ".mp4", data: data)
            }
            // The encoder went over its rate: one smaller step, if there is one.
            step = VideoPlan.step(seconds: seconds, budget: budget, after: current)
        }
        throw TooLong(budget: budget)
    }

    /// Why a video couldn't be prepared, in the box's words; `withOthers` when what's attached
    /// already took some of the message's room.
    public static func problem(_ error: any Error, withOthers: Bool = false) -> String {
        if let tooLong = error as? TooLong { return VideoPlan.tooLong(budget: tooLong.budget, withOthers: withOthers) }
        if error is VideoExport.Unpreparable {
            return String(localized: "That video can't be sent. Usual Bot can't convert it.")
        }
        let error = error as NSError
        if error.domain == AVFoundationErrorDomain, error.code == interrupted {
            return String(localized: "The video stopped preparing while Usual Bot was in the background. Add it again.")
        }
        return String(localized: "Couldn't prepare the video. Try adding it again.")
    }

    /// Whether the clip itself can't be prepared, so trying again won't help.
    public static func cantPrepare(_ error: any Error) -> Bool { error is VideoExport.Unpreparable }

    /// Whether `error` came from the app leaving the screen mid-export, or an export that stopped
    /// getting anywhere, so trying again can work.
    public static func wasInterrupted(_ error: any Error) -> Bool {
        if error is VideoExport.Stopped { return true }
        let error = error as NSError
        return error.domain == AVFoundationErrorDomain
            && error.code == interrupted
    }
}

/// One export: reads the video's frames and sound, and writes them again at `step`, as SDR
/// Rec. 709 at no more than 30 frames a second.
///
/// Every way it ends (the last sample, a failed append, a failed reader, a cancel) finishes each
/// track exactly once (`finishAll`), so the export always returns: a track left unfinished would
/// keep `run` waiting for ever.
///
/// That mustn't rest on AVFoundation calling back: a writer that fails, or stops asking for
/// samples, while no track is being fed calls nothing. So a check runs every second (`check`): a
/// writer or reader that stopped ends the export, and so does 30 s of running time with no
/// sample appended while every unfinished input is ready for more. Waiting because an input
/// isn't ready is back-pressure, not a stall. Running time is the sum of the gaps between
/// checks, each counted as two seconds at most, so time the app spent suspended can't end it.
/// A real encoder failure is tried once more; a cancel, a stall and leaving the screen are not.
final class VideoExport: @unchecked Sendable {
    /// An append the writer refused without saying why.
    struct Failed: Error {}
    /// The writer stopped, or nothing went in for `stallLimit`: worth another try.
    struct Stopped: Error {}
    /// The clip itself can't be read or converted: another try won't help.
    struct Unpreparable: Error {
        var underlying: (any Error)?
    }

    /// What a test stands in: the writer's append, how an input asks for samples, and the clock.
    struct Hooks: Sendable {
        var append: @Sendable (AVAssetWriterInput, CMSampleBuffer) -> Bool = { $0.append($1) }
        var schedule: @Sendable (AVAssetWriterInput, DispatchQueue, @escaping @Sendable () -> Void) -> Void = {
            $0.requestMediaDataWhenReady(on: $1, using: $2)
        }
        /// Seconds, only ever compared.
        var clock: @Sendable () -> Double = { ProcessInfo.processInfo.systemUptime }
        /// Whether `check` runs by itself every second; a test calls `checkNow` instead.
        var ticks = true
    }

    static let stallLimit = 30.0
    static let tick = 1.0

    // Set up before `run`, then touched only on `queue`.
    let asset: AVURLAsset
    let output: URL
    let step: VideoStep
    let progress: @Sendable (Double) -> Void
    let hooks: Hooks
    private let queue = DispatchQueue(label: "dev.usual.video-export")
    private var reader: AVAssetReader?
    private var writer: AVAssetWriter?
    /// Each track's reader and writer, picture first.
    private var tracks: [(source: AVAssetReaderOutput, input: AVAssetWriterInput)] = []
    private var finished: [Bool] = []
    private let group = DispatchGroup()
    private var failure: (any Error)?
    private var lastReported = -1
    private var timer: (any DispatchSourceTimer)?
    private var appended = 0
    private var appendedAtCheck = 0
    private var lastCheck = 0.0
    /// Running time since a sample last went in.
    private var idle = 0.0
    /// When the next frame is due, so a faster clip comes out at 30 frames a second.
    private var nextFrame = -Double.infinity
    /// Set the moment the task is cancelled, from any thread; the export stops at the next sample.
    private let stopped = Mutex(false)

    static let framesPerSecond = 30.0

    init(
        asset: AVURLAsset, output: URL, step: VideoStep, progress: @escaping @Sendable (Double) -> Void,
        hooks: Hooks = Hooks()
    ) {
        self.asset = asset
        self.output = output
        self.step = step
        self.progress = progress
        self.hooks = hooks
    }

    /// Stereo, which the reader mixes any other layout down to.
    private static var stereo: Data {
        var layout = AudioChannelLayout()
        layout.mChannelLayoutTag = kAudioChannelLayoutTag_Stereo
        return Data(bytes: &layout, count: MemoryLayout<AudioChannelLayout>.size)
    }

    /// SDR HD colour. On the reader's output it makes AVFoundation convert a tagged source, an
    /// HDR one (HLG, PQ, BT.2020) included, to it; on the writer's it tags the file so players
    /// don't guess.
    private static let rec709: [String: String] = [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
    ]

    func run() async throws {
        do {
            try await exportOnce()
        } catch {
            guard Self.shouldRetry(error), !Task.isCancelled else { throw error }
            try? FileManager.default.removeItem(at: output)
            reset()
            try await exportOnce()
        }
        try Task.checkCancellation()
    }

    /// A real encoder failure is worth one more try; a cancel, stall, unread clip or leaving
    /// the screen is not.
    private static func shouldRetry(_ error: any Error) -> Bool {
        if error is CancellationError || error is Stopped || error is Unpreparable { return false }
        return !VideoPreparing.wasInterrupted(error)
    }

    private func reset() {
        timer?.cancel()
        timer = nil
        reader = nil
        writer = nil
        tracks = []
        finished = []
        failure = nil
        lastReported = -1
        appended = 0
        appendedAtCheck = 0
        lastCheck = 0
        idle = 0
        nextFrame = -Double.infinity
    }

    private func exportOnce() async throws {
        let (video, audio, natural, transform, sourceRate, duration) = try await Self.unpreparable {
            guard let video = try await asset.loadTracks(withMediaType: .video).first else {
                throw CocoaError(.fileReadCorruptFile)
            }
            let audio = try await asset.loadTracks(withMediaType: .audio).first
            let (natural, transform, sourceRate) = try await video.load(
                .naturalSize, .preferredTransform, .estimatedDataRate)
            let duration = CMTimeGetSeconds(try await asset.load(.duration))
            return (video, audio, natural, transform, sourceRate, duration)
        }
        let frame = step.frameSize(for: natural)

        let reader = try await Self.unpreparable { try AVAssetReader(asset: asset) }
        let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true
        // A source already below the step's rate isn't made larger.
        let rate = sourceRate > 0 ? min(step.videoBitsPerSecond, Int(sourceRate)) : step.videoBitsPerSecond

        let frames = AVAssetReaderTrackOutput(
            track: video,
            outputSettings: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                AVVideoColorPropertiesKey: Self.rec709,
            ])
        frames.alwaysCopiesSampleData = false
        // A source the reader can't give as 709 8-bit frames.
        guard reader.canAdd(frames) else { throw Unpreparable() }
        reader.add(frames)
        let picture = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264,
                AVVideoWidthKey: Int(frame.width), AVVideoHeightKey: Int(frame.height),
                AVVideoScalingModeKey: AVVideoScalingModeResizeAspectFill,
                AVVideoColorPropertiesKey: Self.rec709,
                AVVideoCompressionPropertiesKey: [
                    AVVideoAverageBitRateKey: rate,
                    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                    AVVideoMaxKeyFrameIntervalDurationKey: 2,
                    AVVideoExpectedSourceFrameRateKey: Self.framesPerSecond,
                ],
            ])
        picture.transform = transform
        picture.expectsMediaDataInRealTime = false
        writer.add(picture)
        var pairs: [(source: AVAssetReaderOutput, input: AVAssetWriterInput)] = [(frames, picture)]

        if let audio {
            let samples = AVAssetReaderTrackOutput(
                track: audio,
                outputSettings: [
                    AVFormatIDKey: kAudioFormatLinearPCM, AVNumberOfChannelsKey: 2, AVSampleRateKey: 44_100,
                    AVChannelLayoutKey: Self.stereo,
                ])
            samples.alwaysCopiesSampleData = false
            guard reader.canAdd(samples) else { throw Unpreparable() }
            reader.add(samples)
            let sound = AVAssetWriterInput(
                mediaType: .audio,
                outputSettings: [
                    AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 2, AVSampleRateKey: 44_100,
                    AVChannelLayoutKey: Self.stereo, AVEncoderBitRateKey: step.audioBitsPerSecond,
                ])
            sound.expectsMediaDataInRealTime = false
            writer.add(sound)
            pairs.append((samples, sound))
        }

        self.reader = reader
        self.writer = writer
        tracks = pairs
        finished = pairs.map { _ in false }
        guard reader.startReading() else { throw Unpreparable(underlying: reader.error) }
        guard writer.startWriting() else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
        writer.startSession(atSourceTime: .zero)
        for _ in tracks { group.enter() }

        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
                queue.async { [self] in
                    // Cancelled before it began: nothing is asked of the writer.
                    if stopped.withLock({ $0 }) {
                        finishAll()
                    } else {
                        for index in tracks.indices {
                            hooks.schedule(tracks[index].input, queue) { [self] in
                                pump(index, duration: duration)
                            }
                        }
                        startChecks()
                    }
                    group.notify(queue: queue) { [self] in end(done) }
                }
            }
        } onCancel: {
            stopped.withLock { $0 = true }
            // An input that isn't asking for more would never see `stopped`.
            queue.async { [self] in
                self.reader?.cancelReading()
                finishAll()
            }
        }
    }

    /// Once every track has finished: the file, or why there isn't one. On `queue`.
    /// `finishWriting` traps unless the writer is still writing.
    private func end(_ done: CheckedContinuation<Void, any Error>) {
        timer?.cancel()
        timer = nil
        guard let reader, let writer else { return }
        if let error = problem(reader, writer) {
            if writer.status == .writing { writer.cancelWriting() }
            done.resume(throwing: error)
            return
        }
        guard writer.status == .writing else {
            done.resume(throwing: writer.status == .cancelled ? Stopped() : (writer.error ?? Failed()))
            return
        }
        writer.finishWriting { [self] in
            if self.writer?.status == .completed {
                done.resume()
            } else {
                done.resume(throwing: self.writer?.error ?? Failed())
            }
        }
    }

    /// Why the export made no file, if it didn't: a cancel first, then what failed.
    private func problem(_ reader: AVAssetReader, _ writer: AVAssetWriter) -> (any Error)? {
        if stopped.withLock({ $0 }) { return CancellationError() }
        if let failure { return failure }
        if reader.status == .failed { return Self.readerProblem(reader.error) }
        if writer.status == .failed { return writer.error ?? Failed() }
        if writer.status == .cancelled { return Stopped() }
        if reader.status == .cancelled { return Failed() }
        return nil
    }

    /// Moves samples from one track's reader to its writer while the writer takes them. On `queue`.
    private func pump(_ index: Int, duration: Double) {
        guard let reader, !finished[index] else { return }
        let (source, input) = tracks[index]
        while input.isReadyForMoreMediaData {
            // `.completed` isn't an end for a track that hasn't had its last sample: it gets nil
            // next, and ends alone.
            guard !stopped.withLock({ $0 }), reader.status == .reading || reader.status == .completed else {
                return finishAll()
            }
            guard let buffer = source.copyNextSampleBuffer() else {
                // A reader that failed ends the other track too. One track at its end leaves the
                // reader `.reading` until the other is done too, so only this one ends.
                return reader.status == .failed || reader.status == .cancelled ? finishAll() : finish(index)
            }
            if index == 0 {
                let time = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(buffer))
                report(time, of: duration)
                guard keepsFrame(at: time) else { continue }
            }
            if !hooks.append(input, buffer) {
                failure = writer?.error ?? Failed()
                reader.cancelReading()
                return finishAll()
            }
            appended += 1
        }
    }

    private func startChecks() {
        lastCheck = hooks.clock()
        guard hooks.ticks else { return }
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + Self.tick, repeating: Self.tick)
        timer.setEventHandler { [weak self] in self?.check() }
        timer.resume()
        self.timer = timer
    }

    /// Ends the export if the writer or reader stopped, or nothing has gone in for `stallLimit`
    /// of running time. On `queue`.
    private func check() {
        guard let reader, let writer, finished.contains(false), !stopped.withLock({ $0 }) else { return }
        if writer.status != .writing || reader.status == .failed || reader.status == .cancelled {
            failure =
                failure ?? (reader.status == .failed ? Self.readerProblem(reader.error) : writer.error ?? Stopped())
            reader.cancelReading()
            return finishAll()
        }
        let now = hooks.clock()
        // An input that isn't ready will ask again when it is: that wait is not a stall.
        if tracks.indices.contains(where: { !finished[$0] && !tracks[$0].input.isReadyForMoreMediaData }) {
            lastCheck = now
            idle = 0
            return
        }
        // A longer gap is the app suspended, with nothing running: it counts as one late check.
        idle += min(max(0, now - lastCheck), 2 * Self.tick)
        lastCheck = now
        if appended != appendedAtCheck {
            appendedAtCheck = appended
            idle = 0
        }
        guard idle >= Self.stallLimit else { return }
        failure = Stopped()
        reader.cancelReading()
        finishAll()
    }

    /// Runs `check` now, for a test with `ticks` off.
    func checkNow() async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            queue.async { [self] in
                check()
                done.resume()
            }
        }
    }

    /// Running time since a sample last went in, for a test.
    var idleForTesting: Double { queue.sync { idle } }

    /// The writer, for a test to stop.
    var writerForTesting: AVAssetWriter? { queue.sync { writer } }

    /// A clip the reader can't decode is the clip's fault; anything else may pass another time.
    private static func readerProblem(_ error: (any Error)?) -> any Error {
        let codes: Set<AVError.Code> = [
            .decodeFailed, .invalidSourceMedia, .fileFormatNotRecognized, .fileFailedToParse, .decoderNotFound,
            .failedToParse,
        ]
        if let error = error as? AVError, codes.contains(error.code) { return Unpreparable(underlying: error) }
        return error ?? Failed()
    }

    /// Reading the clip before the export: a failure there is the clip's.
    static func unpreparable<T>(_ work: () async throws -> T) async throws -> T {
        do {
            return try await work()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw Unpreparable(underlying: error)
        }
    }

    /// Whether the frame at `time` is due, at 30 a second; a frame within a tenth of a frame of
    /// its slot counts, so a 60 fps clip keeps every other frame evenly.
    private func keepsFrame(at time: Double) -> Bool {
        let interval = 1 / Self.framesPerSecond
        guard time + interval / 10 >= nextFrame else { return false }
        nextFrame += interval
        // The first frame, or one after a gap: the slots start again from it.
        if nextFrame <= time { nextFrame = time + interval }
        return true
    }

    /// Ends one track that came to its end, so the writer stops waiting for its samples.
    private func finish(_ index: Int) {
        guard !finished[index] else { return }
        finished[index] = true
        if writer?.status == .writing { tracks[index].input.markAsFinished() }
        group.leave()
    }

    /// Ends every track that hasn't ended, each exactly once, when the export won't make a file:
    /// they aren't marked finished, which would have the writer go on writing one that `end`
    /// cancels. On `queue`.
    private func finishAll() {
        for index in tracks.indices where !finished[index] {
            finished[index] = true
            group.leave()
        }
    }

    /// Progress by whole percent, so the box isn't redrawn for every frame.
    private func report(_ seconds: Double, of duration: Double) {
        guard duration > 0 else { return }
        let percent = min(100, max(0, Int(seconds / duration * 100)))
        guard percent != lastReported else { return }
        lastReported = percent
        progress(Double(percent) / 100)
    }
}
