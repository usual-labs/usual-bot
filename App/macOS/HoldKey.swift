#if os(macOS)
    import CoreGraphics
    import Foundation

    /// A modifier key held on its own, anywhere on the Mac: push-to-talk's key. Carbon hot keys
    /// (`HotKey`) need a key besides the modifiers, so this listens to the keyboard with an event
    /// tap, which macOS allows only with Input Monitoring. The tap only listens: it never changes
    /// or holds back a key, and it watches nothing but key and click events' codes and modifiers.
    @MainActor
    final class HoldKey {
        enum Key: String, CaseIterable, Identifiable {
            case rightOption, rightCommand, rightControl, fn

            var id: String { rawValue }

            var label: String {
                switch self {
                case .rightOption: String(localized: "Right ⌥ Option")
                case .rightCommand: String(localized: "Right ⌘ Command")
                case .rightControl: String(localized: "Right ⌃ Control")
                case .fn: String(localized: "Fn (🌐)")
                }
            }

            /// Short, for "Let go of Right ⌥ to send".
            var shortLabel: String {
                switch self {
                case .rightOption: String(localized: "Right ⌥")
                case .rightCommand: String(localized: "Right ⌘")
                case .rightControl: String(localized: "Right ⌃")
                case .fn: String(localized: "Fn")
                }
            }

            var keyCode: Int64 {
                switch self {
                case .rightOption: 61
                case .rightCommand: 54
                case .rightControl: 62
                case .fn: 63
                }
            }

            /// The bit that's set while this key, and not its twin on the left, is down
            /// (IOKit's `NX_DEVICER…KEYMASK`, and Fn's own).
            var deviceMask: UInt64 {
                switch self {
                case .rightOption: 0x40
                case .rightCommand: 0x10
                case .rightControl: 0x2000
                case .fn: CGEventFlags.maskSecondaryFn.rawValue
                }
            }

            /// Whether a modifier change for `keyCode` leaves this key down.
            func isDown(keyCode: Int64, flags: UInt64) -> Bool? {
                guard keyCode == self.keyCode else { return nil }
                return flags & deviceMask != 0
            }
        }

        /// What the watched key does: down, up, or pressed together with something else.
        enum Event: Equatable {
            case down
            case up
            /// Another key or a click while it's down. `escape` for Esc.
            case other(escape: Bool)
        }

        private let key: Key
        private let handle: (Event) -> Void
        private var tap: CFMachPort?
        private var source: CFRunLoopSource?
        private var isDown = false

        /// Input Monitoring is on for the app.
        static var isAllowed: Bool { CGPreflightListenEventAccess() }

        /// Asks for Input Monitoring. macOS asks once; after that it's only in System Settings.
        @discardableResult
        static func requestAccess() -> Bool { CGRequestListenEventAccess() }

        /// Starts watching `key`; `nil` when macOS refuses the tap, which is what happens without
        /// Input Monitoring.
        init?(_ key: Key, handle: @escaping (Event) -> Void) {
            self.key = key
            self.handle = handle
            let events: [CGEventType] = [.flagsChanged, .keyDown, .leftMouseDown, .rightMouseDown]
            let mask = events.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
            guard
                let tap = CGEvent.tapCreate(
                    tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
                    eventsOfInterest: mask, callback: holdKeyTapped,
                    userInfo: Unmanaged.passUnretained(self).toOpaque())
            else { return nil }
            let source = CFMachPortCreateRunLoopSource(nil, tap, 0)
            CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
            CGEvent.tapEnable(tap: tap, enable: true)
            self.tap = tap
            self.source = source
        }

        /// Stops watching. Call before letting go of it: the tap holds an unretained pointer.
        func stop() {
            if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
            if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
            if let tap { CFMachPortInvalidate(tap) }
            tap = nil
            source = nil
            if isDown {
                isDown = false
                handle(.up)
            }
        }

        fileprivate func received(_ type: CGEventType, keyCode: Int64, flags: UInt64) {
            switch type {
            case .tapDisabledByTimeout, .tapDisabledByUserInput:
                // macOS switches a slow tap off; this one does little, so it goes straight back on.
                if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            case .flagsChanged:
                guard let down = key.isDown(keyCode: keyCode, flags: flags), down != isDown else { return }
                isDown = down
                handle(down ? .down : .up)
            case .keyDown, .leftMouseDown, .rightMouseDown:
                guard isDown else { return }
                handle(.other(escape: type == .keyDown && keyCode == 53))
            default:
                break
            }
        }

    }

    /// The tap's callback. Its run loop source is on the main run loop, so it runs on the main
    /// thread. A plain function: a C callback can't belong to an actor.
    private func holdKeyTapped(
        proxy: CGEventTapProxy, type: CGEventType, event: CGEvent, userInfo: UnsafeMutableRawPointer?
    ) -> Unmanaged<CGEvent>? {
        guard let userInfo else { return Unmanaged.passUnretained(event) }
        let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
        let flags = event.flags.rawValue
        // On the main thread already (see above), so nothing races for it.
        nonisolated(unsafe) let pointer = userInfo
        MainActor.assumeIsolated {
            Unmanaged<HoldKey>.fromOpaque(pointer).takeUnretainedValue()
                .received(type, keyCode: keyCode, flags: flags)
        }
        return Unmanaged.passUnretained(event)
    }
#endif
