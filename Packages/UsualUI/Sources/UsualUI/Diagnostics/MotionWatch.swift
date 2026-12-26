import HermesKit
import QuartzCore

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Keyboard, message-box height and unexplained conversation jumps, while diagnostics record.
/// Nothing runs unless something moved; each kind is at most a few lines a second.
@MainActor enum MotionWatch {
    private static var observers: [any NSObjectProtocol] = []
    private static var lastBox: CGFloat?
    private static var lastOffset: CGFloat?
    private static var lastKeyboardOrBox = Date.distantPast
    private static var lastLogged: [String: Date] = [:]
    /// A few a second: 200 ms between lines of one kind.
    private static let gap: TimeInterval = 0.2

    static func start() {
        stop()
        #if os(iOS)
            let center = NotificationCenter.default
            observers.append(
                center.addObserver(
                    forName: UIResponder.keyboardWillShowNotification, object: nil, queue: .main
                ) { note in
                    let duration = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
                    let height = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.height ?? 0
                    MainActor.assumeIsolated { keyboard("show", stage: "start", duration: duration, height: height) }
                })
            observers.append(
                center.addObserver(
                    forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main
                ) { note in
                    let duration = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
                    let height = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.height ?? 0
                    MainActor.assumeIsolated { keyboard("show", stage: "end", duration: duration, height: height) }
                })
            observers.append(
                center.addObserver(
                    forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main
                ) { note in
                    let duration = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
                    let height = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.height ?? 0
                    MainActor.assumeIsolated { keyboard("hide", stage: "start", duration: duration, height: height) }
                })
            observers.append(
                center.addObserver(
                    forName: UIResponder.keyboardDidHideNotification, object: nil, queue: .main
                ) { note in
                    let duration = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
                    let height = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.height ?? 0
                    MainActor.assumeIsolated { keyboard("hide", stage: "end", duration: duration, height: height) }
                })
        #endif
    }

    static func stop() {
        let center = NotificationCenter.default
        for observer in observers { center.removeObserver(observer) }
        observers = []
        lastBox = nil
        lastOffset = nil
        lastLogged = [:]
    }

    /// The message box's laid-out height changed.
    static func box(_ height: CGFloat) {
        guard Diagnostics.isRecording else { return }
        let from = lastBox ?? height
        lastBox = height
        guard abs(height - from) >= 1 else { return }
        lastKeyboardOrBox = .now
        Diagnostics.work("keyboard")
        log(
            "ui.box",
            Trace.fields(
                "from=\(Int(from.rounded()))", "to=\(Int(height.rounded()))",
                "animating=\(CATransaction.animationDuration() > 0)"))
    }

    /// A chat change: the next offset is a new conversation, not a jump.
    static func chatChanged() {
        lastOffset = nil
    }

    /// iPhone: the conversation's offset. A step over 40 pt that no finger or coast caused is a jump.
    /// The Mac records only the box.
    static func offset(_ value: CGFloat, scrolling: Bool) {
        #if os(macOS)
            return
        #else
            guard Diagnostics.isRecording else { return }
            let previous = lastOffset
            lastOffset = value
            guard let previous, !scrolling else { return }
            let step = value - previous
            guard abs(step) > 40 else { return }
            let since = Int((Date.now.timeIntervalSince(lastKeyboardOrBox) * 1000).rounded())
            log(
                "ui.jump",
                Trace.fields(
                    "pt=\(Int(abs(step).rounded()))", "dir=\(step > 0 ? "down" : "up")", "since_ms=\(max(0, since))"))
        #endif
    }

    #if os(iOS)
        private static func keyboard(
            _ kind: String, stage: String, duration: Double, height: CGFloat
        ) {
            guard Diagnostics.isRecording else { return }
            lastKeyboardOrBox = .now
            Diagnostics.work("keyboard")
            log(
                "ui.keyboard",
                Trace.fields(
                    "kind=\(kind)", "stage=\(stage)", "ms=\(Int((duration * 1000).rounded()))",
                    "height=\(Int(height.rounded()))"))
        }
    #endif

    private static func log(_ name: String, _ fields: String) {
        let now = Date.now
        if let last = lastLogged[name], now.timeIntervalSince(last) < gap { return }
        lastLogged[name] = now
        Diagnostics.note(name, fields)
    }
}
