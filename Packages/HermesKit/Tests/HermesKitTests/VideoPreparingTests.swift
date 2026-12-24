import AVFoundation
import Foundation
import Synchronization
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
        #expect(
            VideoPlan.tooLong(budget: 10_000_000, withOthers: true)
                == "That video is too long to send with what's attached. About 50 seconds fits.")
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
/// Every wait here ends when what it waits on ends, and a hang fails by name at the time limit.
@Suite(.serialized, .timeLimit(.minutes(5))) struct VideoPreparingTests {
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
        // The picture runs as long as the sound: one track ending doesn't end the other.
        #expect(abs(CMTimeGetSeconds(try await video.load(.timeRange).duration) - 6) < 0.2)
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
        let first = Mutex(true)
        let task = Task {
            // Ends the wait below however the export ends, before its first progress too.
            defer { started.continuation.finish() }
            return try await VideoPreparing.prepare(
                clip, name: "Video 1", budget: Attachment.fileSizeLimit, in: folder
            ) { _ in
                let isFirst = first.withLock { isFirst in
                    defer { isFirst = false }
                    return isFirst
                }
                guard isFirst else { return }
                started.continuation.yield()
                resume.wait()
            }
        }
        for await _ in started.stream { break }
        task.cancel()
        resume.signal()
        await #expect(throws: CancellationError.self) { try await task.value }
        #expect(try Self.files(in: folder) == [clip.lastPathComponent])
    }

    /// A writer that stops taking samples mid-way (as going to the background does) ends the
    /// export with an error, and at once: a failed writer stops asking for samples, so waiting
    /// for it to ask again would wait for ever.
    @Test func aRefusedAppendEndsTheExportWithAnError() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 3, in: folder)
        let appended = Mutex(0)
        var hooks = VideoExport.Hooks()
        hooks.append = { input, buffer in
            appended.withLock { count in
                count += 1
                return count <= 10 && input.append(buffer)
            }
        }
        let export = VideoExport(
            asset: AVURLAsset(url: clip), output: folder.appending(path: "out.mp4"), step: .hd, progress: { _ in },
            hooks: hooks)
        await #expect(throws: VideoExport.Failed.self) { try await export.run() }
        // The first attempt refuses the eleventh sample; the retry refuses its first, because
        // the hook's count has already passed ten.
        #expect(appended.withLock { $0 } == 12)
    }

    /// An export whose inputs are asked once and never again, as when the encoder goes away with
    /// no sample in hand: nothing calls back. Its clock is the test's, its checks run when the
    /// test says.
    private final class Stalling: Sendable {
        let export: VideoExport
        let task: Task<Void, any Error>
        /// The test's clock, in seconds.
        let now = Clock()

        final class Clock: Sendable {
            let seconds = Mutex(100.0)
        }

        init(_ clip: URL, in folder: URL) async {
            let started = AsyncStream<Void>.makeStream()
            var hooks = VideoExport.Hooks()
            hooks.ticks = false
            hooks.clock = { [now] in now.seconds.withLock { $0 } }
            hooks.schedule = { _, queue, pump in queue.async(execute: pump) }
            let export = VideoExport(
                asset: AVURLAsset(url: clip), output: folder.appending(path: "out.mp4"), step: .hd,
                progress: { _ in started.continuation.yield() }, hooks: hooks)
            task = Task {
                defer { started.continuation.finish() }
                try await export.run()
            }
            // The first samples have gone in, or the export has ended.
            for await _ in started.stream { break }
            self.export = export
        }

        /// Moves the clock on and runs a check.
        func pass(_ seconds: Double) async {
            now.seconds.withLock { $0 += seconds }
            await export.checkNow()
        }

        /// Waits until every input is ready again, without asking the export to pump: the stall
        /// is that nothing asks, not that the writer is busy.
        func waitUntilReady() async {
            guard let writer = export.writerForTesting else { return }
            for input in writer.inputs where !input.isReadyForMoreMediaData {
                await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                    let resumed = Mutex(false)
                    input.requestMediaDataWhenReady(on: DispatchQueue(label: "stall-ready")) {
                        let first = resumed.withLock { seen -> Bool in
                            if seen { return false }
                            seen = true
                            return true
                        }
                        if first { done.resume() }
                    }
                }
            }
        }
    }

    @Test func anExportNothingAsksForEndsAfter30SecondsOfRunningTime() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 6, in: folder)
        let stalling = await Stalling(clip, in: folder)
        // Takes in the samples that went in before the stall.
        await stalling.pass(0)
        await stalling.waitUntilReady()
        await stalling.pass(0)
        #expect(stalling.export.idleForTesting == 0)

        // Suspended for 10 minutes: no checks ran, and the gap counts as one late check.
        await stalling.pass(600)
        #expect(stalling.export.idleForTesting == 2)
        for _ in 0..<27 { await stalling.pass(1) }
        #expect(stalling.export.idleForTesting == 29)

        await stalling.pass(1)
        await #expect(throws: VideoExport.Stopped.self) { try await stalling.task.value }
        #expect(VideoPreparing.wasInterrupted(VideoExport.Stopped()))
    }

    @Test func aWriterThatStopsWithoutRefusingAnAppendEndsTheExport() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 6, in: folder)
        let stalling = await Stalling(clip, in: folder)
        // As the encoder going away mid-encode does, with no append to refuse.
        stalling.export.writerForTesting?.cancelWriting()

        await stalling.pass(0)

        await #expect(throws: VideoExport.Stopped.self) { try await stalling.task.value }
    }

    @Test func aClipThatCantBeReadSaysSoRatherThanTryAgain() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = folder.appending(path: "not-a-video.mov")
        try Data(repeating: 7, count: 10_000).write(to: clip)
        let error = await #expect(throws: VideoExport.Unpreparable.self) {
            try await VideoPreparing.prepare(clip, name: "Video 1", budget: Attachment.fileSizeLimit, in: folder)
        }
        let problem = VideoPreparing.problem(try #require(error))
        #expect(problem == "That video can't be sent. Usual Bot can't convert it.")
        #expect(VideoPreparing.cantPrepare(try #require(error)))
        #expect(!VideoPreparing.wasInterrupted(try #require(error)))
    }

    /// The sound ends 4 s before the picture, so its track runs out first, whatever the order of
    /// the writer's asking: the picture still runs to the end.
    @Test func aPictureOutlastingItsSoundKeepsItsLength() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 6, soundSeconds: 2, in: folder)
        let out = try await Self.export(clip, in: folder)
        let asset = AVURLAsset(url: out)
        let video = try #require(try await asset.loadTracks(withMediaType: .video).first)
        let audio = try #require(try await asset.loadTracks(withMediaType: .audio).first)
        #expect(abs(CMTimeGetSeconds(try await video.load(.timeRange).duration) - 6) < 0.2)
        #expect(abs(CMTimeGetSeconds(try await audio.load(.timeRange).duration) - 2) < 0.2)
    }

    @Test func aFasterClipComesOutAt30FramesASecond() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, fps: 60, in: folder)
        let source = try #require(try await AVURLAsset(url: clip).loadTracks(withMediaType: .video).first)
        #expect(try await source.load(.nominalFrameRate) > 59)

        let out = try await Self.export(clip, in: folder)
        let video = try #require(try await AVURLAsset(url: out).loadTracks(withMediaType: .video).first)
        let rate = try await video.load(.nominalFrameRate)
        #expect(rate > 29 && rate < 31)
        #expect(abs(CMTimeGetSeconds(try await video.load(.timeRange).duration) - 2) < 0.1)
    }

    @Test func anHLGClipComesOutAsSDRRec709() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, color: .hlg, in: folder)
        #expect(try await Self.colors(of: clip) == TestClip.Color.hlg.tags)

        let out = try await Self.export(clip, in: folder)
        #expect(try await Self.colors(of: out) == TestClip.Color.rec709.tags)
    }

    @Test func anUntaggedClipComesOutTaggedRec709() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, in: folder)
        let out = try await Self.export(clip, in: folder)
        #expect(try await Self.colors(of: out) == TestClip.Color.rec709.tags)
    }

    @Test func showsAStillAndTheLength() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, in: folder)
        let preview = await VideoPreparing.preview(of: clip, maxPixels: 200)
        #expect(preview.still?.width == 200)
        #expect(abs(preview.seconds - 2) < 0.2)
    }

    /// `clip` prepared for a chat and written out to `out.mp4`.
    private static func export(_ clip: URL, in folder: URL) async throws -> URL {
        let attachment = try await VideoPreparing.prepare(
            clip, name: "Video 1", budget: Attachment.fileSizeLimit, in: folder)
        let out = folder.appending(path: "out.mp4")
        try attachment.data.write(to: out)
        return out
    }

    /// The primaries, transfer function and matrix a file's picture is tagged with.
    private static func colors(of url: URL) async throws -> [String?] {
        let video = try #require(try await AVURLAsset(url: url).loadTracks(withMediaType: .video).first)
        let format = try #require(try await video.load(.formatDescriptions).first)
        return [
            kCMFormatDescriptionExtension_ColorPrimaries, kCMFormatDescriptionExtension_TransferFunction,
            kCMFormatDescriptionExtension_YCbCrMatrix,
        ].map { CMFormatDescriptionGetExtension(format, extensionKey: $0) as? String }
    }

    private static func folder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: "VideoPreparingTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private static func files(in folder: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted()
    }

    /// Hands the export's pumps to the test: nothing is asked of the writer until the test says.
    private final class Driven: Sendable {
        struct Pump: @unchecked Sendable {
            let input: AVAssetWriterInput
            let queue: DispatchQueue
            let pump: @Sendable () -> Void
        }

        let pumps = Mutex<[Pump]>([])
        let scheduled = AsyncStream<Void>.makeStream()

        func schedule(_ input: AVAssetWriterInput, _ queue: DispatchQueue, _ pump: @escaping @Sendable () -> Void) {
            pumps.withLock { $0.append(Pump(input: input, queue: queue, pump: pump)) }
            scheduled.continuation.yield()
        }

        func waitUntilScheduled(_ count: Int) async {
            var seen = 0
            for await _ in scheduled.stream {
                seen += 1
                if seen == count { return }
            }
        }

        /// Holds a writer so a `@Sendable` queue block can cancel it.
        struct WriterBox: @unchecked Sendable {
            let writer: AVAssetWriter?
            init(_ writer: AVAssetWriter?) { self.writer = writer }
        }

        /// Waits until `input` is ready, without pumping it.
        func waitUntilReady(_ input: AVAssetWriterInput) async {
            let box = InputBox(input)
            while !box.input.isReadyForMoreMediaData { await Task.yield() }
        }

        struct InputBox: @unchecked Sendable {
            let input: AVAssetWriterInput
            init(_ input: AVAssetWriterInput) { self.input = input }
        }

        /// Runs `body` on the export's queue and waits until it returns.
        func onQueue(_ body: @escaping @Sendable () -> Void) async {
            let queue = pumps.withLock { $0[0].queue }
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                queue.async {
                    body()
                    done.resume()
                }
            }
        }
    }

    /// Once every track has finished, `end` must not call `finishWriting` if the writer has
    /// already stopped: that call traps unless the writer is still writing.
    @Test func finishingAfterTheWriterHasAlreadyStoppedDoesNotTrap() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, audio: false, in: folder)
        let driven = Driven()
        let frames = Mutex(0)
        var hooks = VideoExport.Hooks()
        hooks.ticks = false
        hooks.schedule = { driven.schedule($0, $1, $2) }
        hooks.append = { input, buffer in
            frames.withLock { $0 += 1 }
            return input.append(buffer)
        }
        let export = VideoExport(
            asset: AVURLAsset(url: clip), output: folder.appending(path: "out.mp4"), step: .hd, progress: { _ in },
            hooks: hooks)
        let task = Task { try await export.run() }
        await driven.waitUntilScheduled(1)
        // Read the writer off the export's queue: `writerForTesting` syncs on that queue.
        let writer = Driven.WriterBox(export.writerForTesting)
        let pump = driven.pumps.withLock { $0[0] }
        while frames.withLock({ $0 }) < 30 {
            await driven.onQueue {
                while pump.input.isReadyForMoreMediaData && frames.withLock({ $0 }) < 30 {
                    pump.pump()
                }
            }
            if frames.withLock({ $0 }) < 30 {
                await driven.waitUntilReady(pump.input)
            }
        }
        await driven.waitUntilReady(pump.input)
        await driven.onQueue {
            // The last sample is in; this pump ends the track and queues `end`.
            pump.pump()
            writer.writer?.cancelWriting()
        }
        await #expect(throws: VideoExport.Stopped.self) { try await task.value }
    }

    /// A refused append is a real encoder failure, so the export is tried once more.
    @Test func aFailedAppendIsTriedOnceMore() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 2, in: folder)
        let refused = Mutex(false)
        var hooks = VideoExport.Hooks()
        hooks.append = { input, buffer in
            let first = refused.withLock { seen -> Bool in
                if seen { return false }
                seen = true
                return true
            }
            if first { return false }
            return input.append(buffer)
        }
        let export = VideoExport(
            asset: AVURLAsset(url: clip), output: folder.appending(path: "out.mp4"), step: .hd, progress: { _ in },
            hooks: hooks)
        try await export.run()
        #expect(FileManager.default.fileExists(atPath: folder.appending(path: "out.mp4").path))
    }

    /// The writer not being ready for more data is back-pressure, not a stall.
    @Test func backPressureIsNotAStall() async throws {
        let folder = try Self.folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let clip = try await TestClip.make(seconds: 6, fps: 60, in: folder)
        let driven = Driven()
        let now = Stalling.Clock()
        let paused = Mutex(false)
        let sawBackPressure = AsyncStream<Void>.makeStream()
        var hooks = VideoExport.Hooks()
        hooks.ticks = false
        hooks.clock = { now.seconds.withLock { $0 } }
        hooks.append = { input, buffer in
            let ok = input.append(buffer)
            if !input.isReadyForMoreMediaData { sawBackPressure.continuation.yield() }
            return ok
        }
        hooks.schedule = { input, queue, pump in
            driven.schedule(input, queue, pump)
            input.requestMediaDataWhenReady(on: queue) {
                if paused.withLock({ $0 }) { return }
                pump()
            }
        }
        let export = VideoExport(
            asset: AVURLAsset(url: clip), output: folder.appending(path: "out.mp4"), step: .hd, progress: { _ in },
            hooks: hooks)
        let ended = Mutex<Result<Void, any Error>?>(nil)
        let task = Task {
            defer { sawBackPressure.continuation.finish() }
            do {
                try await export.run()
                ended.withLock { $0 = .success(()) }
            } catch {
                ended.withLock { $0 = .failure(error) }
                throw error
            }
        }
        await driven.waitUntilScheduled(2)
        var saw = false
        for await _ in sawBackPressure.stream {
            saw = true
            break
        }
        #expect(saw)
        #expect(ended.withLock { $0 } == nil)
        paused.withLock { $0 = true }
        // Running time with no sample appended, while an input still isn't ready.
        // The first check may still see the samples that went in before the pause.
        await stallPass(export, now)
        let notReady = Mutex(true)
        for _ in 0..<30 {
            await stallPass(export, now)
            let waiting = export.writerForTesting?.inputs.contains { !$0.isReadyForMoreMediaData } ?? false
            if !waiting { notReady.withLock { $0 = false } }
        }
        #expect(notReady.withLock { $0 })
        #expect(ended.withLock { $0 } == nil)
        #expect(export.idleForTesting < VideoExport.stallLimit)
        paused.withLock { $0 = false }
        await driven.onQueue {
            for pump in driven.pumps.withLock({ $0 }) where pump.input.isReadyForMoreMediaData {
                pump.pump()
            }
        }
        try await task.value
    }

    private func stallPass(_ export: VideoExport, _ now: Stalling.Clock) async {
        now.seconds.withLock { $0 += 1 }
        await export.checkNow()
    }
}

