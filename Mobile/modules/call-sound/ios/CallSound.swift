import AVFoundation
import Speech
import UIKit

/// A call's sound: one engine for the microphone and the Bot's voice, so the phone's echo cancelling
/// keeps the Bot from hearing itself. From the SwiftUI app's `CallAudio`, as it is, with its own
/// clock: what keeps the microphone going can't wait for JavaScript. The microphone and playback call
/// back on audio threads, so what they share is behind `lock`.
final class CallSound: @unchecked Sendable {
  struct Problem: LocalizedError {
    let errorDescription: String?
  }

  /// The loudness, 0…1, and 16 kHz mono 16-bit sound (none while muted), about 20 times a second.
  var onHeard: ((_ level: Double, _ pcm: Data) -> Void)?
  /// The microphone stopped and won't start again.
  var onGaveUp: (() -> Void)?

  private let engine = AVAudioEngine()
  private let player = AVAudioPlayerNode()
  private let voiceFormat = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
  private let heardFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
  private var converter: AVAudioConverter?
  private let lock = NSLock()
  private let clock = DispatchQueue(label: "usualbot.call.clock", qos: .userInitiated)
  private var timer: DispatchSourceTimer?
  private var observers: [NSObjectProtocol] = []

  // Behind `lock`.
  private var isMuted = false
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var recording: AVAudioFile?
  private var waitingPCM = Data()
  private var waitingPeak = 0.0
  private var pending = 0
  private var speakingUntil: TimeInterval = 0
  /// Bumps when playback is cut short, so callbacks of dropped pieces count for nothing.
  private var generation = 0
  private var watch = MicWatch(at: CallSound.now)
  private var interruption = CallInterruption()
  private var second = Second()
  private var restarts = 0
  private var isOpen = false

  /// What one second of the call was like, for the log.
  private struct Second {
    var at = CallSound.now
    var buffers = 0
    var loudest = 0.0
    var played = 0.0
    var longestGap = 0.0
    var lastBuffer = CallSound.now
  }

  let cancelsEcho: Bool
  let recordingFile: URL?

  private static var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

  /// With echo cancelling when it starts, else without.
  static func open(cancellingEcho: Bool, recording: Bool) throws -> CallSound {
    guard cancellingEcho else { return try CallSound(cancellingEcho: false, records: recording) }
    do {
      return try CallSound(cancellingEcho: true, records: recording)
    } catch {
      CallSession.note("problem.echo", ["code": (error as NSError).code])
      return try CallSound(cancellingEcho: false, records: recording)
    }
  }

