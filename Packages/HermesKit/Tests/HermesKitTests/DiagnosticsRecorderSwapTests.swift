import Foundation
import Testing
import os

@testable import HermesKit

/// Tests replace `Diagnostics.recorder` while other tests' `Trace` lines read it on their own
/// threads. A replaced recorder that was freed killed HermesKit's test process (December 2026).
@Suite struct DiagnosticsRecorderSwapTests {
    @Test func aRecorderReplacedWhileLinesAreReadIsNotFreedUnderThem() {
        let folder = FileManager.default.temporaryDirectory
            .appending(path: "DiagnosticsRecorderSwap-\(UUID().uuidString)")
        let done = OSAllocatedUnfairLock(initialState: false)
        let readers = (0..<4).map { _ in
            Thread {
                while !done.withLock({ $0 }) { _ = Diagnostics.isRecording }
            }
        }
        readers.forEach { $0.start() }
        let before = Diagnostics.recorder
        for _ in 0..<20_000 {
            Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
            Diagnostics.recorder = before
        }
        done.withLock { $0 = true }
        #expect(Diagnostics.recorder === before)
    }
}
