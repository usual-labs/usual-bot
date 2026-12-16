#if os(macOS)
    import OSLog

    /// TEMPORARY, Debug builds only. Logs how each kept chat's room for the message box changes
    /// through a switch, to find why a chat you come back to can leave room for the last chat's
    /// box. On with the launch argument `--composer-room-log`; read it with
    /// `log stream --predicate 'subsystem == "UsualBot" AND category == "composer-room"'`.
    /// Remove it with the fix.
    enum ComposerRoomLog {
        #if DEBUG
            static let isOn = ProcessInfo.processInfo.arguments.contains("--composer-room-log")
            private static let logger = Logger(subsystem: "UsualBot", category: "composer-room")
            @MainActor private static var count = 0
        #else
            static let isOn = false
        #endif

        /// Only what the caller already reads: reading more here would change what SwiftUI
        /// updates, and could hide the fault.
        @MainActor static func note(_ text: @autoclosure () -> String) {
            #if DEBUG
                guard isOn else { return }
                count += 1
                let line = text()
                logger.notice("\(count, privacy: .public) \(line, privacy: .public)")
            #endif
        }

        static func points(_ value: CGFloat?) -> String {
            value.map { String(format: "%.1f", $0) } ?? "nil"
        }
    }
#endif
