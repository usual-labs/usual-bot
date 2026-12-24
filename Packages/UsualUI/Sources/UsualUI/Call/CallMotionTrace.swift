#if DEBUG
    import Foundation
    import QuartzCore
    import SwiftUI

    /// Debug only, for measuring the tray's motion: with `USUALBOT_CALL_MOTION=<file>`, for half a
    /// second after a call starts or ends, a line each time the newest message or the message
    /// box's glass moves on screen, with the gap between them. To be reverted after the look.
    @MainActor enum CallMotionTrace {
        static let file = ProcessInfo.processInfo.environment["USUALBOT_CALL_MOTION"]
        static var isOn: Bool { file != nil }
        private static var started: CFTimeInterval = 0
        private static var label = ""
        /// Each row's bottom on screen; the lowest on screen is the newest.
        private static var rows: [Int: CGFloat] = [:]
        private static var box: CGFloat?
        private static var lines: [String] = []

        static func begin(_ what: String) {
            guard isOn else { return }
            label = what
            started = CACurrentMediaTime()
            log("begin")
            Task {
                try? await Task.sleep(for: .milliseconds(800))
                flush()
            }
        }

        static func row(id: Int, maxY: CGFloat) {
            rows[id] = maxY
            log("row\(id)")
        }

        static func box(minY: CGFloat) {
            box = minY
            log("box")
        }

        private static func log(_ why: String) {
            let now = CACurrentMediaTime() - started
            guard now <= 0.5, !label.isEmpty else { return }
            let row = rows.values.filter { $0 < 2000 }.max() ?? .nan
            let box = box ?? .nan
            lines.append(String(format: "%@ %.4f %@ row=%.2f box=%.2f gap=%.2f", label, now, why, row, box, box - row))
        }

        private static func flush() {
            guard let file, !lines.isEmpty else { return }
            let text = lines.joined(separator: "\n") + "\n"
            lines = []
            if let handle = FileHandle(forWritingAtPath: file) {
                handle.seekToEndOfFile()
                handle.write(Data(text.utf8))
                try? handle.close()
            } else {
                try? text.write(toFile: file, atomically: true, encoding: .utf8)
            }
        }
    }

    extension View {
        /// Reports this message's bottom on screen (`CallMotionTrace`).
        @ViewBuilder func tracesCallMotion(row id: Int) -> some View {
            if CallMotionTrace.isOn {
                background {
                    Color.clear.onGeometryChange(for: CGFloat.self) {
                        $0.frame(in: .global).maxY
                    } action: {
                        CallMotionTrace.row(id: id, maxY: $0)
                    }
                }
            } else {
                self
            }
        }

        /// Reports the message box glass's top on screen (`CallMotionTrace`).
        @ViewBuilder func tracesCallMotionBox() -> some View {
            if CallMotionTrace.isOn {
                background {
                    Color.clear.onGeometryChange(for: CGFloat.self) {
                        $0.frame(in: .global).minY
                    } action: {
                        CallMotionTrace.box(minY: $0)
                    }
                }
            } else {
                self
            }
        }
    }
#endif
