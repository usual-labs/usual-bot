import AVFoundation
import HermesKit
import Speech
import os

#if os(iOS)
    import UIKit
#endif

/// A call's audio: one engine for the microphone and the agent's voice, so the system's echo
/// cancellation keeps the agent from hearing itself. Lives off the main actor: the microphone
/// tap and playback callbacks run on audio threads.
final class CallAudio: @unchecked Sendable {
    struct Problem: Error {
        let message: String
    }

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    /// Speeds the gateway's voice; pitch stays 0. On-device speech already has Speed in the utterance.
    private let timePitch = AVAudioUnitTimePitch()
    /// What the agent's voice plays in; synthesizer buffers are converted to it.
    private let voiceFormat = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    /// Where the microphone goes as 16 kHz 16-bit PCM, for the gateway; `nil` while nothing takes it.
    private var pcmSink: (@Sendable (Data) -> Void)?
    private var pcmConverter: AVAudioConverter?
    private let pcmFormat = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!
    /// The call's own switch (`CallMicrophone`), read for every buffer.
    private let mute: MuteSwitch
    private var pending = 0
    /// When the queued voice ends, from buffer length ÷ rate. Tests read this with an injected clock.
    private var speakingUntil: TimeInterval = 0
    /// Last rate applied, so a Speed change can rescale what's still to play.
    private var appliedRate: Float = 1
    /// Gateway calls follow `CallSettings.speed`; on-device leaves the node at 1.
    private var followsSavedSpeed = false
    private var latestDecibels = NoiseFloor.silence
    /// Bumps when playback is cut short, so callbacks of dropped buffers count for nothing.
    private var generation = 0
    private var watch = MicWatch(at: CallAudio.now)
    private var observers: [NSObjectProtocol] = []
    /// iPhone: a phone call or Siri has the audio. Restarts wait until a probe takes the session back.
    private var interruption = CallInterruption()
    #if DEBUG
        /// Tests set this. `true` means the session activated, so the interruption is over.
        var activateForTesting: (() -> Bool)?
        /// Tests move this clock. Production uses `Self.now`.
        var interruptionNow: (() -> TimeInterval)?
    #endif
    /// Injected in tests; production uses `Self.now`.
    private var clock: () -> TimeInterval = { CallAudio.now }

    /// Whether the system's echo cancellation is on, so you can speak over the agent.
    let cancelsEcho: Bool
    #if DEBUG
        /// A sound file in place of the microphone (`CallFeed`).
        private var feed: CallFeed.Player?
        /// Tests attach the graph without starting the engine, and end speech by the clock.
        private var silentPlayback = false
        /// `init(testing:)`: the interruption probe must not touch Core Audio.
        private var testingWithoutHardware = false
    #endif

    /// With `cancellingEcho`, what the speakers play is taken out of what the microphone hears.
    /// It can fail to start on a Mac (error -10875, depending on the audio devices); the caller
    /// then tries again without it.
    init(cancellingEcho: Bool, mute: MuteSwitch) throws {
        self.mute = mute
        try Self.activateSession(cancellingEcho: cancellingEcho)
        let input = engine.inputNode
        if cancellingEcho { try input.setVoiceProcessingEnabled(true) }
        cancelsEcho = cancellingEcho
        connectPlayback()
        try startEngine()
        observeStops()
        traceInput("start")
    }

    /// The microphone as the call hears it, for the trace: its kind, never its name.
    private func traceInput(_ event: String) {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        Trace.event(
            "call.audio",
            Trace.fields(
                "event=\(event)", "input=\(CallInput.kind)", "echo=\(cancelsEcho ? "on" : "off")",
                "agc=\(input.isVoiceProcessingAGCEnabled ? "on" : "off")", "channels=\(format.channelCount)",
                "rate=\(Int(format.sampleRate))", "format=\(format.commonFormat.rawValue)"))
    }

    #if DEBUG
        /// Audio that hears only what a test hands `heard`, and plays nothing.
        init(testing mute: MuteSwitch) {
            self.mute = mute
            cancelsEcho = false
            testingWithoutHardware = true
        }

