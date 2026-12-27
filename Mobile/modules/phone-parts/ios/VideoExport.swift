import AVFoundation
import ExpoModulesCore
import Synchronization

/// How small a video is made: `src/composer/videoPlan.ts` picks it.
struct VideoStepRecord: Record {
  /// The frame's longer and shorter side at most; a smaller video keeps its own size.
  @Field var longSide: Int = 1280
  @Field var shortSide: Int = 720
  @Field var videoBits: Int = 2_500_000
  @Field var audioBits: Int = 128_000

  /// The same shape, never larger than the video, in even numbers as the encoder wants.
  func frame(for natural: CGSize) -> CGSize {
    let long = max(abs(natural.width), abs(natural.height)), short = min(abs(natural.width), abs(natural.height))
    guard long > 0, short > 0 else { return CGSize(width: shortSide, height: shortSide) }
    let scale = min(1, Double(longSide) / long, Double(shortSide) / short)
    func even(_ value: Double) -> Double { max(2, (value * scale / 2).rounded() * 2) }
    return CGSize(width: even(abs(natural.width)), height: even(abs(natural.height)))
  }
}

/// The videos being made smaller, by the name the app's code gave each.
@MainActor enum Videos {
  static var tell: ((_ id: String, _ share: Double) -> Void)?
  private static var running: [String: VideoExport] = [:]

  /// Where picked originals and finished videos wait to be sent. What an earlier run left goes as the app starts.
  nonisolated static let folder = URL.temporaryDirectory.appending(path: "Picked", directoryHint: .isDirectory)

  nonisolated static func newFile(_ ending: String) throws -> URL {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appending(path: UUID().uuidString).appendingPathExtension(ending)
  }

  static func export(_ id: String, source: URL, step: VideoStepRecord) async throws -> [String: Any] {
    // A folder of its own: the writer leaves a work file beside the output, which can outlive it.
    let work = URL.temporaryDirectory.appending(path: "video-\(UUID().uuidString)", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: work) }
    let output = work.appending(path: "video.mp4")
    let export = VideoExport(asset: AVURLAsset(url: source), output: output, step: step) { share in
      Task { @MainActor in tell?(id, share) }
    }
    running[id] = export
    defer { running[id] = nil }
    do {
      try await export.run()
    } catch {
      throw VideoExport.said(error)
    }
    let kept = try newFile("mp4")
    try FileManager.default.moveItem(at: output, to: kept)
    return ["uri": kept.absoluteString, "name": "Video.mp4", "bytes": (try? kept.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0]
  }

  static func stop(_ id: String) { running[id]?.stop() }
}

/// One export: reads the video's frames and sound and writes them again, as SDR Rec. 709 at no more
/// than 30 frames a second. It writes no metadata, so where and when it was taken stay on the phone.
/// From `HermesKit/Chat/VideoPreparing.swift`, whose tests cover how it ends.
///
/// Every way it ends finishes each track exactly once (`finishAll`), so it always returns. A writer
/// that fails while no track is being fed calls nothing, so a check runs every second: a writer or
/// reader that stopped ends it, and so does 30 s of running time with nothing written.
final class VideoExport: @unchecked Sendable {
  struct Failed: Error {}
  /// The writer stopped, or nothing went in for `stallLimit`: worth another try.
  struct Stopped: Error {}
  /// The clip itself can't be read or converted: another try won't help.
  struct Unpreparable: Error { var underlying: (any Error)? }

  private static let stallLimit = 30.0
  private static let tick = 1.0
  private static let framesPerSecond = 30.0
  /// `AVError.operationInterrupted`: the app left the screen, and the encoder isn't its then.
  private static let interrupted = -11847

  private let asset: AVURLAsset
  private let output: URL
  private let step: VideoStepRecord
  private let progress: @Sendable (Double) -> Void
  // Set up before the export runs, then touched only on `queue`.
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
  private let stopped = Synchronization.Mutex(false)

  init(asset: AVURLAsset, output: URL, step: VideoStepRecord, progress: @escaping @Sendable (Double) -> Void) {
    self.asset = asset
    self.output = output
    self.step = step
    self.progress = progress
  }

