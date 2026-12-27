import ApplicationServices
import Carbon.HIToolbox
import CoreGraphics
import Foundation
import HelperCore

/// What's in front besides the app, and the text selected there.
enum OtherApps {
    static func front(excluding own: Int32) -> FrontWindow? {
        guard
            let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
                as? [[String: Any]]
        else { return nil }
        return FrontWindow.first(in: list.compactMap(listed), excluding: own)
    }

    private static func listed(_ info: [String: Any]) -> FrontWindow.Listed? {
        guard let pid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value,
            let window = (info[kCGWindowNumber as String] as? NSNumber)?.uint32Value,
            let layer = (info[kCGWindowLayer as String] as? NSNumber)?.intValue
        else { return nil }
        let bounds = info[kCGWindowBounds as String] as? [String: Any]
        return FrontWindow.Listed(
            pid: pid, window: window, app: info[kCGWindowOwnerName as String] as? String, layer: layer,
            width: (bounds?["Width"] as? NSNumber)?.doubleValue ?? 0,
            height: (bounds?["Height"] as? NSNumber)?.doubleValue ?? 0)
    }

    /// The selection of the focused element, through Accessibility. Nothing is typed into that app,
    /// and its clipboard is left alone.
    static func selectedText(in pid: Int32) -> String? {
        let element = AXUIElementCreateApplication(pid)
        // A busy app gets a second, not macOS's default six.
        AXUIElementSetMessagingTimeout(element, 1)
        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
            let focused, CFGetTypeID(focused) == AXUIElementGetTypeID()
        else { return nil }
        let field = unsafeDowncast(focused, to: AXUIElement.self)
        AXUIElementSetMessagingTimeout(field, 1)
        var selected: CFTypeRef?
        guard AXUIElementCopyAttributeValue(field, kAXSelectedTextAttribute as CFString, &selected) == .success,
            let text = selected as? String,
            !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { return nil }
        return text
    }

    /// Whether ⌥Space is someone else's. Electron registers a shortcut that's taken without an error
    /// and then never hears it, so this finds out first: the app gives its own up before it asks.
    static func optionSpaceIsTaken() -> Bool { systemHasOptionSpace() || appHasOptionSpace() }

    /// Another app has it, as the Mac app does while it's open: asking to have it alone is refused then.
    private static func appHasOptionSpace() -> Bool {
        var key: EventHotKeyRef?
        let status = RegisterEventHotKey(
            UInt32(kVK_Space), UInt32(optionKey), EventHotKeyID(signature: 0x5542_4450, id: 1),
            GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &key)
        if let key { UnregisterEventHotKey(key) }
        return status != noErr
    }

    /// macOS has it for the previous input source, in Keyboard settings.
    private static func systemHasOptionSpace() -> Bool {
        var unmanaged: Unmanaged<CFArray>?
        guard CopySymbolicHotKeys(&unmanaged) == noErr,
            let keys = unmanaged?.takeRetainedValue() as? [[String: Any]]
        else { return false }
        return keys.contains { key in
            key[kHISymbolicHotKeyEnabled as String] as? Bool == true
                && key[kHISymbolicHotKeyCode as String] as? Int == kVK_Space
                && key[kHISymbolicHotKeyModifiers as String] as? Int == optionKey
        }
    }
}