  private init(cancellingEcho: Bool, records: Bool) throws {
    cancelsEcho = cancellingEcho
    recordingFile = records ? FileManager.default.temporaryDirectory.appending(path: "dictation-\(UUID().uuidString).m4a") : nil
    try CallSession.shared.activate(call: cancellingEcho)
    if cancellingEcho { try engine.inputNode.setVoiceProcessingEnabled(true) }
    if let recordingFile {
      recording = try AVAudioFile(
        forWriting: recordingFile,
        settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32_000],
        commonFormat: .pcmFormatInt16, interleaved: true)
    }
    connect()
    try startEngine()
    observe()
    isOpen = true
    let input = engine.inputNode.outputFormat(forBus: 0)
    CallSession.note("sound.open", ["echo": cancelsEcho, "rate": Int(input.sampleRate), "channels": Int(input.channelCount), "records": records])
    let timer = DispatchSource.makeTimerSource(queue: clock)
    timer.schedule(deadline: .now() + 0.25, repeating: 0.25)
    timer.setEventHandler { [weak self] in self?.tick() }
    timer.resume()
    self.timer = timer
  }

  private func connect() {
    if !engine.attachedNodes.contains(player) { engine.attach(player) }
    engine.connect(player, to: engine.mainMixerNode, format: voiceFormat)
  }

  private func startEngine() throws {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.channelCount > 0, format.sampleRate > 0 else { throw Problem(errorDescription: "No microphone is connected.") }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in self?.heard(buffer) }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      throw error
    }
  }

  // MARK: - Staying on

  private func observe() {
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
        CallSession.note("sound.changed", ["runs": self?.engine.isRunning ?? false])
      },
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
        guard let self else { return }
        let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
        self.lock.withLock { began ? self.interruption.began(at: Self.now) : self.interruption.mayBeOver() }
      },
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
        self?.lock.withLock { self?.interruption.mayBeOver() }
      },
    ]
  }

  private func tick() {
    guard lock.withLock({ isOpen }) else { return }
    noteSecond()
    let step = lock.withLock { interruption.step(at: Self.now) }
    if step == .giveUp { return giveUp("interrupted") }
    if step == .probe {
      let took = (try? AVAudioSession.sharedInstance().setActive(true)) != nil
      let lasted = lock.withLock { interruption.beganAt.map { Self.now - $0 } ?? 0 }
      CallSession.note("sound.asked_back", ["given": took, "after_s": Int(lasted)])
      guard took else { return }
      lock.withLock { interruption.ended() }
      restart("interruption")
    }
    guard !lock.withLock({ interruption.isOn }) else { return }
    let running = engine.isRunning
    switch lock.withLock({ watch.check(running: running, at: Self.now) }) {
    case .fine: break
    case .giveUp: giveUp("stopped")
    case .restart: restart(running ? "silent" : "stopped")
    }
  }

  private func giveUp(_ reason: String) {
    CallSession.note("problem.sound", ["reason": reason, "restarts": restarts])
    lock.withLock { isOpen = false }
    onGaveUp?()
  }

  private func restart(_ reason: String) {
    let began = Self.now
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    // The player stopped with the engine, and what it had queued won't finish.
    dropQueued()
    player.stop()
    connect()
    var fields: [String: Any] = ["reason": reason, "count": restarts + 1]
    do {
      try CallSession.shared.activate(call: cancelsEcho)
      try startEngine()
      fields["works"] = true
    } catch {
      fields["works"] = false
      fields["code"] = (error as NSError).code
    }
    restarts += 1
    fields["ms"] = Int((Self.now - began) * 1000)
    CallSession.note("sound.restarted", fields)
  }

  /// One line a second: whether sound came in and went out, for finding when a locked call went quiet.
  private func noteSecond() {
    let now = Self.now
    let line = lock.withLock { () -> [String: Any]? in
      guard now - second.at >= 1 else { return nil }
      defer { second = Second(at: now, lastBuffer: second.lastBuffer) }
      return [
        "buffers": second.buffers, "loud": second.loudest, "gap_ms": Int(max(second.longestGap, now - second.lastBuffer) * 1000), "queued_s": max(0, speakingUntil - now),
        "played_s": second.played, "muted": isMuted, "interrupted": interruption.isOn,
      ]
    }
    guard var line else { return }
    line["runs"] = engine.isRunning
    CallSession.note("sound.second", line)
  }

  // MARK: - Listening

  var muted: Bool {
    get { lock.withLock { isMuted } }
    set { lock.withLock { isMuted = newValue } }
  }

  /// Where the microphone goes for the phone's own speech recognition.
  func listen(into request: SFSpeechAudioBufferRecognitionRequest?) {
    lock.withLock { self.request = request }
  }

  private func heard(_ buffer: AVAudioPCMBuffer) {
    let level = Self.level(of: buffer)
    let now = Self.now
    let (request, isMuted, recording) = lock.withLock { () -> (SFSpeechAudioBufferRecognitionRequest?, Bool, AVAudioFile?) in
      watch.heardBuffer(at: now)
      second.buffers += 1
      second.loudest = max(second.loudest, self.isMuted ? 0 : level)
      second.longestGap = max(second.longestGap, now - second.lastBuffer)
      second.lastBuffer = now
      return (self.isMuted ? nil : self.request, self.isMuted, self.recording)
    }
    request?.append(buffer)
    let sound = isMuted ? nil : converted(buffer)
    if let sound { try? recording?.write(from: sound) }
    let ready = lock.withLock { () -> (Double, Data)? in
      if let sound, let samples = sound.int16ChannelData?[0] { waitingPCM.append(UnsafeBufferPointer(start: samples, count: Int(sound.frameLength))) }
      waitingPeak = max(waitingPeak, isMuted ? 0 : level)
      heardFrames += Double(buffer.frameLength) / buffer.format.sampleRate
      guard heardFrames >= 0.05 else { return nil }
      defer {
        waitingPCM = Data()
        waitingPeak = 0
        heardFrames = 0
      }
      return (waitingPeak, waitingPCM)
    }
    if let ready { onHeard?(ready.0, ready.1) }
  }
  private var heardFrames = 0.0

  /// Only the tap's thread uses the converter.
  private func converted(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    if converter?.inputFormat != buffer.format {
      converter = AVAudioConverter(from: buffer.format, to: heardFormat)
      // Voice processing gives several channels on some phones; the first is the one with your voice.
      converter?.channelMap = [0]
    }
    guard let converter else { return nil }
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * heardFormat.sampleRate / buffer.format.sampleRate) + 32
    guard let output = AVAudioPCMBuffer(pcmFormat: heardFormat, frameCapacity: capacity) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: output, error: &error) { _, status in
      // `noDataNow`, not the end: the converter keeps what it carries over to the next piece.
      status.pointee = given ? .noDataNow : .haveData
      defer { given = true }
      return given ? nil : buffer
    }
    return error == nil && output.frameLength > 0 ? output : nil
  }

  /// 0…1 from the loudness in dB: −50 and under is silence.
  private static func level(of buffer: AVAudioPCMBuffer) -> Double {
    guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
    var sum: Float = 0
    for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }
    let decibels = Double(20 * log10(max(sqrt(sum / Float(buffer.frameLength)), 0.000_01)))
    return min(max((decibels + 50) / 50, 0), 1)
  }

  // MARK: - Speaking

  var isSpeaking: Bool { lock.withLock { pending > 0 || Self.now < speakingUntil } }

  func play(_ buffer: AVAudioPCMBuffer) {
    guard let voice = asVoice(buffer) else { return }
    let duration = Double(voice.frameLength) / voiceFormat.sampleRate
    let (mine, ranDry) = lock.withLock { () -> (Int, Double) in
      // Sound that comes after the last ran out was heard as a hole.
      let dry = speakingUntil > 0 && speakingUntil < Self.now ? Self.now - speakingUntil : 0
      speakingUntil = max(speakingUntil, Self.now) + duration
      pending += 1
      second.played += duration
      return (generation, dry)
    }
    if ranDry > 0.05, ranDry < 5 { CallSession.note("sound.ran_dry", ["ms": Int(ranDry * 1000)]) }
    player.scheduleBuffer(voice, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      self?.lock.withLock { if self?.generation == mine { self?.pending -= 1 } }
    }
    // An engine that's stopped throws an Objective-C exception for this, which ends the app.
    if !player.isPlaying, engine.isRunning { player.play() }
  }

  /// 16-bit little-endian mono sound.
  func play(pcm16 data: Data, rate: Double) {
    let frames = AVAudioFrameCount(data.count / 2)
    guard frames > 0, rate > 0, let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: rate, channels: 1, interleaved: true),
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames), let samples = buffer.int16ChannelData?[0]
    else { return }
    buffer.frameLength = frames
    data.withUnsafeBytes { bytes in
      for index in 0..<Int(frames) { samples[index] = Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: index * 2, as: Int16.self)) }
    }
    play(buffer)
  }

  /// A whole clip, in any format iOS reads. `false` if it can't be read.
  func play(clip: Data, type: String) -> Bool {
    let file = FileManager.default.temporaryDirectory.appending(path: "voice-\(UUID().uuidString).\(type)")
    defer { try? FileManager.default.removeItem(at: file) }
    guard (try? clip.write(to: file)) != nil, let audio = try? AVAudioFile(forReading: file),
      let buffer = AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: AVAudioFrameCount(audio.length)),
      (try? audio.read(into: buffer)) != nil, buffer.frameLength > 0
    else { return false }
    play(buffer)
    return true
  }

  func stopSpeaking() {
    dropQueued()
    player.stop()
  }

  private func dropQueued() {
    lock.withLock {
      generation += 1
      pending = 0
      speakingUntil = 0
    }
  }

  private func asVoice(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    if buffer.format == voiceFormat { return buffer }
    guard let converter = AVAudioConverter(from: buffer.format, to: voiceFormat) else { return nil }
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * voiceFormat.sampleRate / buffer.format.sampleRate) + 1024
    guard let output = AVAudioPCMBuffer(pcmFormat: voiceFormat, frameCapacity: capacity) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: output, error: &error) { _, status in
      status.pointee = given ? .endOfStream : .haveData
      defer { given = true }
      return given ? nil : buffer
    }
    return error == nil && output.frameLength > 0 ? output : nil
  }

  // MARK: - Ending

  func close() {
    lock.withLock {
      isOpen = false
      request = nil
    }
    onHeard = nil
    onGaveUp = nil
    timer?.cancel()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    stopSpeaking()
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    // Closes the file, which is what makes it whole.
    lock.withLock { recording = nil }
    CallSession.note("sound.closed", ["restarts": restarts])
    CallSession.shared.deactivate()
  }
}
