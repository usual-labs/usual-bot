import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

#if os(macOS)
    import AppKit
#endif

/// Recording left on, restored the way `UsualBotApp.init` does: before the app object exists, so
/// nothing that asks the app or its windows may run until the first frame.
@MainActor @Suite(.serialized) struct DiagnosticsLaunchTests {
    init() {
        #if os(macOS)
            // Past the first frame the watchers ask the app whether it's active: run alone, these
            // tests are the first to need it.
            _ = NSApplication.shared
        #endif
    }

    @Test func restoringAtLaunchStartsNoWatcherBeforeTheFirstFrame() throws {
        let suite = "UsualUITests.DiagnosticsLaunch.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: Diagnostics.recordKey)
        let root = FileManager.default.temporaryDirectory.appending(path: "DiagnosticsLaunch-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: root.appending(path: "Diagnostics"))
        let crashBefore = CrashReports.store
        CrashReports.store = CrashReportStore(folder: root.appending(path: "Crash Reports"))
        defer {
            Diagnostics.setRecording(false, defaults: defaults)
            Diagnostics.recorder = before
            CrashReports.store = crashBefore
        }

        DiagnosticsUI.start(model: AppModel.demo(), defaults: defaults)
        #expect(Diagnostics.isRecording)
        #expect(!DiagnosticsUI.appReady)
        #expect(!FrameWatch.shared.isOn, "the frame watch, input and active state wait for the first frame")
        #expect(defaults.bool(forKey: Diagnostics.startingKey))

        DiagnosticsUI.launched(defaults: defaults)
        #expect(DiagnosticsUI.appReady)
        #expect(FrameWatch.shared.isOn)
        #expect(defaults.object(forKey: Diagnostics.startingKey) == nil, "the launch finished starting")
    }

    /// An iPhone launched in the background before its first unlock reads every preference as
    /// unset: recording waits for the unlock, and nothing reads or writes the switch until then.
    @Test func aLaunchThatCantReadItsPreferencesWaitsForTheUnlock() throws {
        let suite = "UsualUITests.DiagnosticsLocked.\(UUID().uuidString)"
        let defaults = try #require(WatchedDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: Diagnostics.recordKey)
        defaults.touched = []
        let root = FileManager.default.temporaryDirectory.appending(path: "DiagnosticsLocked-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: root.appending(path: "Diagnostics"))
        let crashBefore = CrashReports.store
        CrashReports.store = CrashReportStore(folder: root.appending(path: "Crash Reports"))
        defer {
            Diagnostics.setRecording(false, defaults: defaults)
            Diagnostics.recorder = before
            CrashReports.store = crashBefore
        }
        let center = NotificationCenter()

        DiagnosticsUI.start(model: AppModel.demo(), defaults: defaults, readable: false, center: center)
        DiagnosticsUI.launched(defaults: defaults)
        #expect(!Diagnostics.isRecording)
        let keys = [Diagnostics.recordKey, Diagnostics.startingKey, Diagnostics.turnedOffKey]
        #expect(defaults.touched.filter(keys.contains).isEmpty, "nothing read or written while locked")

        center.post(name: ProtectedPreferences.becameReadable, object: nil)
        #expect(Diagnostics.isRecording)
        #expect(defaults.bool(forKey: Diagnostics.recordKey))
        #expect(defaults.object(forKey: Diagnostics.turnedOffKey) == nil)
        #expect(defaults.object(forKey: Diagnostics.startingKey) == nil, "the launch had already finished starting")

        // Once only.
        Diagnostics.setRecording(false, defaults: defaults)
        center.post(name: ProtectedPreferences.becameReadable, object: nil)
        #expect(!Diagnostics.isRecording)
    }
}

/// `UserDefaults` that notes each key read or written.
private final class WatchedDefaults: UserDefaults, @unchecked Sendable {
    var touched: [String] = []

    override func object(forKey key: String) -> Any? {
        touched.append(key)
        return super.object(forKey: key)
    }

    override func bool(forKey key: String) -> Bool {
        touched.append(key)
        return super.bool(forKey: key)
    }

    override func set(_ value: Any?, forKey key: String) {
        touched.append(key)
        super.set(value, forKey: key)
    }

    override func set(_ value: Bool, forKey key: String) {
        touched.append(key)
        super.set(value, forKey: key)
    }

    override func removeObject(forKey key: String) {
        touched.append(key)
        super.removeObject(forKey: key)
    }
}
