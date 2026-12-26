#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    /// Keys sent to a text field in an offscreen window, for the Return-key tests.
    @MainActor enum KeyWindow {
        enum Key { case standard, shiftReturn, commandReturn, optionCommandReturn, keypadEnter, fnReturn }

        /// Shows `view` in `window`, one of `FocusWindow`'s not shown in yet, and puts the cursor
        /// at the end of its first text field.
        static func focusField(in window: NSWindow, showing view: some View) throws -> NSTextView {
            // Swapping the content would take a focused field out of its window (`FocusWindow`).
            try #require(window.contentView.map { type(of: $0) == NSView.self } ?? true, "a fresh FocusWindow")
            let host = NSHostingView(rootView: view)
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            let field = try #require(field(in: host))
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            editor.setSelectedRange(NSRange(location: (editor.string as NSString).length, length: 0))
            return editor
        }

        /// Puts the cursor back at the end of the window's first text field, which a layout may
        /// have made anew or another window's field taken the keyboard from.
        static func refocusField(in window: NSWindow) throws {
            window.contentView?.layoutSubtreeIfNeeded()
            let field = try #require(window.contentView.flatMap { field(in: $0) })
            if let editor = window.firstResponder as? NSTextView, editor.delegate === field { return }
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            editor.setSelectedRange(NSRange(location: (editor.string as NSString).length, length: 0))
        }

        private static func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        /// Marks `letters` at the cursor, as an input method does while you compose.
        @discardableResult static func mark(_ letters: String, in editor: NSTextView) -> String {
            let before = editor.string
            editor.setMarkedText(
                letters, selectedRange: NSRange(location: letters.utf16.count, length: 0),
                replacementRange: editor.selectedRange())
            #expect(editor.hasMarkedText())
            #expect(editor.string == before + letters)
            return letters
        }

        /// Fn-Return on a laptop arrives as Enter: keypad Enter's key and character, with Fn.
        static func press(_ key: Key, in window: NSWindow) throws {
            let enter = key == .keypadEnter || key == .fnReturn
            let characters = enter ? "\u{3}" : "\r"
            let modifiers: NSEvent.ModifierFlags =
                switch key {
                case .standard: []
                case .shiftReturn: .shift
                case .commandReturn: .command
                case .optionCommandReturn: [.command, .option]
                case .keypadEnter: .numericPad
                case .fnReturn: .function
                }
            let event = try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: modifiers,
                    timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, characters: characters,
                    charactersIgnoringModifiers: characters, isARepeat: false, keyCode: enter ? 76 : 36))
            window.sendEvent(event)
            window.contentView?.layoutSubtreeIfNeeded()
        }
    }
#endif
