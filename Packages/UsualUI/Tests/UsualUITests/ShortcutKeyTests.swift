#if os(macOS)
    import AppKit
    import Carbon.HIToolbox
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Letter shortcuts follow the key's Latin label. The non-Latin characters below are what
    /// macOS's own layouts type on those keys (read from com.apple.keylayout.Persian and
    /// com.apple.keylayout.Russian with UCKeyTranslate; `persianLayoutTypesThese` checks them
    /// where the layout is installed). Nothing switches the Mac's input source.
    @MainActor
    struct ShortcutKeyTests {
        /// A key as a layout sends it: `typed` with the modifiers held, `plain` with Shift at most.
        private func key(
            _ typed: String, _ plain: String, code: UInt16, _ modifiers: NSEvent.ModifierFlags = .command,
            type: NSEvent.EventType = .keyDown
        ) throws -> NSEvent {
            try #require(
                NSEvent.keyEvent(
                    with: type, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: 0,
                    context: nil, characters: typed, charactersIgnoringModifiers: plain, isARepeat: false,
                    keyCode: code))
        }

        // Persian, key code by key code (US labels): D 2 ی, L 37 م, Z 6 ظ, V 9 د, C 8 ذ, Q 12 ض,
        // W 13 ص, 0 29 ۰, 1 18 ۱. With ⌘ held the layout types the Latin letter; with ⌥⌘, not.

        @Test func persianCommandLettersMatchTheirLatinKey() throws {
            #expect(DictateKey.isKey(try key("d", "\u{06CC}", code: 2)))
            #expect(SelectableTextView.isReplyKey(try key("l", "\u{0645}", code: 37)))
            #expect(PastedText.isUndo(try key("z", "\u{0638}", code: 6)))
            #expect(PastedAttachments.isPaste(try key("v", "\u{062F}", code: 9)))
            #expect(try key("c", "\u{0630}", code: 8).shortcutCharacters == "c")
            #expect(try key("0", "\u{06F0}", code: 29).shortcutCharacters == "0")
        }

        /// ⌘D held while talking: let go of D after ⌘, and the key-up types ی with nothing held.
        @Test func persianDLetGoStillStopsDictation() throws {
            let up = try key("\u{06CC}", "\u{06CC}", code: 2, [], type: .keyUp)
            #expect(up.shortcutCharacters(latin: Self.us) == "d")
        }

        /// ⌥⌘1 in the ⌥Space panel: Persian types ء with ⌥⌘ and ۱ without, so only the Latin
        /// layout's key says 1.
        @Test func persianOptionCommandDigitsFollowTheLatinLayout() throws {
            let event = try key("\u{0621}", "\u{06F1}", code: 18, [.command, .option])
            #expect(ScreenGrab.forKey(event.shortcutCharacters(latin: Self.us)) == .frontWindow)
        }

        /// Remote control keeps ⌘Q and ⌘W for the app on Persian too, and sends ⌘C as C.
        @Test func persianScreenControlKeys() throws {
            #expect(CanvasView.staysWithTheApp(try key("q", "\u{0636}", code: 12)))
            #expect(CanvasView.staysWithTheApp(try key("w", "\u{0635}", code: 13)))
            #expect(!CanvasView.staysWithTheApp(try key("c", "\u{0630}", code: 8)))
            #expect(CanvasView.keysym(for: try key("c", "\u{0630}", code: 8)) == Keysym(character: "c"))
        }

        @Test func russianCommandLettersMatchTheirLatinKey() throws {
            #expect(DictateKey.isKey(try key("d", "\u{0432}", code: 2)))
            #expect(PastedText.isUndo(try key("z", "\u{044F}", code: 6)))
            #expect(PastedAttachments.isPaste(try key("v", "\u{043C}", code: 9)))
        }

        /// Latin layouts keep the labelled key: on AZERTY Z sits at US W (13) and W at US Z (6);
        /// on Dvorak D sits at US H (4), L at US P (35), Z at US / (44), V at US . (47).
        @Test func latinLayoutsFollowTheLabelledKey() throws {
            #expect(DictateKey.isKey(try key("d", "d", code: 2)))
            #expect(SelectableTextView.isReplyKey(try key("l", "l", code: 37)))
            #expect(PastedText.isUndo(try key("z", "z", code: 6)))

            #expect(PastedText.isUndo(try key("z", "z", code: 13)))
            #expect(!PastedText.isUndo(try key("w", "w", code: 6)))
            #expect(DictateKey.isKey(try key("d", "d", code: 2)))

            #expect(DictateKey.isKey(try key("d", "d", code: 4)))
            #expect(!DictateKey.isKey(try key("e", "e", code: 2)))
            #expect(SelectableTextView.isReplyKey(try key("l", "l", code: 35)))
            #expect(!SelectableTextView.isReplyKey(try key("n", "n", code: 37)))
            #expect(PastedText.isUndo(try key("z", "z", code: 44)))
            #expect(!PastedText.isUndo(try key(";", ";", code: 6)))
            #expect(PastedAttachments.isPaste(try key("v", "v", code: 47)))
            #expect(!PastedAttachments.isPaste(try key("k", "k", code: 9)))
        }

        /// Shortcuts keep their modifiers: ⌘⇧L isn't ⌘L, and ⌥⌘Z isn't ⌘Z, on any layout.
        @Test func otherModifiersStillCount() throws {
            #expect(!SelectableTextView.isReplyKey(try key("l", "\u{0645}", code: 37, [.command, .shift])))
            #expect(!PastedText.isUndo(try key("=", "\u{0638}", code: 6, [.command, .option])))
            #expect(!SelectableTextView.isReplyKey(try key("\u{0645}", "\u{0645}", code: 37, [])))
        }

        /// Persian approval keys: the digit row types ۱ and ۲.
        @Test func persianDigitsAnswerApprovals() {
            var picked: [ApprovalPrompt.Choice] = []
            let approval = ApprovalPrompt(
                id: "a1", sessionID: "s", command: "ls", description: "", choices: [.once, .session])
            let keys = ApprovalKeys(approval) { picked.append($0) }
            #expect(keys?.pick("\u{06F1}") == true)
            #expect(keys?.pick("\u{06F2}") == true)
            #expect(keys?.pick("\u{06F3}") == false)
            #expect(picked == [.once, .deny])
        }

        /// The fixtures above, from the layouts themselves, read without selecting them.
        @Test(.enabled(if: Self.layout("com.apple.keylayout.Persian") != nil))
        func persianLayoutTypesThese() throws {
            let persian = try #require(Self.layout("com.apple.keylayout.Persian"))
            func typed(_ code: UInt16, command: Bool = false) -> String? {
                ShortcutKey.characters(keyCode: code, shift: false, command: command, layout: persian)
            }
            let fixtures: [(UInt16, String, String)] = [
                (2, "\u{06CC}", "d"), (37, "\u{0645}", "l"), (6, "\u{0638}", "z"), (9, "\u{062F}", "v"),
                (8, "\u{0630}", "c"), (12, "\u{0636}", "q"), (13, "\u{0635}", "w"), (29, "\u{06F0}", "0"),
                (18, "\u{06F1}", "1"),
            ]
            for (code, plain, command) in fixtures {
                #expect(typed(code) == plain)
                #expect(typed(code, command: true) == command)
            }
        }

        /// Persian-ISIRI 2901, the owner's second layout: D's key types ی, and d only with ⌘ held,
        /// so main's `charactersIgnoringModifiers == "d"` never saw ⌘D there.
        @Test(.enabled(if: Self.layout("com.apple.keylayout.Persian-ISIRI2901") != nil))
        func isiriCommandDMatches() throws {
            let isiri = try #require(Self.layout("com.apple.keylayout.Persian-ISIRI2901"))
            let plain = try #require(ShortcutKey.characters(keyCode: 2, shift: false, command: false, layout: isiri))
            let command = try #require(ShortcutKey.characters(keyCode: 2, shift: false, command: true, layout: isiri))
            #expect(plain == "\u{06CC}")
            #expect(command == "d")
            let event = try key(command, plain, code: 2)
            #expect(event.charactersIgnoringModifiers?.lowercased() != "d")
            #expect(DictateKey.isKey(event))
        }

        @Test(.enabled(if: Self.layout("com.apple.keylayout.US") != nil))
        func usLayoutTranslates() throws {
            let us = try #require(Self.layout("com.apple.keylayout.US"))
            #expect(ShortcutKey.characters(keyCode: 2, shift: false, command: false, layout: us) == "d")
            #expect(ShortcutKey.characters(keyCode: 18, shift: false, command: false, layout: us) == "1")
            #expect(ShortcutKey.characters(keyCode: 24, shift: true, command: false, layout: us) == "+")
        }

        private static func us(_ code: UInt16, _ shift: Bool) -> String? {
            [2: "d", 18: "1", 37: "l", 6: "z", 9: "v", 8: "c"][code]
        }

        nonisolated static func layout(_ id: String) -> TISInputSource? {
            let filter = [kTISPropertyInputSourceID: id] as CFDictionary
            let list = TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource]
            return list?.first
        }
    }
#endif
