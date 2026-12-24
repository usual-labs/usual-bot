#if os(macOS)
    import AppKit
    import Carbon.HIToolbox

    extension NSEvent {
        /// The key as a hand-rolled shortcut should read it, with Shift but no other modifier, in
        /// the case the layout gives: on a Latin layout (US, AZERTY, Dvorak) the key's own label,
        /// as `charactersIgnoringModifiers` has it. A non-Latin layout such as Persian or Russian
        /// types its own letters there (ی on D's key), so a shortcut comes from the Latin letter
        /// the layout types with ⌘ held (its Command map, which macOS menus use), or else from the
        /// key under the user's Latin layout (with ⌥ or ⌃ held, or on a key let go after ⌘).
        public var shortcutCharacters: String? {
            shortcutCharacters(latin: ShortcutKey.currentLatin)
        }

        /// `latin` gives a key code's characters under the user's Latin layout, with or without Shift.
        func shortcutCharacters(latin: (_ keyCode: UInt16, _ shift: Bool) -> String?) -> String? {
            guard type == .keyDown || type == .keyUp else { return nil }
            let plain = charactersIgnoringModifiers
            if let plain, ShortcutKey.isASCII(plain) { return plain }
            let modifiers = modifierFlags.intersection([.command, .option, .control, .shift])
            if modifiers.subtracting(.shift) == .command, let typed = characters, !typed.isEmpty,
                ShortcutKey.isASCII(typed)
            {
                return typed
            }
            if let latin = latin(keyCode, modifiers.contains(.shift)), !latin.isEmpty, ShortcutKey.isASCII(latin) {
                return latin
            }
            return plain
        }
    }

    enum ShortcutKey {
        static func isASCII(_ text: String) -> Bool { text.unicodeScalars.allSatisfy(\.isASCII) }

        /// Under the ASCII-capable layout the user last had, which is what macOS falls back to
        /// for shortcuts while a non-Latin one is selected. Read only: nothing is switched.
        static func currentLatin(keyCode: UInt16, shift: Bool) -> String? {
            guard let source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource()?.takeRetainedValue()
            else { return nil }
            return characters(keyCode: keyCode, shift: shift, command: false, layout: source)
        }

        /// What `layout` types on `keyCode`, ignoring dead keys.
        static func characters(keyCode: UInt16, shift: Bool, command: Bool, layout: TISInputSource) -> String? {
            guard let property = TISGetInputSourceProperty(layout, kTISPropertyUnicodeKeyLayoutData) else {
                return nil
            }
            let data = Unmanaged<CFData>.fromOpaque(property).takeUnretainedValue()
            guard let bytes = CFDataGetBytePtr(data) else { return nil }
            let modifiers = UInt32((shift ? shiftKey : 0) | (command ? cmdKey : 0))
            var deadKeys: UInt32 = 0
            var units = [UniChar](repeating: 0, count: 4)
            var length = 0
            let status = bytes.withMemoryRebound(to: UCKeyboardLayout.self, capacity: 1) { layout in
                UCKeyTranslate(
                    layout, keyCode, UInt16(kUCKeyActionDown), (modifiers >> 8) & 0xFF, UInt32(LMGetKbdType()),
                    OptionBits(kUCKeyTranslateNoDeadKeysBit), &deadKeys, units.count, &length, &units)
            }
            guard status == noErr else { return nil }
            return String(utf16CodeUnits: units, count: length)
        }
    }
#endif
