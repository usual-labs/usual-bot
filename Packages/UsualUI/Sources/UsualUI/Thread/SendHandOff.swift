import SwiftUI

#if os(iOS)
    import QuartzCore
#endif

/// Sending, in the order it's seen: the box empties and the keyboard starts down first, and the
/// message reaches the chat once that has been drawn. Together in one update they waited for the
/// conversation to take the message, and on an iPhone the typed text stayed in the box for about
/// 230 ms after Send was pressed. The Mac's box has no keyboard to put away and hands the message
/// on at once.
@MainActor struct SendHandOff {
    /// Runs its work once what changed so far is on screen.
    var afterDrawing: @MainActor (@escaping @MainActor () -> Void) -> Void = Self.onceDrawn

    /// Empties the box with `clear`, then hands `message` to `send`.
    func send(_ message: String, clear: () -> Void, to send: @escaping @MainActor (String) -> Void) {
        clear()
        afterDrawing { send(message) }
    }

    static func onceDrawn(_ work: @escaping @MainActor () -> Void) {
        #if os(iOS)
            // Two refreshes: the first can come before this pass's drawing has been sent, when the
            // touch that sent was handled late in the frame.
            FrameWait(frames: 2, work: work).start()
        #else
            work()
        #endif
    }
}

#if os(iOS)
    /// Waits for the display to refresh `frames` times, then runs its work once.
    @MainActor private final class FrameWait: NSObject {
        private var frames: Int
        private var work: (@MainActor () -> Void)?
        private var link: CADisplayLink?

        init(frames: Int, work: @escaping @MainActor () -> Void) {
            self.frames = frames
            self.work = work
        }

        /// The display link holds this until it's done.
        func start() {
            let link = CADisplayLink(target: self, selector: #selector(refreshed))
            link.add(to: .main, forMode: .common)
            self.link = link
        }

        @objc private func refreshed() {
            frames -= 1
            guard frames <= 0 else { return }
            link?.invalidate()
            link = nil
            let work = self.work
            self.work = nil
            work?()
        }
    }
#endif
