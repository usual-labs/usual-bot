import AVFoundation
import Foundation
import Testing

@testable import HermesKit

struct VideoPlanTests {
    private let chat = Attachment.fileSizeLimit
    private let room = RoomThread.maxFileBytes

    @Test func aVideoGoesAtTheFirstStepItFitsIn() {
        #expect(VideoPlan.step(seconds: 90, budget: chat) == .hd)
        #expect(VideoPlan.step(seconds: 4 * 60, budget: chat) == .sd)
        #expect(VideoPlan.step(seconds: 20 * 60, budget: chat) == nil)
        // A room takes 15 MB a file.
        #expect(VideoPlan.step(seconds: 30, budget: room) == .hd)
        #expect(VideoPlan.step(seconds: 70, budget: room) == .sd)
        #expect(VideoPlan.step(seconds: 3 * 60, budget: room) == nil)
    }

    @Test func oneThatCameOutTooLargeTriesTheNextStepOnly() {
        #expect(VideoPlan.step(seconds: 90, budget: chat, after: .hd) == .sd)
        #expect(VideoPlan.step(seconds: 90, budget: chat, after: .sd) == nil)
    }

    @Test func aChatTakesAboutTwoAndAHalfMinutesAtTheBetterStep() {
        #expect(VideoStep.hd.longestSeconds(fitting: chat) > 140)
        #expect(VideoStep.hd.longestSeconds(fitting: chat) < 150)
        #expect(VideoPlan.longestSeconds(budget: chat) > 4.5 * 60)
    }

    @Test func saysHowMuchFits() {
        #expect(VideoPlan.tooLong(budget: chat) == "That video is too long to send. About 4 minutes fits.")
        #expect(VideoPlan.tooLong(budget: room) == "That video is too long to send. About 1 minute fits.")
        #expect(VideoPlan.fits(seconds: 47) == "About 40 seconds fits.")
    }

    @Test func theFrameKeepsItsShapeAndNeverGrows() {
        #expect(VideoStep.hd.frameSize(for: CGSize(width: 1920, height: 1080)) == CGSize(width: 1280, height: 720))
        #expect(VideoStep.hd.frameSize(for: CGSize(width: 3840, height: 2160)) == CGSize(width: 1280, height: 720))
        // Portrait as stored, without its rotation.
        #expect(VideoStep.hd.frameSize(for: CGSize(width: 1080, height: 1920)) == CGSize(width: 720, height: 1280))
        #expect(VideoStep.sd.frameSize(for: CGSize(width: 1920, height: 1080)) == CGSize(width: 960, height: 540))
        #expect(VideoStep.hd.frameSize(for: CGSize(width: 640, height: 480)) == CGSize(width: 640, height: 480))
        #expect(VideoStep.hd.frameSize(for: CGSize(width: 1440, height: 1080)) == CGSize(width: 960, height: 720))
    }
}

