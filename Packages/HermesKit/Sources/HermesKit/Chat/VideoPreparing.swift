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
            let output = newFile(extension: "mp4", in: folder)
            defer { try? FileManager.default.removeItem(at: output) }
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

    /// Why a video couldn't be prepared, in the box's words.
    public static func problem(_ error: any Error) -> String {
        if let tooLong = error as? TooLong { return VideoPlan.tooLong(budget: tooLong.budget) }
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

/// One export: reads the video's frames and sound, and writes them again at `step`.
private final class VideoExport: @unchecked Sendable {
    // Set up before `run`, then touched only on `queue`.
    let asset: AVURLAsset
    let output: URL
    let step: VideoStep
    let progress: @Sendable (Double) -> Void
    private let queue = DispatchQueue(label: "dev.usual.video-export")
    private var reader: AVAssetReader?
    private var writer: AVAssetWriter?
    /// Each track's reader and writer, picture first.
    private var tracks: [(source: AVAssetReaderOutput, input: AVAssetWriterInput)] = []
    private var finished: [Bool] = []
    private var lastReported = -1
    /// Set the moment the task is cancelled, from any thread; the export stops at the next sample.
    private let stopped = Mutex(false)

    init(asset: AVURLAsset, output: URL, step: VideoStep, progress: @escaping @Sendable (Double) -> Void) {
        self.asset = asset
        self.output = output
        self.step = step
        self.progress = progress
    }

    /// Stereo, which the reader mixes any other layout down to.
    private static var stereo: Data {
        var layout = AudioChannelLayout()
        layout.mChannelLayoutTag = kAudioChannelLayoutTag_Stereo
        return Data(bytes: &layout, count: MemoryLayout<AudioChannelLayout>.size)
    }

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
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
            ])
        frames.alwaysCopiesSampleData = false
        reader.add(frames)
        let picture = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264,
                AVVideoWidthKey: Int(frame.width), AVVideoHeightKey: Int(frame.height),
                AVVideoScalingModeKey: AVVideoScalingModeResizeAspectFill,
                AVVideoCompressionPropertiesKey: [
                    AVVideoAverageBitRateKey: rate,
                    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                    AVVideoMaxKeyFrameIntervalDurationKey: 2,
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

        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
                let group = DispatchGroup()
                for index in tracks.indices {
                    group.enter()
                    tracks[index].input.requestMediaDataWhenReady(on: queue) { [self] in
                        pump(index, duration: duration, group: group)
                    }
                }
                group.notify(queue: queue) { [self] in
                    guard let reader = self.reader, let writer = self.writer else { return }
                    let cancelled = stopped.withLock { $0 }
                    if cancelled || reader.status == .cancelled || writer.status == .failed || reader.status == .failed
                    {
                        let error =
                            cancelled ? CancellationError() : writer.error ?? reader.error ?? CancellationError()
                        writer.cancelWriting()
                        done.resume(throwing: error)
                        return
                    }
                    writer.finishWriting { [self] in
                        if self.writer?.status == .completed {
                            done.resume()
                        } else {
                            done.resume(throwing: self.writer?.error ?? CocoaError(.fileWriteUnknown))
                        }
                    }
                }
            }
        } onCancel: {
            stopped.withLock { $0 = true }
            queue.async { [self] in self.reader?.cancelReading() }
        }
        try Task.checkCancellation()
    }

    /// Moves samples from one track's reader to its writer while the writer takes them. On `queue`.
    private func pump(_ index: Int, duration: Double, group: DispatchGroup) {
        guard let reader, !finished[index] else { return }
        let (source, input) = tracks[index]
        while input.isReadyForMoreMediaData {
            guard !stopped.withLock({ $0 }), reader.status == .reading, let buffer = source.copyNextSampleBuffer()
            else {
                finished[index] = true
                input.markAsFinished()
                group.leave()
                return
            }
            if index == 0 { report(CMSampleBufferGetPresentationTimeStamp(buffer), of: duration) }
            // The writer failed: the reader stops, so the other track ends too.
            if !input.append(buffer) { reader.cancelReading() }
        }
    }

    /// Progress by whole percent, so the box isn't redrawn for every frame.
    private func report(_ time: CMTime, of duration: Double) {
        guard duration > 0 else { return }
        let percent = min(100, max(0, Int(CMTimeGetSeconds(time) / duration * 100)))
        guard percent != lastReported else { return }
        lastReported = percent
        progress(Double(percent) / 100)
    }
}