  /// What `src/composer/preparing.ts` goes by.
  static func said(_ error: any Error) -> Exception {
    let code =
      switch error {
      case is CancellationError: "stopped"
      case is Unpreparable: "cant_convert"
      case is Stopped: "interrupted"
      default: isInterruption(error) ? "interrupted" : "failed"
      }
    let system = error as NSError
    return Exception(name: "VideoExport", description: "\(system.domain) \(system.code)", code: code)
  }

  private static func isInterruption(_ error: any Error) -> Bool {
    let error = error as NSError
    return error.domain == AVFoundationErrorDomain && error.code == interrupted
  }

  func stop() {
    stopped.withLock { $0 = true }
    // An input that isn't asking for more would never see `stopped`.
    queue.async { [self] in
      reader?.cancelReading()
      finishAll()
    }
  }

  /// A real encoder failure is worth one more try; a stop, a stall, an unread clip and leaving the screen are not.
  func run() async throws {
    do {
      try await exportOnce()
    } catch {
      if error is CancellationError || error is Stopped || error is Unpreparable || Self.isInterruption(error) || stopped.withLock({ $0 }) { throw error }
      try? FileManager.default.removeItem(at: output)
      reset()
      try await exportOnce()
    }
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

  /// Stereo, which the reader mixes any other layout down to.
  private static var stereo: Data {
    var layout = AudioChannelLayout()
    layout.mChannelLayoutTag = kAudioChannelLayoutTag_Stereo
    return Data(bytes: &layout, count: MemoryLayout<AudioChannelLayout>.size)
  }

  /// SDR HD colour: the reader converts an HDR source to it, and the file is tagged so players don't guess.
  private static let rec709: [String: String] = [
    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
  ]

  private func exportOnce() async throws {
    let (video, audio, natural, transform, sourceRate, duration) = try await Self.unpreparable { [asset] in
      guard let video = try await asset.loadTracks(withMediaType: .video).first else { throw CocoaError(.fileReadCorruptFile) }
      let audio = try await asset.loadTracks(withMediaType: .audio).first
      let (natural, transform, sourceRate) = try await video.load(.naturalSize, .preferredTransform, .estimatedDataRate)
      return (video, audio, natural, transform, sourceRate, CMTimeGetSeconds(try await asset.load(.duration)))
    }
    let frame = step.frame(for: natural)
    let reader = try await Self.unpreparable { [asset] in try AVAssetReader(asset: asset) }
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    // A source already below the step's rate isn't made larger.
    let rate = sourceRate > 0 ? min(step.videoBits, Int(sourceRate)) : step.videoBits

    let frames = AVAssetReaderTrackOutput(
      track: video,
      outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        AVVideoColorPropertiesKey: Self.rec709,
      ])
    frames.alwaysCopiesSampleData = false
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
          AVFormatIDKey: kAudioFormatLinearPCM, AVNumberOfChannelsKey: 2, AVSampleRateKey: 44_100, AVChannelLayoutKey: Self.stereo,
        ])
      samples.alwaysCopiesSampleData = false
      guard reader.canAdd(samples) else { throw Unpreparable() }
      reader.add(samples)
      let sound = AVAssetWriterInput(
        mediaType: .audio,
        outputSettings: [
          AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 2, AVSampleRateKey: 44_100, AVChannelLayoutKey: Self.stereo,
          AVEncoderBitRateKey: step.audioBits,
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

    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
      queue.async { [self] in
        // Stopped before it began: nothing is asked of the writer.
        if stopped.withLock({ $0 }) {
          finishAll()
        } else {
          for index in tracks.indices {
            tracks[index].input.requestMediaDataWhenReady(on: queue) { [self] in pump(index, duration: duration) }
          }
          startChecks()
        }
        group.notify(queue: queue) { [self] in end(done) }
      }
    }
  }

  /// Once every track has finished: the file, or why there isn't one. `finishWriting` traps unless
  /// the writer is still writing.
  private func end(_ done: CheckedContinuation<Void, any Error>) {
    timer?.cancel()
    timer = nil
    guard let reader, let writer else { return done.resume(throwing: Failed()) }
    if let error = problem(reader, writer) {
      if writer.status == .writing { writer.cancelWriting() }
      return done.resume(throwing: error)
    }
    guard writer.status == .writing else {
      return done.resume(throwing: writer.status == .cancelled ? Stopped() : (writer.error ?? Failed()))
    }
    writer.finishWriting { [self] in
      if self.writer?.status == .completed {
        done.resume()
      } else {
        done.resume(throwing: self.writer?.error ?? Failed())
      }
    }
  }

  private func problem(_ reader: AVAssetReader, _ writer: AVAssetWriter) -> (any Error)? {
    if stopped.withLock({ $0 }) { return CancellationError() }
    if let failure { return failure }
    if reader.status == .failed { return Self.readerProblem(reader.error) }
    if writer.status == .failed { return writer.error ?? Failed() }
    if writer.status == .cancelled { return Stopped() }
    if reader.status == .cancelled { return Failed() }
    return nil
  }

  /// Moves samples from one track's reader to its writer while the writer takes them.
  private func pump(_ index: Int, duration: Double) {
    guard let reader, !finished[index] else { return }
    let (source, input) = tracks[index]
    while input.isReadyForMoreMediaData {
      // `.completed` isn't an end for a track that hasn't had its last sample: it gets nil next, and ends alone.
      guard !stopped.withLock({ $0 }), reader.status == .reading || reader.status == .completed else { return finishAll() }
      guard let buffer = source.copyNextSampleBuffer() else {
        // A reader that failed ends the other track too. One track at its end leaves the reader reading.
        return reader.status == .failed || reader.status == .cancelled ? finishAll() : finish(index)
      }
      if index == 0 {
        let time = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(buffer))
        report(time, of: duration)
        guard keepsFrame(at: time) else { continue }
      }
      if !input.append(buffer) {
        failure = writer?.error ?? Failed()
        reader.cancelReading()
        return finishAll()
      }
      appended += 1
    }
  }

  private func startChecks() {
    lastCheck = ProcessInfo.processInfo.systemUptime
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + Self.tick, repeating: Self.tick)
    timer.setEventHandler { [weak self] in self?.check() }
    timer.resume()
    self.timer = timer
  }

  private func check() {
    guard let reader, let writer, finished.contains(false), !stopped.withLock({ $0 }) else { return }
    if writer.status != .writing || reader.status == .failed || reader.status == .cancelled {
      failure = failure ?? (reader.status == .failed ? Self.readerProblem(reader.error) : writer.error ?? Stopped())
      reader.cancelReading()
      return finishAll()
    }
    let now = ProcessInfo.processInfo.systemUptime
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

  /// A clip the reader can't decode is the clip's fault; anything else may pass another time.
  private static func readerProblem(_ error: (any Error)?) -> any Error {
    let codes: Set<AVError.Code> = [.decodeFailed, .invalidSourceMedia, .fileFormatNotRecognized, .fileFailedToParse, .decoderNotFound, .failedToParse]
    if let error = error as? AVError, codes.contains(error.code) { return Unpreparable(underlying: error) }
    return error ?? Failed()
  }

  /// Reading the clip before the export: a failure there is the clip's.
  private static func unpreparable<T>(_ work: () async throws -> T) async throws -> T {
    do {
      return try await work()
    } catch {
      throw Unpreparable(underlying: error)
    }
  }

  /// Whether the frame at `time` is due; one within a tenth of a frame of its slot counts, so a
  /// 60 fps clip keeps every other frame evenly.
  private func keepsFrame(at time: Double) -> Bool {
    let interval = 1 / Self.framesPerSecond
    guard time + interval / 10 >= nextFrame else { return false }
    nextFrame += interval
    // The first frame, or one after a gap: the slots start again from it.
    if nextFrame <= time { nextFrame = time + interval }
    return true
  }

  private func finish(_ index: Int) {
    guard !finished[index] else { return }
    finished[index] = true
    if writer?.status == .writing { tracks[index].input.markAsFinished() }
    group.leave()
  }

  /// Ends every track that hasn't ended, each once, when there'll be no file.
  private func finishAll() {
    for index in tracks.indices where !finished[index] {
      finished[index] = true
      group.leave()
    }
  }

  private func report(_ seconds: Double, of duration: Double) {
    guard duration > 0 else { return }
    let percent = min(100, max(0, Int(seconds / duration * 100)))
    guard percent != lastReported else { return }
    lastReported = percent
    progress(Double(percent) / 100)
  }
}