/// Exports of a clip made here: frames of a moving bar and a tone, with a location in its metadata.
@Suite(.serialized) struct VideoPreparingTests {
    @Test func aLongClipComesOutSmallerWithItsSoundAndLength() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 6, in: folder)
        // Too long for the better step in this budget, not for the smaller one.
        let budget = VideoStep.sd.expectedBytes(seconds: 6) + 1
        #expect(VideoPlan.step(seconds: 6, budget: budget) == .sd)
        #expect(try await !AVURLAsset(url: clip).load(.metadata).isEmpty)

        let attachment = try await VideoPreparing.prepare(clip, name: "Video 1", budget: budget, in: folder)

        #expect(attachment.name == "Video 1.mp4")
        #expect(attachment.kind == .file)
        #expect(attachment.data.count <= budget)
        let out = folder.appending(path: "out.mp4")
        try attachment.data.write(to: out)
        let asset = AVURLAsset(url: out)
        let video = try #require(try await asset.loadTracks(withMediaType: .video).first)
        #expect(try await video.load(.naturalSize) == CGSize(width: 960, height: 540))
        #expect(try await !asset.loadTracks(withMediaType: .audio).isEmpty)
        let seconds = CMTimeGetSeconds(try await asset.load(.duration))
        #expect(abs(seconds - 6) < 0.2)
        // The location and everything else about the original stays behind.
        #expect(try await asset.load(.metadata).isEmpty)
        // Only the clip and the copy written here are left: the export's own file is gone.
        #expect(try Self.files(in: folder) == [clip.lastPathComponent, "out.mp4"].sorted())
    }

    @Test func inAChatA1080pClipGoesAt720p() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 3, in: folder)
        let attachment = try await VideoPreparing.prepare(
            clip, name: "Video 2.mov", budget: Attachment.fileSizeLimit, in: folder)
        #expect(attachment.name == "Video 2.mp4")
        let out = folder.appending(path: "out.mp4")
        try attachment.data.write(to: out)
        let video = try #require(try await AVURLAsset(url: out).loadTracks(withMediaType: .video).first)
        #expect(try await video.load(.naturalSize) == CGSize(width: 1280, height: 720))
    }

    @Test func aClipThatCantFitIsRefusedWithWhatWould() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 3, in: folder)
        let budget = 100_000
        await #expect(throws: VideoPreparing.TooLong(budget: budget)) {
            try await VideoPreparing.prepare(clip, name: "Video 1", budget: budget, in: folder)
        }
        #expect(
            VideoPreparing.problem(VideoPreparing.TooLong(budget: budget)).hasPrefix("That video is too long to send."))
        #expect(try Self.files(in: folder) == [clip.lastPathComponent])
    }

    @Test func cancellingStopsTheExportAndDeletesItsFile() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 4, in: folder)
        // The export holds at its first progress until the task has been cancelled.
        let started = AsyncStream<Void>.makeStream()
        let resume = DispatchSemaphore(value: 0)
        let task = Task {
            try await VideoPreparing.prepare(clip, name: "Video 1", budget: Attachment.fileSizeLimit, in: folder) { _ in
                started.continuation.yield()
                resume.wait()
            }
        }
        for await _ in started.stream { break }
        task.cancel()
        resume.signal()
        // Further progress, if any, doesn't wait.
        for _ in 0..<200 { resume.signal() }
        await #expect(throws: CancellationError.self) { try await task.value }
        #expect(try Self.files(in: folder) == [clip.lastPathComponent])
    }

    @Test func showsAStillAndTheLength() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, in: folder)
        let preview = await VideoPreparing.preview(of: clip, maxPixels: 200)
        #expect(preview.still?.width == 200)
        #expect(abs(preview.seconds - 2) < 0.2)
    }

    private static func folder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: "VideoPreparingTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private static func files(in folder: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted()
    }
}

/// A 1920×1080 QuickTime clip at 15 frames a second, with a 440 Hz tone and a location.
private enum TestClip {
    static let size = (width: 1920, height: 1080)
    static let fps: Int32 = 15
    static let sampleRate = 44_100