/// A 1920×1080 QuickTime clip, 15 frames a second unless asked otherwise, with a 440 Hz tone and
/// a location.
private enum TestClip {
    static let size = (width: 1920, height: 1080)
    static let sampleRate = 44_100

    /// How the clip's picture is tagged.
    enum Color {
        case untagged, hlg, rec709

        var properties: [String: String]? {
            switch self {
            case .untagged: nil
            case .hlg:
                [
                    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_2020,
                    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_2100_HLG,
                    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_2020,
                ]
            case .rec709:
                [
                    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
                ]
            }
        }

        /// The same as a format description's extensions.
        var tags: [String?] {
            switch self {
            case .untagged: [nil, nil, nil]
            case .hlg:
                [
                    kCMFormatDescriptionColorPrimaries_ITU_R_2020, kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG,
                    kCMFormatDescriptionYCbCrMatrix_ITU_R_2020,
                ].map { $0 as String }
            case .rec709:
                [
                    kCMFormatDescriptionColorPrimaries_ITU_R_709_2, kCMFormatDescriptionTransferFunction_ITU_R_709_2,
                    kCMFormatDescriptionYCbCrMatrix_ITU_R_709_2,
                ].map { $0 as String }
            }
        }
    }

    /// An HLG clip here is 8-bit H.264 tagged as HLG: the tags are what make the export convert,
    /// and a 10-bit encoder isn't on every Mac that runs these.
    static func make(
        seconds: Int, soundSeconds: Int? = nil, fps: Int32 = 15, color: Color = .untagged, audio: Bool = true,
        in folder: URL
    ) async throws -> URL {
        let url = folder.appending(path: "clip-\(UUID().uuidString).mov")
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let location = AVMutableMetadataItem()
        location.identifier = .quickTimeMetadataLocationISO6709
        location.value = "+51.5007-000.1246/" as NSString
        location.dataType = kCMMetadataBaseDataType_UTF8 as String
        writer.metadata = [location]
        var settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
        ]
        settings[AVVideoColorPropertiesKey] = color.properties
        let video = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        let frames = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: video,
            sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: size.width, kCVPixelBufferHeightKey as String: size.height,
            ])
        let sound =
            audio
            ? AVAssetWriterInput(
                mediaType: .audio,
                outputSettings: [
                    AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1, AVSampleRateKey: sampleRate,
                    AVEncoderBitRateKey: 64_000,
                ]) : nil
        writer.add(video)
        if let sound { writer.add(sound) }
        guard writer.startWriting() else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
        writer.startSession(atSourceTime: .zero)

        let feeder = Feeder(
            frameCount: seconds * Int(fps), fps: fps, sampleCount: (soundSeconds ?? seconds) * sampleRate,
            frames: frames, audio: sound)
        await feeder.run()
        await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? CocoaError(.fileWriteUnknown) }
        return url
    }

    /// Feeds both inputs as the writer asks for more. Each input ends exactly once, both of them
    /// as soon as either is refused, so `run` always returns.
    private final class Feeder: @unchecked Sendable {
        let frameCount: Int
        let fps: Int32
        let sampleCount: Int
        let frames: AVAssetWriterInputPixelBufferAdaptor
        let audio: AVAssetWriterInput?
        private let queue = DispatchQueue(label: "test-clip")
        private let group = DispatchGroup()
        private var frame = 0
        private var sample = 0
        private var ended = [false, false]
        private static let chunk = 4_410

        init(
            frameCount: Int, fps: Int32, sampleCount: Int, frames: AVAssetWriterInputPixelBufferAdaptor,
            audio: AVAssetWriterInput?
        ) {
            self.frameCount = frameCount
            self.fps = fps
            self.sampleCount = sampleCount
            self.frames = frames
            self.audio = audio
        }

        func run() async {
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                group.enter()
                frames.assetWriterInput.requestMediaDataWhenReady(on: queue) { [self] in
                    let input = frames.assetWriterInput
                    while input.isReadyForMoreMediaData, !ended[0] {
                        guard frame < frameCount, let buffer = pixelBuffer(frame) else { return end(0) }
                        let time = CMTime(value: CMTimeValue(frame), timescale: fps)
                        guard frames.append(buffer, withPresentationTime: time) else { return endBoth() }
                        frame += 1
                    }
                }
                if let sound = audio {
                    group.enter()
                    sound.requestMediaDataWhenReady(on: queue) { [self] in
                        while sound.isReadyForMoreMediaData, !ended[1] {
                            let count = min(Self.chunk, sampleCount - sample)
                            guard sample < sampleCount, let buffer = tone(from: sample, count: count) else {
                                return end(1)
                            }
                            guard sound.append(buffer) else { return endBoth() }
                            sample += Self.chunk
                        }
                    }
                } else {
                    ended[1] = true
                }
                group.notify(queue: queue) { done.resume() }
            }
        }

        private func end(_ index: Int) {
            guard !ended[index] else { return }
            ended[index] = true
            (index == 0 ? frames.assetWriterInput : audio)?.markAsFinished()
            group.leave()
        }

        /// The writer failed; `make` then throws its error.
        private func endBoth() {
            end(0)
            end(1)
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
