import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// Recording left on, restored the way `UsualBotApp.init` does: before the app object exists, so
/// nothing that asks the app or its windows may run until the first frame.
@MainActor @Suite(.serialized) struct DiagnosticsLaunchTests {
    @Test func restoringAtLaunchStartsNoWatcherBeforeTheFirstFrame() throws {
        let suite = "UsualUITests.DiagnosticsLaunch.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: Diagnostics.recordKey)
        let root = FileManager.default.temporaryDirectory.appending(path: "DiagnosticsLaunch-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let before = Diagnostics.recorder
        Diagnostics.recorder = DiagnosticsRecorder(folder: root.appending(path: "Diagnostics"))
        defer {
            Diagnostics.setRecording(false, defaults: defaults)
            Diagnostics.recorder = before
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
}
