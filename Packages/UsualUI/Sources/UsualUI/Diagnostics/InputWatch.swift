import HermesKit
import QuartzCore

#if os(macOS)
    import AppKit
#else
    import UIKit
    import UIKit.UIGestureRecognizerSubclass
#endif

/// Bursts of one kind of input: a burst ends after `gap` without any, and is reported then or when
/// motion stops. Counts and distances only: never a key's character. Times in seconds from any
/// fixed point, so tests pass their own.
struct InputBurst: Equatable {
    var started: Double
    var last: Double
    var count: Int
    var distance: Double

    static func add(
        _ burst: inout InputBurst?, at time: Double, distance: Double = 0, gap: Double
    ) -> InputBurst? {
        var ended: InputBurst?
        if let current = burst, time - current.last > gap {
            ended = current
            burst = nil
        }
        if burst == nil { burst = InputBurst(started: time, last: time, count: 0, distance: 0) }
        burst!.last = time
        burst!.count += 1
        burst!.distance += abs(distance)
        return ended
    }

    var ms: Int { Int(((last - started) * 1000).rounded()) }
}

/// How far one touch has gone: one that ends within `slop` of where it began is a tap, and only
/// what it moves past that counts as scrolling.
struct TouchTravel: Equatable {
    static let slop = 10.0
    private(set) var distance = 0.0

    /// The touch moved `step`: the distance to count as scrolling, if any yet.
    mutating func moved(by step: Double) -> Double? {
        let before = distance
        distance += abs(step)
        guard distance >= Self.slop else { return nil }
        // Crossing the slop, the way there counts too.
        return before < Self.slop ? distance : abs(step)
    }

    var isTap: Bool { distance < Self.slop }
}

/// What the person does, as event names and numbers, while diagnostics record: scrolling, typing
/// and taps or clicks in bursts, and on the Mac menus opening and windows resizing or moving to
/// another screen. Each kind pokes `FrameWatch`, so the frames are timed while it moves.
///
/// The Mac sees every scroll and key through a local event monitor (keys with ⌘ are shortcuts,
/// not typing). iPhone counts text changes in any field for typing, and touches through a gesture
/// recogniser that never recognises, so it takes nothing from the app's own gestures: one that
/// moves is scrolling, one that ends where it began a tap. The Mac counts left and right mouse-downs
/// as clicks, never what was clicked or where.
@MainActor final class InputWatch {
    static let shared = InputWatch()

    private var scroll: InputBurst?
    private var typing: InputBurst?
    /// Taps on iPhone, clicks on the Mac.
    private(set) var taps: InputBurst?
    private var observers: [any NSObjectProtocol] = []
    #if os(macOS)
        private var monitor: Any?
    #else
        /// One on each window of each active scene.
        private var touches: [TouchWatch] = []
    #endif

    static let scrollGap = 0.5
    static let typingGap = 1.0
    static let tapGap = 1.0