        /// Playback graph for tests: attaches the player without the microphone, speakers, or
        /// starting the engine. Speed stays off until `followSavedSpeed()`, as after `CallAudio.start`.
        init(testingPlayback mute: MuteSwitch, now: @escaping () -> TimeInterval = { CallAudio.now }) {
            self.mute = mute
            cancelsEcho = false
            self.clock = now
            silentPlayback = true
            connectPlayback()
        }

        /// The same graph, rendering by hand so player callbacks can run with no output device.
        init(testingManual mute: MuteSwitch, now: @escaping () -> TimeInterval = { CallAudio.now }) throws {
            self.mute = mute
            cancelsEcho = false
            self.clock = now
            connectPlayback()
            try engine.enableManualRenderingMode(.offline, format: voiceFormat, maximumFrameCount: 4096)
            try engine.start()
        }

        /// The time-pitch node's rate: the saved Speed on a gateway graph.
        var playbackRate: Float { timePitch.rate }

        /// Whether the time-pitch unit is skipped, as at 1×.
        var timePitchBypassed: Bool { timePitch.bypass }

        /// Whether a time-pitch node sits between the player and the output.
        var hasTimePitch: Bool { engine.attachedNodes.contains(timePitch) }

        /// Buffers still waiting for the player's callback.
        var pendingPlayback: Int { lock.withLock { pending } }

        /// When the clock says queued speech ends.
        var speakingEndsAt: TimeInterval { lock.withLock { speakingUntil } }

