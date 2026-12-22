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
        let seconds = CMTimeGetSeconds(try await asset.load(.duration))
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
        let error = error as NSError
        if error.domain == AVFoundationErrorDomain, error.code == interrupted {
            return String(localized: "The video stopped preparing while Usual Bot was in the background. Add it again.")
        }
        return String(localized: "Couldn't prepare the video. Try adding it again.")
    }

    /// Whether `error` came from the app leaving the screen mid-export, so trying again once it's
    /// back can work.
    public static func wasInterrupted(_ error: any Error) -> Bool {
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
final class VideoExport: @unchecked Sendable {
    /// An append the writer refused without saying why.
    struct Failed: Error {}

    // Set up before `run`, then touched only on `queue`.
    let asset: AVURLAsset
    let output: URL
    let step: VideoStep
    let progress: @Sendable (Double) -> Void
    /// The writer's append; tests stand in a failing one.
    let append: @Sendable (AVAssetWriterInput, CMSampleBuffer) -> Bool
    private let queue = DispatchQueue(label: "dev.usual.video-export")
    private var reader: AVAssetReader?
    private var writer: AVAssetWriter?
    /// Each track's reader and writer, picture first.
    private var tracks: [(source: AVAssetReaderOutput, input: AVAssetWriterInput)] = []
    private var finished: [Bool] = []
    private let group = DispatchGroup()
    private var failure: (any Error)?
    private var lastReported = -1
    /// When the next frame is due, so a faster clip comes out at 30 frames a second.
    private var nextFrame = -Double.infinity
    /// Set the moment the task is cancelled, from any thread; the export stops at the next sample.
    private let stopped = Mutex(false)

    static let framesPerSecond = 30.0

    init(
        asset: AVURLAsset, output: URL, step: VideoStep, progress: @escaping @Sendable (Double) -> Void,
        append: @escaping @Sendable (AVAssetWriterInput, CMSampleBuffer) -> Bool = { $0.append($1) }
    ) {
        self.asset = asset
        self.output = output
        self.step = step
        self.progress = progress
        self.append = append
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
        guard let video = try await asset.loadTracks(withMediaType: .video).first else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let audio = try await asset.loadTracks(withMediaType: .audio).first
        let (natural, transform, sourceRate) = try await video.load(
            .naturalSize, .preferredTransform, .estimatedDataRate)
        let duration = CMTimeGetSeconds(try await asset.load(.duration))
        let frame = step.frameSize(for: natural)

        let reader = try AVAssetReader(asset: asset)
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
        guard reader.startReading() else { throw reader.error ?? CocoaError(.fileReadUnknown) }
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
                            tracks[index].input.requestMediaDataWhenReady(on: queue) { [self] in
                                pump(index, duration: duration)
                            }
                        }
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
        try Task.checkCancellation()
    }

    /// Once every track has finished: the file, or why there isn't one. On `queue`.
    private func end(_ done: CheckedContinuation<Void, any Error>) {
        guard let reader, let writer else { return }
        if let error = problem(reader, writer) {
            if writer.status == .writing { writer.cancelWriting() }
            done.resume(throwing: error)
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
        if reader.status == .failed { return reader.error ?? Failed() }
        if writer.status == .failed { return writer.error ?? Failed() }
        if reader.status == .cancelled { return Failed() }
        return nil
    }

    /// Moves samples from one track's reader to its writer while the writer takes them. On `queue`.
    private func pump(_ index: Int, duration: Double) {
        guard let reader, !finished[index] else { return }
        let (source, input) = tracks[index]
        while input.isReadyForMoreMediaData {
            guard !stopped.withLock({ $0 }), reader.status == .reading else { return finishAll() }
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
            if !append(input, buffer) {
                failure = writer?.error ?? Failed()
                reader.cancelReading()
                return finishAll()
            }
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
