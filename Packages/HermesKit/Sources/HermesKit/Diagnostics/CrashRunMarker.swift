import Foundation

/// How the previous run ended, from the marker file in Crash Reports. A clean-exit flag cannot
/// tell a crash from a Force Quit or a background kill, so the card never shows from this alone.
public enum CrashPreviousRun: String, Equatable, Sendable {
    case quitNormally = "quit normally"
    case endedUncleanly = "ended uncleanly"
    case endedBeforeStarting = "ended before it finished starting"
    case unknown
}

/// The run marker: `running` at launch, `started` at the first frame, `quit` when the app is told
/// it is leaving. Kept in a file, not `UserDefaults`: a launch before the first unlock reads every
/// preference as unset (`docs/agents/known-issues.md`).
public enum CrashRunMarker: Equatable, Sendable {
    case none
    case running(build: String)
    case started(build: String)
    case quit(build: String)

    /// What the marker found at launch says about the run before this one.
    public static func previousRun(from marker: CrashRunMarker) -> CrashPreviousRun {
        switch marker {
        case .none: .unknown
        case .quit: .quitNormally
        case .started: .endedUncleanly
        case .running: .endedBeforeStarting
        }
    }

    /// The report's `previousRun`: the three words the file may hold.
    public static func reportPreviousRun(from previous: CrashPreviousRun) -> String {
        switch previous {
        case .quitNormally: "quit normally"
        case .endedUncleanly, .endedBeforeStarting: "ended uncleanly"
        case .unknown: "unknown"
        }
    }
}