        /// Renders one slice of manual playback. `false` when the engine has nothing to give.
        func renderPlayback(frames: AVAudioFrameCount = 4096) -> Bool {
            guard let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: frames)
            else { return false }
            do {
                let status = try engine.renderOffline(frames, to: buffer)
                return status == .success
            } catch {
                return false
            }
        }

        /// Rebuilds the playback connections, as a restart after the engine stops would.
        func rebuildPlayback() {
            connectPlayback()
        }

        /// The call hears `feed`'s clip instead of the microphone, and what it plays goes to its
        /// file instead of the speakers. Never touches the microphone.
        init(feed: CallFeed, mute: MuteSwitch) throws {
            self.mute = mute
            cancelsEcho = false
            connectPlayback()
            engine.mainMixerNode.outputVolume = 0
            let player = try CallFeed.Player(feed, playback: self.player, recordedFrom: timePitch, format: voiceFormat)
            engine.prepare()
            try engine.start()
            self.feed = player
            player.start { [weak self] buffer in self?.heard(buffer) }
            Trace.event("call.audio", "echo=off feed=yes rate=\(Int(player.sampleRate))")
        }
    #endif

    private static func activateSession(cancellingEcho: Bool) throws {
        #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(
                .playAndRecord, mode: cancellingEcho ? .voiceChat : .default,
                options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
        #endif
    }

    /// Taps the microphone in its current format and starts the engine.
    private func startEngine() throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else {
            throw Problem(message: String(localized: "No microphone is connected."))
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            self?.heard(buffer)
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            throw error
        }
    }

    // MARK: Staying on

    /// For the log only: what stopped the engine. The watch restarts it whatever the reason.
    private func observeStops() {
        let center = NotificationCenter.default
        observers.append(
            center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { _ in
                Self.log.notice("Call audio configuration changed")
                Trace.event("call.audio", "event=change input=\(CallInput.kind)")
            })
        #if os(iOS)
            observers.append(
                center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) {
                    [weak self] note in
                    let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                    let reason = note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt
                    Self.log.notice(
                        "Call audio interrupted: type \(type ?? 99), reason \(reason ?? 99)")
                    self?.noteInterruption(type)
                })
            observers.append(
                center.addObserver(
                    forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil
                ) { [weak self] _ in
                    self?.lock.withLock { self?.interruption.becameActive() }
                })
            observers.append(
                center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { note in
                    let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
                    Self.log.notice("Call audio route changed: reason \(reason ?? 99)")
                    Trace.event("call.audio", "event=route input=\(CallInput.kind) reason=\(reason ?? 99)")
                })
        #endif
    }

    /// Starts the microphone again if it stopped. `false` once that keeps failing and the call
    /// should end. Called on the call's loop, a few times a second.
    func keepListening() -> Bool {
        applyRate()
        // Siri or a phone call: don't spend the restarts. Probe until the session can be taken
        // back; Apple may never send the ended notification.
        switch probeInterruption() {
        case .giveUp:
            Self.log.error("Call audio stayed interrupted")
            return false
        case .listening:
            break
        case .probe:
            break
        }
        if lock.withLock({ interruption.interrupted }) { return true }
        #if DEBUG
            if testingWithoutHardware { return true }
        #endif
        let running = engine.isRunning
        let action = lock.withLock { watch.check(running: running, at: Self.now) }
        switch action {
        case .fine:
            return true
        case .giveUp:
            Self.log.error("Call audio stopped and couldn't start again")
            return false
        case .restart:
            Self.log.notice(
                "Call audio stopped (engine \(running ? "running" : "stopped", privacy: .public)); starting it again")
            do {
                try restart()
                #if DEBUG
                    if feed == nil { traceInput("restart") }
                #else
                    traceInput("restart")
                #endif
            } catch {
                Self.log.error("Call audio didn't start again: \(error.localizedDescription, privacy: .public)")
            }
            return true
        }
    }

    /// iPhone: began holds the watch. Ended is a hint; the probe is what decides.
    private func noteInterruption(_ type: UInt?) {
        #if os(iOS)
            if type == AVAudioSession.InterruptionType.began.rawValue {
                let now = interruptionClock()
                lock.withLock { interruption.began(at: now) }
                Diagnostics.note("call.interrupt", "state=began")
            } else if type == AVAudioSession.InterruptionType.ended.rawValue {
                lock.withLock { interruption.becameActive() }
                Diagnostics.note("call.interrupt", "state=ended")
            }
        #endif
    }

    private func interruptionClock() -> TimeInterval {
        #if DEBUG
            if let interruptionNow { return interruptionNow() }
        #endif
        return clock()
    }

    /// While interrupted, probe on the 5-second clock. Success clears it and the next lines
    /// start the engine again. Refusal after 10 minutes ends the call.
    private func probeInterruption() -> CallInterruption.Step {
        let now = interruptionClock()
        let step = lock.withLock { interruption.step(at: now) }
        guard step == .probe else { return step }
        let activated = activateSession()
        Diagnostics.note("call.probe", "result=\(activated ? "ok" : "fail")")
        let after = lock.withLock { interruption.probed(activated: activated) }
        if activated {
            #if DEBUG
                if !testingWithoutHardware { try? restart() }
            #else
                try? restart()
            #endif
        }
        return activated ? after : .listening
    }

    private func activateSession() -> Bool {
        #if DEBUG
            if let activateForTesting { return activateForTesting() }
        #endif
        #if os(iOS)
            do {
                try AVAudioSession.sharedInstance().setActive(true)
                return true
            } catch {
                return false
            }
        #else
            return true
        #endif
    }

    #if DEBUG
        /// Tests mark an interruption without a real phone call.
        func interruptForTesting(at time: TimeInterval) {
            lock.withLock { interruption.began(at: time) }
        }

        var interruptedForTesting: Bool { lock.withLock { interruption.interrupted } }
    #endif

    private func restart() throws {
        #if DEBUG
            if feed != nil {
                connectPlayback()
                return try engine.start()
            }
        #endif
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        // The player stopped with the engine, and its queued buffers won't finish.
        lock.withLock {
            generation += 1
            pending = 0
            speakingUntil = 0
        }
        player.stop()
        timePitch.reset()
        connectPlayback()
        try Self.activateSession(cancellingEcho: cancelsEcho)
        try startEngine()
    }

    /// Player → time-pitch → mixer, at the voice format. Safe to call again after a stop.
    private func connectPlayback() {
        if !engine.attachedNodes.contains(player) { engine.attach(player) }
        if !engine.attachedNodes.contains(timePitch) { engine.attach(timePitch) }
        engine.connect(player, to: timePitch, format: voiceFormat)
        engine.connect(timePitch, to: engine.mainMixerNode, format: voiceFormat)
        timePitch.pitch = 0
        applyRate()
    }

    /// Gateway calls: Speed is the node's rate, pitch unchanged. A change applies at once.
    func followSavedSpeed() {
        followsSavedSpeed = true
        applyRate()
    }

    private func applyRate() {
        let rate = followsSavedSpeed ? Float(CallSettings.speed) : 1
        lock.withLock {
            if appliedRate > 0, rate != appliedRate, speakingUntil > clock() {
                speakingUntil = clock() + (speakingUntil - clock()) * Double(appliedRate) / Double(rate)
            }
            appliedRate = rate
        }
        timePitch.rate = rate
        timePitch.pitch = 0
        // At 1× the unit would still add delay and change the sound.
        timePitch.bypass = rate == 1
    }

    /// Seconds a buffer of `frames` at `sampleRate` lasts at `rate`.
    static func spokenDuration(frames: AVAudioFrameCount, sampleRate: Double, rate: Float) -> TimeInterval {
        guard sampleRate > 0, rate > 0 else { return 0 }
        return Double(frames) / sampleRate / Double(rate)
    }

    /// Why a call ended when `keepListening()` gave up.
    static var stopped: String {
        String(
            localized:
                "The microphone stopped. End any other call using it, then call again."
        )
    }

    private static var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    private static let log = Logger(subsystem: "UsualBot", category: "call")

    /// Echo cancellation when it starts, otherwise without; muted while `mute` is on, from the
    /// first buffer. Slow: on `CallAudioQueue` (`CallMicrophone`), not the main thread.
    static func start(mute: MuteSwitch) throws -> CallAudio {
        RealHardware.reach("microphone (CallAudio.start)")
        #if DEBUG
            if let feed = CallFeed.current { return try CallAudio(feed: feed, mute: mute) }
        #endif
        do {
            return try CallAudio(cancellingEcho: true, mute: mute)
        } catch {
            return try CallAudio(cancellingEcho: false, mute: mute)
        }
    }

    // MARK: Listening

    /// Where the microphone's audio goes; `nil` while nothing listens.
    func listen(into request: SFSpeechAudioBufferRecognitionRequest?) {
        lock.withLock { self.request = request }
    }

    /// Where the microphone's audio goes as 16 kHz mono 16-bit PCM; `nil` stops it.
    func listen(pcm sink: (@Sendable (Data) -> Void)?) {
        lock.withLock { pcmSink = sink }
    }

    /// The microphone's loudness, 0…1, for the dots.
    var level: Double { Self.level(decibels: decibels) }

    /// The microphone's loudness in dB, `NoiseFloor.silence` while muted.
    var decibels: Double { lock.withLock { latestDecibels } }

    /// One buffer from the microphone (or the feed): its loudness, then on to whatever listens,
    /// unless muted. Internal for tests.
    func heard(_ buffer: AVAudioPCMBuffer) {
        let decibels = Self.decibels(of: buffer)
        let muted = mute.isOn
        let (request, sink) = lock.withLock {
            () -> (SFSpeechAudioBufferRecognitionRequest?, (@Sendable (Data) -> Void)?) in
            latestDecibels = muted ? NoiseFloor.silence : decibels
            watch.heardBuffer(at: Self.now)
            return muted ? (nil, nil) : (self.request, pcmSink)
        }
        request?.append(buffer)
        guard let sink else { return }
        // Only the tap's thread touches the converter.
        if pcmConverter?.inputFormat != buffer.format {
            pcmConverter = AVAudioConverter(from: buffer.format, to: pcmFormat)
        }
        guard let pcmConverter, let converted = GatewayRecording.convert(buffer, with: pcmConverter, to: pcmFormat)
        else { return }
        sink(GatewayRecording.pcm16(converted))
    }

    // MARK: Speaking

    /// Buffers of the agent's voice still to play. A scheduled buffer lasts its length ÷ rate.
    var isSpeaking: Bool {
        lock.withLock { pending > 0 || clock() < speakingUntil }
    }

    /// Queues a piece of the agent's voice.
    func play(_ buffer: AVAudioPCMBuffer) {
        guard let converted = convert(buffer) else { return }
        applyRate()
        let duration = Self.spokenDuration(
            frames: converted.frameLength, sampleRate: converted.format.sampleRate, rate: timePitch.rate)
        let generation = lock.withLock { () -> Int in
            let start = max(speakingUntil, clock())
            speakingUntil = start + duration
            pending += 1
            return self.generation
        }
        #if DEBUG
            // Tests never start the engine: the clock above is when speech ends.
            if silentPlayback {
                lock.withLock { pending -= 1 }
                return
            }
        #endif
        // Offline rendering never plays back to a device, so tests wait for `.dataRendered`.
        #if DEBUG
            let played: AVAudioPlayerNodeCompletionCallbackType =
                engine.isInManualRenderingMode ? .dataRendered : .dataPlayedBack
        #else
            let played = AVAudioPlayerNodeCompletionCallbackType.dataPlayedBack
        #endif
        player.scheduleBuffer(converted, completionCallbackType: played) { [weak self] _ in
            self?.lock.withLock { if self?.generation == generation { self?.pending -= 1 } }
        }
        if !player.isPlaying { player.play() }
    }

    /// Queues the gateway's voice: 16-bit little-endian mono PCM at `sampleRate`.
    func play(pcm16 data: Data, sampleRate: Double) {
        let frames = AVAudioFrameCount(data.count / 2)
        guard frames > 0,
            let format = AVAudioFormat(
                commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true),
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
            let samples = buffer.int16ChannelData?[0]
        else { return }
        buffer.frameLength = frames
        data.withUnsafeBytes { bytes in
            for index in 0..<Int(frames) {
                samples[index] = Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: index * 2, as: Int16.self))
            }
        }
        play(buffer)
    }

    /// Queues a whole clip of the gateway's voice, in any format AVFoundation reads. `false` if it
    /// can't be read.
    func play(clip audio: Data, fileExtension: String) -> Bool {
        let url = FileManager.default.temporaryDirectory.appending(path: "call-\(UUID().uuidString).\(fileExtension)")
        defer { try? FileManager.default.removeItem(at: url) }
        guard (try? audio.write(to: url)) != nil, let file = try? AVAudioFile(forReading: url),
            let buffer = AVAudioPCMBuffer(
                pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
            (try? file.read(into: buffer)) != nil, buffer.frameLength > 0
        else { return false }
        play(buffer)
        return true
    }

    /// Cuts the agent off: drops everything queued.
    func stopSpeaking() {
        lock.withLock {
            generation += 1
            pending = 0
            speakingUntil = 0
        }
        player.stop()
        timePitch.reset()
    }

    /// Slow: on `CallAudioQueue` (`CallMicrophone`), not the main thread.
    func shutdown() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        stopSpeaking()
        listen(into: nil)
        listen(pcm: nil)
        #if DEBUG
            if let feed {
                feed.stop()
                engine.stop()
                return
            }
        #endif
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        CallAudioSession.deactivate()
    }

    private func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        if buffer.format == voiceFormat { return buffer }
        guard let converter = AVAudioConverter(from: buffer.format, to: voiceFormat) else { return nil }
        let ratio = voiceFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1024
        guard let output = AVAudioPCMBuffer(pcmFormat: voiceFormat, frameCapacity: capacity) else { return nil }
        // The input block runs inside `convert`, on this thread, before it returns.
        nonisolated(unsafe) var supplied = false
        nonisolated(unsafe) let input = buffer
        var error: NSError?
        converter.convert(to: output, error: &error) { _, status in
            if supplied {
                status.pointee = .endOfStream
                return nil
            }
            supplied = true
            status.pointee = .haveData
            return input
        }
        return error == nil && output.frameLength > 0 ? output : nil
    }

    /// Loudness of one buffer: the RMS of its first channel in dB, `NoiseFloor.silence` at the least.
    static func decibels(of buffer: AVAudioPCMBuffer) -> Double {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return NoiseFloor.silence }
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for index in 0..<count { sum += samples[index] * samples[index] }
        return Double(20 * log10(max(sqrt(sum / Float(count)), 0.000_01)))
    }

    /// The dots' height for a loudness, 0…1: −50 dB and under is flat.
    static func level(decibels: Double) -> Double {
        min(max((decibels + 50) / 50, 0), 1)
    }
}
