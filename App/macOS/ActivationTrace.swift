#if os(macOS)
    import AppKit
    import QuartzCore
    import UsualUI

    /// Logs how long the app takes to show it's in front again, or behind (`FrameMark`): from
    /// macOS saying it will turn active or inactive to the end of the frame drawn after. What came
    /// before (the ⌘-Tab, the other app) isn't the app's to see.
    enum ActivationTrace {
        static func start() {
            let center = NotificationCenter.default
            // No queue: the mark starts as AppKit says so, not when the main queue gets to it.
            for (name, event) in [
                (NSApplication.willBecomeActiveNotification, "app.active"),
                (NSApplication.willResignActiveNotification, "app.resign"),
            ] {
                center.addObserver(forName: name, object: nil, queue: nil) { _ in
                    MainActor.assumeIsolated { FrameMark.untilFrame(event, from: CACurrentMediaTime()) }
                }
            }
        }
    }
#endif