    static func make(seconds: Int, in folder: URL) async throws -> URL {
        let url = folder.appending(path: "clip-\(UUID().uuidString).mov")
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let location = AVMutableMetadataItem()
        location.identifier = .quickTimeMetadataLocationISO6709
        location.value = "+51.5007-000.1246/" as NSString
        location.dataType = kCMMetadataBaseDataType_UTF8 as String
        writer.metadata = [location]
        let video = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
            ])
        let frames = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: video,
            sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: size.width, kCVPixelBufferHeightKey as String: size.height,
            ])
        let audio = AVAssetWriterInput(
            mediaType: .audio,
            outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1, AVSampleRateKey: sampleRate,
                AVEncoderBitRateKey: 64_000,
            ])
        writer.add(video)
        writer.add(audio)
        guard writer.startWriting() else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
        writer.startSession(atSourceTime: .zero)

        let feeder = Feeder(
            frameCount: seconds * Int(fps), sampleCount: seconds * sampleRate, frames: frames, audio: audio)
        await feeder.run()
        await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
        return url
    }

    /// Feeds both inputs as the writer asks for more.
    private final class Feeder: @unchecked Sendable {
        let frameCount: Int
        let sampleCount: Int
        let frames: AVAssetWriterInputPixelBufferAdaptor
        let audio: AVAssetWriterInput
        private let queue = DispatchQueue(label: "test-clip")
        private var frame = 0
        private var sample = 0
        private static let chunk = 4_410

        init(frameCount: Int, sampleCount: Int, frames: AVAssetWriterInputPixelBufferAdaptor, audio: AVAssetWriterInput)
        {
            self.frameCount = frameCount
            self.sampleCount = sampleCount
            self.frames = frames
            self.audio = audio
        }

        func run() async {
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                let group = DispatchGroup()
                group.enter()
                group.enter()
                frames.assetWriterInput.requestMediaDataWhenReady(on: queue) { [self] in
                    let input = frames.assetWriterInput
                    while input.isReadyForMoreMediaData, frame != .max {
                        guard frame < frameCount, let buffer = pixelBuffer(frame) else {
                            frame = .max
                            input.markAsFinished()
                            group.leave()
                            return
                        }
                        frames.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(frame), timescale: fps))
                        frame += 1
                    }
                }
                audio.requestMediaDataWhenReady(on: queue) { [self] in
                    while audio.isReadyForMoreMediaData {
                        guard sample < sampleCount else {
                            if sample != .max {
                                sample = .max
                                audio.markAsFinished()
                                group.leave()
                            }
                            return
                        }
                        let count = min(Self.chunk, sampleCount - sample)
                        if let buffer = tone(from: sample, count: count) { audio.append(buffer) }
                        sample += count
                    }
                }
                group.notify(queue: queue) { done.resume() }
            }
        }

        /// Grey with a white bar that moves across.
        private func pixelBuffer(_ index: Int) -> CVPixelBuffer? {
            guard let pool = frames.pixelBufferPool else { return nil }
            var made: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
            guard let buffer = made else { return nil }
            CVPixelBufferLockBaseAddress(buffer, [])
            defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
            let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self)
            let row = CVPixelBufferGetBytesPerRow(buffer)
            memset(base, 0x60, row * size.height)
            let x = (index * 40) % (size.width - 100)
            for y in 0..<size.height { memset(base + y * row + x * 4, 0xFF, 100 * 4) }
            return buffer
        }

        private func tone(from start: Int, count: Int) -> CMSampleBuffer? {
            var description = AudioStreamBasicDescription(
                mSampleRate: Double(sampleRate), mFormatID: kAudioFormatLinearPCM,
                mFormatFlags: kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked, mBytesPerPacket: 2,
                mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
            var format: CMAudioFormatDescription?
            CMAudioFormatDescriptionCreate(
                allocator: nil, asbd: &description, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil,
                extensions: nil, formatDescriptionOut: &format)
            let samples = (start..<start + count).map {
                Int16(sin(Double($0) * 2 * .pi * 440 / Double(sampleRate)) * 8_000)
            }
            let bytes = count * 2
            var block: CMBlockBuffer?
            CMBlockBufferCreateWithMemoryBlock(
                allocator: nil, memoryBlock: nil, blockLength: bytes, blockAllocator: nil, customBlockSource: nil,
                offsetToData: 0, dataLength: bytes, flags: 0, blockBufferOut: &block)
            guard let block, let format else { return nil }
            samples.withUnsafeBytes {
                _ = CMBlockBufferReplaceDataBytes(
                    with: $0.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: bytes)
            }
            var buffer: CMSampleBuffer?
            CMAudioSampleBufferCreateReadyWithPacketDescriptions(
                allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: count,
                presentationTimeStamp: CMTime(value: CMTimeValue(start), timescale: CMTimeScale(sampleRate)),
                packetDescriptions: nil, sampleBufferOut: &buffer)
            return buffer
        }
    }
}
