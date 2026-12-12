import AppKit
import Carbon.HIToolbox

/// Uses a second process because Carbon always rejects duplicates within the same process,
/// but accepts other apps' registrations unless exclusivity is requested.
@main
struct HotKeyCheck {
    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    @MainActor static func main() {
        do {
            try check()
        } catch {
            FileHandle.standardError.write(Data("\(error)\n".utf8))
            exit(EXIT_FAILURE)
        }
    }

    @MainActor private static func check() throws {
        _ = NSApplication.shared
        try checkHoldKey()
        let occupied = HotKey.Combo(
            keyCode: UInt32(kVK_F19), modifiers: UInt32(controlKey | optionKey | cmdKey | shiftKey), label: "F19")
        let alternate = HotKey.Combo(
            keyCode: UInt32(kVK_F20), modifiers: occupied.modifiers, label: "F20")

        if CommandLine.arguments.contains("--hold") {
            let key = HotKey([occupied]) {}
            guard key.combo != nil else { throw Failure(description: "Could not reserve the test shortcut.") }
            FileHandle.standardOutput.write(Data("ready\n".utf8))
            withExtendedLifetime(key) { RunLoop.main.run() }
            return
        }

        let holder = Process()
        let output = Pipe()
        holder.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
        holder.arguments = ["--hold"]
        holder.standardOutput = output
        try holder.run()
        output.fileHandleForWriting.closeFile()
        defer {
            if holder.isRunning { holder.terminate() }
            holder.waitUntilExit()
        }
        var ready = Data()
        while let byte = try output.fileHandleForReading.read(upToCount: 1), !byte.isEmpty {
            ready.append(byte)
            if byte == Data([10]) { break }
        }
        guard String(data: ready, encoding: .utf8) == "ready\n" else {
            throw Failure(description: "The shortcut holder did not become ready.")
        }

        let blocked = HotKey([occupied]) {}
        defer { blocked.unregister() }
        guard blocked.combo == nil else {
            throw Failure(description: "An occupied shortcut must be refused instead of shared with another app.")
        }
        let fallback = HotKey([occupied, alternate]) {}
        guard fallback.combo == alternate else { throw Failure(description: "Did not choose the available fallback.") }
        fallback.unregister()

        // A shortcut macOS keeps for itself, like ⌥Space for the previous input source: Carbon
        // registers it anyway, and macOS gets the presses.
        if let system = systemShortcut() {
            let refused = HotKey([system, alternate]) {}
            guard refused.combo == alternate else {
                throw Failure(description: "A shortcut macOS uses must be skipped for the next one.")
            }
            refused.unregister()
        }

        let replacement = HotKey([alternate]) {}
        guard replacement.combo == alternate else {
            throw Failure(description: "Unregister did not release the shortcut.")
        }
        replacement.unregister()

        // One name, not one per run: removing the domain leaves an empty file in
        // ~/Library/Preferences, so a new name each run piled them up there.
        let suite = "UsualBotShortcutCheck"
        guard let defaults = UserDefaults(suiteName: suite) else { throw Failure(description: "No test preferences.") }
        defaults.removePersistentDomain(forName: suite)
        defer {
            defaults.removePersistentDomain(forName: suite)
            let file = FileManager.default.homeDirectoryForCurrentUser
                .appending(path: "Library/Preferences/\(suite).plist")
            try? FileManager.default.removeItem(at: file)
        }
        let setup = QuickMessageShortcut(defaults: defaults, defaultCombos: [occupied, alternate])
        guard setup.label == alternate.label else { throw Failure(description: "Setup did not choose the fallback.") }
        setup.beginRecording()
        setup.disable()
        guard !setup.isRecording else { throw Failure(description: "Disable left the recorder listening for keys.") }
        setup.endRecording()
        guard !setup.isRecording, !setup.isEnabled, setup.label == nil else {
            throw Failure(description: "Disable must end recording without restoring the shortcut.")
        }
        setup.beginRecording()
        setup.restoreDefault()
        guard !setup.isRecording else {
            throw Failure(description: "Restore Default left the recorder listening for keys.")
        }
        setup.endRecording()
        guard !setup.isRecording, setup.isEnabled, setup.label == alternate.label else {
            throw Failure(description: "Restore Default must end recording and keep the accepted shortcut.")
        }
        setup.set(occupied)
        guard setup.label == alternate.label, setup.problem != nil else {
            throw Failure(description: "A refused change must keep the previous shortcut and explain why.")
        }
        setup.disable()
        let restored = QuickMessageShortcut(defaults: defaults, defaultCombos: [alternate])
        guard !restored.isEnabled, restored.label == nil else {
            throw Failure(description: "A disabled shortcut must stay disabled after relaunch.")
        }

        holder.terminate()
        holder.waitUntilExit()
        let released = HotKey([occupied]) {}
        defer { released.unregister() }
        guard released.combo == occupied else {
            throw Failure(description: "The other process did not release its shortcut.")
        }
        print("Global shortcut conflicts, fallback, release, recording, persistence and the push-to-talk key passed.")
    }

    /// Push-to-talk's key goes down and up with its own bit, not its twin's on the left, and only
    /// for its own key code.
    @MainActor private static func checkHoldKey() throws {
        let option: UInt64 = 0x8_0000
        let rightOption = HoldKey.Key.rightOption
        guard rightOption.isDown(keyCode: 61, flags: option | 0x40) == true,
            rightOption.isDown(keyCode: 61, flags: option | 0x20) == false,
            rightOption.isDown(keyCode: 61, flags: 0) == false,
            rightOption.isDown(keyCode: 58, flags: option | 0x20) == nil
        else { throw Failure(description: "Right Option must be told apart from Left Option.") }
        let command: UInt64 = 0x10_0000
        guard HoldKey.Key.rightCommand.isDown(keyCode: 54, flags: command | 0x10) == true,
            HoldKey.Key.rightCommand.isDown(keyCode: 54, flags: command | 0x08) == false
        else { throw Failure(description: "Right Command must be told apart from Left Command.") }
        guard HoldKey.Key.fn.isDown(keyCode: 63, flags: CGEventFlags.maskSecondaryFn.rawValue) == true,
            HoldKey.Key.fn.isDown(keyCode: 63, flags: 0) == false
        else { throw Failure(description: "Fn must go down and up.") }
    }

    /// One of the system's own shortcuts that's switched on, as Keyboard settings lists them, and
    /// that Carbon would still register: some it refuses itself.
    @MainActor private static func systemShortcut() -> HotKey.Combo? {
        var unmanaged: Unmanaged<CFArray>?
        guard CopySymbolicHotKeys(&unmanaged) == noErr,
            let keys = unmanaged?.takeRetainedValue() as? [[String: Any]]
        else { return nil }
        return keys.lazy.compactMap { key -> HotKey.Combo? in
            guard key[kHISymbolicHotKeyEnabled as String] as? Bool == true,
                let code = key[kHISymbolicHotKeyCode as String] as? Int,
                let modifiers = key[kHISymbolicHotKeyModifiers as String] as? Int, modifiers != 0
            else { return nil }
            return HotKey.Combo(keyCode: UInt32(code), modifiers: UInt32(modifiers), label: "system")
        }.first { combo in
            var ref: EventHotKeyRef?
            let status = RegisterEventHotKey(
                combo.keyCode, combo.modifiers, EventHotKeyID(signature: 0x5573_4243, id: 1),
                GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &ref)
            if let ref { UnregisterEventHotKey(ref) }
            return status == noErr
        }
    }
}