    func start() {
        guard observers.isEmpty else { return }
        FrameWatch.shared.stopped = { [weak self] in self?.endBursts() }
        let center = NotificationCenter.default
        #if os(macOS)
            let kinds: NSEvent.EventTypeMask = [.scrollWheel, .keyDown, .leftMouseDown, .rightMouseDown]
            monitor = NSEvent.addLocalMonitorForEvents(matching: kinds) { [weak self] event in
                self?.handle(event)
                return event
            }
            observers.append(
                center.addObserver(forName: NSMenu.didBeginTrackingNotification, object: nil, queue: .main) {
                    note in
                    nonisolated(unsafe) let menu = note.object as? NSMenu
                    MainActor.assumeIsolated {
                        let kind = menu?.supermenu == nil && menu !== NSApp.mainMenu ? "context" : "main"
                        Trace.verbose("ui.menu", "kind=\(kind) items=\(menu?.items.count ?? 0)")
                    }
                })
            observers.append(
                center.addObserver(forName: NSWindow.didEndLiveResizeNotification, object: nil, queue: .main) {
                    note in
                    let window = note.object as? NSWindow
                    MainActor.assumeIsolated {
                        guard let size = window?.frame.size else { return }
                        Trace.verbose("ui.window_resize", "w=\(Int(size.width)) h=\(Int(size.height))")
                    }
                })
            observers.append(
                center.addObserver(forName: NSWindow.didChangeScreenNotification, object: nil, queue: .main) { _ in
                    MainActor.assumeIsolated {
                        Trace.verbose("ui.window_screen", "screens=\(NSScreen.screens.count)")
                    }
                })
        #else
            for name in [UITextView.textDidChangeNotification, UITextField.textDidChangeNotification] {
                observers.append(
                    center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                        MainActor.assumeIsolated { self?.typed() }
                    })
            }
            // Recording restored at launch starts before there's a window, and a new scene brings
            // its own: each scene that becomes active gets watched.
            observers.append(
                center.addObserver(forName: UIScene.didActivateNotification, object: nil, queue: .main) {
                    [weak self] _ in
                    MainActor.assumeIsolated { self?.attachTouches() }
                })
            // A closed scene's windows let go of their watchers.
            observers.append(
                center.addObserver(forName: UIScene.didDisconnectNotification, object: nil, queue: .main) {
                    [weak self] _ in
                    MainActor.assumeIsolated { self?.attachTouches() }
                })
            attachTouches()
        #endif
    }

    #if os(iOS)
        /// Watches the app's own windows in each active scene, and lets go of windows that closed.
        /// Only normal-level windows: the keyboard's and text effects' windows are the system's.
        private func attachTouches() {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let open = Set(scenes.flatMap(\.windows).map(ObjectIdentifier.init))
            touches.removeAll { watch in
                guard let view = watch.view, open.contains(ObjectIdentifier(view)) else {
                    watch.view?.removeGestureRecognizer(watch)
                    return true
                }
                return false
            }
            let windows = scenes.filter { $0.activationState == .foregroundActive }
                .flatMap(\.windows)
                .filter { $0.windowLevel == .normal }
            for window in windows where !touches.contains(where: { $0.view === window }) {
                let watch = TouchWatch(
                    moved: { [weak self] distance in self?.scrolled(by: distance) },
                    tapped: { [weak self] in self?.tapped() })
                window.addGestureRecognizer(watch)
                touches.append(watch)
            }
        }
    #endif

    #if os(macOS)
        /// A scroll, a key or a click, as the monitor hears it.
        func handle(_ event: NSEvent) {
            switch event.type {
            case .scrollWheel:
                scrolled(by: event.scrollingDeltaY)
            case .keyDown where !event.modifierFlags.contains(.command):
                typed()
            case .leftMouseDown, .rightMouseDown:
                // The event's own time, on the same clock as `CACurrentMediaTime`.
                tapped(at: event.timestamp)
            default:
                break
            }
        }
    #endif

    func stop() {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers = []
        #if os(macOS)
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
        #else
            for watch in touches { watch.view?.removeGestureRecognizer(watch) }
            touches = []
        #endif
        endBursts()
    }

    private func scrolled(by distance: Double) {
        if let ended = InputBurst.add(&scroll, at: CACurrentMediaTime(), distance: distance, gap: Self.scrollGap) {
            report(scroll: ended)
        }
        FrameWatch.shared.poke()
    }

    private func typed() {
        if let ended = InputBurst.add(&typing, at: CACurrentMediaTime(), gap: Self.typingGap) { report(typing: ended) }
        FrameWatch.shared.poke()
    }

    /// A touch ended where it began, or a mouse button went down. Returns the burst it ended.
    @discardableResult
    func tapped(at time: Double = CACurrentMediaTime()) -> InputBurst? {
        let ended = InputBurst.add(&taps, at: time, gap: Self.tapGap)
        if let ended { report(taps: ended) }
        FrameWatch.shared.poke()
        return ended
    }

    /// Motion stopped, a second after the last input: the bursts are over.
    func endBursts() {
        if let burst = scroll { report(scroll: burst) }
        if let burst = typing { report(typing: burst) }
        if let burst = taps { report(taps: burst) }
        scroll = nil
        typing = nil
        taps = nil
    }

    private func report(scroll burst: InputBurst) {
        Trace.verbose("ui.scroll", "events=\(burst.count) distance=\(Int(burst.distance.rounded())) ms=\(burst.ms)")
    }

    private func report(typing burst: InputBurst) {
        Trace.verbose("ui.typing", "keys=\(burst.count) ms=\(burst.ms)")
    }

    private func report(taps burst: InputBurst) {
        #if os(macOS)
            Trace.verbose("ui.click", "clicks=\(burst.count) ms=\(burst.ms)")
        #else
            Trace.verbose("ui.tap", "taps=\(burst.count) ms=\(burst.ms)")
        #endif
    }
}

#if os(iOS)
    /// Hears every touch in its window, how far it moves and whether it was a tap, without taking
    /// part: it never recognises, doesn't delay or cancel touches, and lets every other recogniser
    /// run with it.
    @MainActor final class TouchWatch: UIGestureRecognizer, UIGestureRecognizerDelegate {
        private let moved: (Double) -> Void
        private let tapped: () -> Void
        private var travel = TouchTravel()

        init(moved: @escaping (Double) -> Void, tapped: @escaping () -> Void) {
            self.moved = moved
            self.tapped = tapped
            super.init(target: nil, action: nil)
            cancelsTouchesInView = false
            delaysTouchesBegan = false
            delaysTouchesEnded = false
            delegate = self
        }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            travel = TouchTravel()
        }

        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
            if let touch = touches.first {
                let now = touch.location(in: nil)
                let before = touch.previousLocation(in: nil)
                if let distance = travel.moved(by: Double(hypot(now.x - before.x, now.y - before.y))) {
                    moved(distance)
                }
            }
        }

        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
            if travel.isTap { tapped() }
            state = .failed
        }

        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
            state = .failed
        }

        func gestureRecognizer(
            _ gestureRecognizer: UIGestureRecognizer,
            shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
        ) -> Bool { true }
    }
#endif
