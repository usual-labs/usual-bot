import ApplicationServices
import CoreGraphics
import Foundation
import HelperCore
import WidgetKit

/// The app's helper. It does what a line asks and answers in one, and ends when the app does: its
/// standard input closes then, however the app went.
@MainActor
final class Helper {
    /// The app that started it, whose windows never count as "in front".
    private let app = getppid()
    private var tap: KeyTap?
    private lazy var speech = MacSpeech { [weak self] in self?.say($0) }
    /// One for each page that speaks.
    private var voices: [Int: MacVoice] = [:]

    func start() {
        var ready = Reply(event: "ready")
        ready.accessibility = AXIsProcessTrusted()
        ready.inputMonitoring = CGPreflightListenEventAccess()
        ready.hears = MacSpeech.hears
        say(ready)
        let input = FileHandle.standardInput
        Thread.detachNewThread {
            var buffer = LineBuffer()
            while true {
                let data = input.availableData
                if data.isEmpty { exit(0) }
                for line in buffer.add(data) {
                    guard let request = Request.parse(line) else { continue }
                    Task { @MainActor in helper.take(request) }
                }
            }
        }
    }

    private func take(_ request: Request) {
        if takeSpeech(request) { return }
        let start = ContinuousClock.now
        // The ones that wait for a person: answered when they have.
        if request.action == "unlock" || request.action == "askSpeech" {
            Task {
                var reply =
                    request.action == "unlock"
                    ? Reply(ok: await Owner.isHere(request.reason ?? "")) : await MacSpeech.ask()
                reply.id = request.id
                say(reply)
            }
            return
        }
        var reply = answer(request)
        reply.id = request.id
        let took = (ContinuousClock.now - start).components
        reply.milliseconds = Int(took.seconds * 1000 + took.attoseconds / 1_000_000_000_000_000)
        say(reply)
    }

    /// What's told, not asked: sound comes many times a second, and answers with words or a voice.
    private func takeSpeech(_ request: Request) -> Bool {
        switch request.action {
        case "sound":
            if let token = request.token, let pcm = request.pcm { speech.sound(token, pcm) }
        case "finishHearing":
            if let token = request.token { speech.finishHearing(token) }
        case "stopHearing":
            if let token = request.token { speech.stopHearing(token) }
        case "say":
            guard let token = request.token, let speaker = request.speaker else { break }
            let voice = voices[speaker] ?? MacVoice { [weak self] in self?.say($0) }
            voices[speaker] = voice
            voice.say(request, token: token)
        case "hush":
            if let speaker = request.speaker { voices.removeValue(forKey: speaker)?.stop() }
        default:
            return false
        }
        return true
    }

    private func answer(_ request: Request) -> Reply {
        switch request.action {
        case "speechLists":
            return MacSpeech.lists()
        case "speechStatus":
            return MacSpeech.status()
        case "hear":
            guard let token = request.token else { return Reply(ok: false, why: "unknown") }
            return speech.hear(token, language: request.language, onDevice: request.onDevice ?? true)
        case "status":
            return status()
        case "ask":
            return ask(request.permission)
        case "watchKey":
            return watch(request.key)
        case "stopKey":
            tap?.stop()
            tap = nil
            return Reply(ok: true)
        case "optionSpace":
            var reply = Reply(ok: true)
            reply.optionSpaceTaken = OtherApps.optionSpaceIsTaken()
            return reply
        case "front":
            guard let front = OtherApps.front(excluding: app) else { return Reply(ok: false, why: "nothing") }
            return reply(front)
        case "selectedText":
            guard AXIsProcessTrusted() else { return Reply(ok: false, why: "permission") }
            guard let front = OtherApps.front(excluding: app) else { return Reply(ok: false, why: "nothing") }
            var found = reply(front)
            found.text = OtherApps.selectedText(in: front.pid)
            if found.text == nil {
                found.ok = false
                found.why = "nothing"
            }
            return found
        case "owner":
            var reply = Reply(ok: true)
            reply.canAsk = Owner.canAsk
            reply.touchID = Owner.hasTouchID
            return reply
        case "sharedFolder":
            // Only macOS makes this folder: it refuses an app that tries, and makes it for one signed with the group.
            guard let group = request.group,
                let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
                FileManager.default.fileExists(atPath: folder.path)
            else { return Reply(ok: false, why: "refused") }
            return Reply(ok: true)
        case "memory":
            var reply = Reply(ok: true)
            reply.memory = (request.pids ?? []).map(footprint)
            return reply
        case "reloadWidgets":
            WidgetCenter.shared.reloadAllTimelines()
            return Reply(ok: true)
        default:
            return Reply(ok: false, why: "unknown")
        }
    }

    private func reply(_ front: FrontWindow) -> Reply {
        var reply = Reply(ok: true)
        reply.app = front.app
        reply.pid = front.pid
        reply.window = front.window
        return reply
    }

    private func status() -> Reply {
        var reply = Reply(ok: true)
        reply.accessibility = AXIsProcessTrusted()
        reply.inputMonitoring = CGPreflightListenEventAccess()
        return reply
    }

    /// Only when the person starts using the part that needs it: macOS asks once.
    private func ask(_ permission: String?) -> Reply {
        switch permission {
        case "accessibility":
            // `kAXTrustedCheckOptionPrompt`'s value; the constant is a global `var`, which Swift 6 won't read.
            _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        case "inputMonitoring":
            _ = CGRequestListenEventAccess()
        default:
            return Reply(ok: false, why: "unknown")
        }
        return status()
    }

    private func watch(_ name: String?) -> Reply {
        tap?.stop()
        tap = nil
        guard let key = name.flatMap(HeldKey.Key.init(rawValue:)) else { return Reply(ok: false, why: "unknown") }
        guard CGPreflightListenEventAccess() else { return Reply(ok: false, why: "permission") }
        tap = KeyTap(key) { [weak self] step, secure in
            var event = Reply(event: "key")
            event.step = step.rawValue
            if secure { event.secure = true }
            self?.say(event)
        }
        return tap == nil ? Reply(ok: false, why: "refused") : Reply(ok: true)
    }

    private func say(_ reply: Reply) {
        FileHandle.standardOutput.write(Data((reply.line + "\n").utf8))
    }
}

// The app may be gone when a line is written; the closed input ends the helper just after.
signal(SIGPIPE, SIG_IGN)
if CommandLine.arguments.dropFirst().first == "photos" {
    Photos.run(Array(CommandLine.arguments.dropFirst(2)))
}
let helper = Helper()
helper.start()
RunLoop.main.run()
