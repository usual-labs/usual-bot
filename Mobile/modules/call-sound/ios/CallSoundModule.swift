import AVFoundation
import ExpoModulesCore

/// What `index.ts` calls. One call or dictation has the sound at a time.
public final class CallSoundModule: Module, @unchecked Sendable {
  private let queue = DispatchQueue(label: "usualbot.call.sound", qos: .userInitiated)
  private let speech = PhoneSpeech()
  private var sound: CallSound?

  public func definition() -> ModuleDefinition {
    Name("CallSound")
    Events("onHeard", "onGaveUp", "onWords")

    OnCreate { [weak self] in
      guard let self else { return }
      self.speech.onWords = { [weak self] token, words, ended, closes, error in
        self?.sendEvent(
          "onWords",
          ["token": token, "words": words, "ended": ended, "closes": closes, "domain": error?.domain as Any, "code": error?.code as Any])
      }
    }
    OnDestroy { self.sound?.close() }

    AsyncFunction("askMicrophone") { () async -> Bool in
      let given = await AVAudioApplication.requestRecordPermission()
      CallSession.note("sound.permission", ["given": given])
      return given
    }

    AsyncFunction("askSpeech") { () async -> Bool in
      let given = await PhoneSpeech.ask()
      CallSession.note("sound.speech_permission", ["given": given])
      return given
    }

    AsyncFunction("open") { [weak self] (cancellingEcho: Bool, recording: Bool) throws -> [String: Any] in
      guard let self else { return [:] }
      // One nobody closed was dropped, a tap that began as a voice note: so is what it recorded.
      if let left = self.sound?.recordingFile { try? FileManager.default.removeItem(at: left) }
      self.sound?.close()
      let opened = try CallSound.open(cancellingEcho: cancellingEcho, recording: recording)
      opened.onHeard = { [weak self] level, pcm in
        self?.sendEvent("onHeard", ["level": level, "pcm": pcm.base64EncodedString()])
      }
      opened.onGaveUp = { [weak self] in self?.sendEvent("onGaveUp") }
      self.sound = opened
      return ["cancelsEcho": opened.cancelsEcho]
    }.runOnQueue(queue)

    // The recording's place, when there was one.
    AsyncFunction("close") { () -> String? in
      let file = self.sound?.recordingFile
      self.speech.stopHearing(self.sound)
      self.speech.stopSaying()
      self.sound?.close()
      self.sound = nil
      return file?.absoluteString
    }.runOnQueue(queue)

    Function("setMuted") { (muted: Bool) in self.sound?.muted = muted }
    Function("isSpeaking") { () -> Bool in self.sound?.isSpeaking ?? false }
    Function("playPCM16") { (pcm: Data, rate: Double) in self.sound?.play(pcm16: pcm, rate: rate) }
    Function("stopSpeaking") {
      self.speech.stopSaying()
      self.sound?.stopSpeaking()
    }
    AsyncFunction("playClip") { (clip: Data, type: String) -> Bool in self.sound?.play(clip: clip, type: type) ?? false }

    Function("hear") { (language: String, onDevice: Bool, token: Int) -> Bool in
      guard let sound = self.sound else { return false }
      return self.speech.hear(sound, language: language, onDevice: onDevice, token: token)
    }
    Function("stopHearing") { self.speech.stopHearing(self.sound) }
    Function("finishHearing") { self.speech.finishHearing(self.sound) }
    AsyncFunction("say") { (text: String, language: String, speed: Double, voice: String?) async -> Bool in
      guard let sound = self.sound else { return false }
      return await self.speech.say(text, language: language, speed: speed, voice: voice, through: sound)
    }

    // For a call whose sound a web page has (GPT-Live): the session is the app's either way.
    AsyncFunction("openSession") { try CallSession.shared.activate(call: true) }.runOnQueue(queue)
    AsyncFunction("closeSession") { CallSession.shared.deactivate() }.runOnQueue(queue)
  }
}
