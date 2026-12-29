import Carbon.HIToolbox
import CoreGraphics
import Foundation
import HelperCore

/// Listens for the held key with an event tap, which macOS allows only with Input Monitoring. It
/// never changes or holds back a key, and passes on only what the held key does.
@MainActor
final class KeyTap {
    private var held: HeldKey
    private let handle: (HeldKey.Step, _ secure: Bool) -> Void
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?

    /// `nil` when macOS refuses the tap, as it does without Input Monitoring.
    init?(_ key: HeldKey.Key, handle: @escaping (HeldKey.Step, Bool) -> Void) {
        held = HeldKey(key)
        self.handle = handle
        let events: [CGEventType] = [.flagsChanged, .keyDown, .leftMouseDown, .rightMouseDown]
        let mask = events.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
        guard
            let tap = CGEvent.tapCreate(
                tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
                eventsOfInterest: mask, callback: tapped, userInfo: Unmanaged.passUnretained(self).toOpaque())
        else { return nil }
        let source = CFMachPortCreateRunLoopSource(nil, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        self.tap = tap
        self.source = source
    }

    /// Call before letting go of it: the tap holds an unretained pointer.
    func stop() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
        tap = nil
        source = nil
        if let step = held.stop() { handle(step, false) }
    }

    fileprivate func received(_ type: CGEventType, keyCode: Int64, flags: UInt64) {
        switch type {
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            // macOS switches a slow tap off; this one does little, so it goes straight back on.
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        case .flagsChanged:
            // While a password field has the keyboard, letting go may never be heard.
            if let step = held.modifier(keyCode: keyCode, flags: flags) { handle(step, IsSecureEventInputEnabled()) }
        case .keyDown, .leftMouseDown, .rightMouseDown:
            if let step = held.pressed() { handle(step, false) }
        default:
            break
        }
    }
}

/// The tap's callback, on the main run loop. A plain function: a C callback can't belong to an actor.
private func tapped(
    proxy: CGEventTapProxy, type: CGEventType, event: CGEvent, userInfo: UnsafeMutableRawPointer?
) -> Unmanaged<CGEvent>? {
    guard let userInfo else { return Unmanaged.passUnretained(event) }
    let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
    let flags = event.flags.rawValue
    nonisolated(unsafe) let pointer = userInfo
    MainActor.assumeIsolated {
        Unmanaged<KeyTap>.fromOpaque(pointer).takeUnretainedValue().received(type, keyCode: keyCode, flags: flags)
    }
    return Unmanaged.passUnretained(event)
}
