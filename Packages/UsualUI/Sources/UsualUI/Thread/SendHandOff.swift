import SwiftUI

#if os(iOS)
    import QuartzCore
#endif

/// Sending, in the order it's seen: the box empties first, and the message reaches the chat once
/// that has been drawn, in the same update as the keyboard is put away, as before. On an iPhone 16
/// Pro the typed text stayed in the box for about 230 ms after Send was pressed while all of it
/// happened in one update; that the chat taking the message was the wait is a reading of the code,
/// not measured. In the iOS 27 Simulator the box now empties 30–68 ms after the press against
/// main's 280–313, and the bubble shows when main's does (387–472 ms against 385–482), so the text
/// is on screen nowhere for about 0.4 s; the probe's `send` lines are there to say where that goes.
/// The keyboard went with the box at first, and the message then reached the chat while the
/// keyboard's room was on its way back: in a room it went down 285 pt and back up 52 pt, the
/// message's height, a moment later, and in some chats the box hung over a black band where the
/// keys had been and your message slid (December 2026). Given the keyboard with it, the chat makes
/// room for both at once. iPad, which has the iPhone's message box and keyboard, waits the same
/// way. The Mac's box has no keyboard to put away and hands the message on at once.
@MainActor struct SendHandOff {
    /// Runs its work once what changed so far is on screen.
    var afterDrawing: @MainActor (@escaping @MainActor () -> Void) -> Void = Self.onceDrawn

    /// Empties the box with `clear`, then hands `message` to `send` and puts the keyboard away
    /// (`keyboardAway`) together.
    func send(
        _ message: String, clear: () -> Void, keyboardAway: @escaping @MainActor () -> Void,
        to send: @escaping @MainActor (String) -> Void
    ) {
        clear()
        FeelProbe.note("send cleared")
        afterDrawing {
            FeelProbe.note("send handoff start")
            send(message)
            FeelProbe.note("send handoff sent")
            keyboardAway()
            FeelProbe.note("send handoff end")
        }
    }

    static func onceDrawn(_ work: @escaping @MainActor () -> Void) {
        #if os(iOS)
            whicheverFirst(
                [
                    // Two refreshes: the first can come before this pass's drawing has been sent,
                    // when the touch that sent was handled late in the frame.
                    { done in
                        FrameWait(frames: 2) {
                            FeelProbe.note("send wait over by=frames")
                            done()
                        }.start()
                    },
                    // The display stops refreshing in the background, and the box is already
                    // empty: the message mustn't wait for a frame that doesn't come.
                    { done in
                        Task { @MainActor in
                            try? await Task.sleep(for: .milliseconds(100))
                            FeelProbe.note("send wait over by=timer")
                            done()
                        }
                    },
                ], work)
        #else
            work()
        #endif
    }

    /// Runs `work` once, when the first of `waits` is over.
    static func whicheverFirst(
        _ waits: [@MainActor (@escaping @MainActor () -> Void) -> Void], _ work: @escaping @MainActor () -> Void
    ) {
        let once = Once(work)
        for wait in waits { wait { once.run() } }
    }
}

/// Work that runs the first time it's asked to, and never again.
@MainActor private final class Once {
    private var work: (@MainActor () -> Void)?

    init(_ work: @escaping @MainActor () -> Void) { self.work = work }

    func run() {
        let work = self.work
        self.work = nil
        work?()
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
