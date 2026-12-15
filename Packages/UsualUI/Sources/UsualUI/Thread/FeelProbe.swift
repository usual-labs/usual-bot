import Foundation
import OSLog
import QuartzCore

#if os(iOS)
    import UIKit
#endif

/// TEMPORARY, for pull request #185: says what moved the conversation and the connect form, for a
/// Simulator run to read. Debug builds only; numbers and kinds, never what anyone wrote.
/// `log stream --level debug --predicate 'subsystem == "UsualBot" AND category == "feel-probe"'`
enum FeelProbe {
    #if DEBUG
        private static let log = Logger(subsystem: "UsualBot", category: "feel-probe")
    #endif

    static func note(_ message: @autoclosure () -> String) {
        #if DEBUG
            var text = message()
            #if os(iOS)
                // Above 0 inside a UIKit animation, such as the keyboard's: a move made there is
                // carried by it.
                text += " uikit=\(UIView.inheritedAnimationDuration)"
            #endif
            let time = CACurrentMediaTime()
            log.notice("\(time, format: .fixed(precision: 4), privacy: .public) \(text, privacy: .public)")
        #endif
    }
}
