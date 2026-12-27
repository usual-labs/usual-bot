/// Push to talk's key, and what each event says about it: the rules of App/macOS/HoldKey.swift,
/// without the event tap, so they can be tested.
public struct HeldKey: Sendable {
    public enum Key: String, CaseIterable, Sendable {
        case rightOption, rightCommand, rightControl, fn

        public var keyCode: Int64 {
            switch self {
            case .rightOption: 61
            case .rightCommand: 54
            case .rightControl: 62
            case .fn: 63
            }
        }

        /// The bit that's set while this key, and not its twin on the left, is down
        /// (IOKit's `NX_DEVICER…KEYMASK`, and Fn's own).
        var mask: UInt64 {
            switch self {
            case .rightOption: 0x40
            case .rightCommand: 0x10
            case .rightControl: 0x2000
            case .fn: 0x80_0000
            }
        }
    }

    public enum Step: String, Sendable {
        case down, up
        /// Another key or a click while it's down: it was part of a shortcut.
        case other
    }

    public let key: Key
    public private(set) var isDown = false

    public init(_ key: Key) {
        self.key = key
    }

    /// A modifier changed.
    public mutating func modifier(keyCode: Int64, flags: UInt64) -> Step? {
        guard keyCode == key.keyCode else { return nil }
        let down = flags & key.mask != 0
        guard down != isDown else { return nil }
        isDown = down
        return down ? .down : .up
    }

    /// Another key went down, or the mouse.
    public func pressed() -> Step? { isDown ? .other : nil }

    /// Watching stops: a key still down is let go of.
    public mutating func stop() -> Step? {
        guard isDown else { return nil }
        isDown = false
        return .up
    }
}
