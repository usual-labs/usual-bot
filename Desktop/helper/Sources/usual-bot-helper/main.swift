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

    func start() {
        var ready = Reply(event: "ready")
        ready.accessibility = AXIsProcessTrusted()
        ready.inputMonitoring = CGPreflightListenEventAccess()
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
        let start = ContinuousClock.now
        // The one that waits for a person: answered when they have.
        if request.action == "unlock" {
            Task {
                var reply = Reply(ok: await Owner.isHere(request.reason ?? ""))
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

    private func answer(_ request: Request) -> Reply {
        switch request.action {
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
let helper = Helper()
helper.start()
RunLoop.main.run()
