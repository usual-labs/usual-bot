#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// The sidebar footer's keys and clicks (`FooterEvents`), driven as `SidebarFooter.handle` does,
    /// against the menu's rows while online.
    struct FooterEventsTests {
        let rows = ["gateways", "routines", "settings"]

        /// The footer's own state, changed by outcomes as `SidebarFooter.handle` changes it.
        struct Footer {
            var isOpen = true
            var highlighted: String?
            var closedByClick = false
            var ran: [Int] = []

            mutating func send(_ input: FooterEvents.Input, ids: [String]) -> FooterEvents.Outcome {
                let outcome = FooterEvents.outcome(
                    of: input, isOpen: isOpen, closedByClick: closedByClick, ids: ids, highlighted: highlighted)
                switch input {
                case .key: break
                case .mouseDown: closedByClick = outcome == .close
                case .mouseUp: closedByClick = false
                }
                switch outcome {
                case .pass, .swallow: break
                case .close: isOpen = false; highlighted = nil
                case .highlight(let id): highlighted = id
                case .run(let index): ran.append(index)
                }
                return outcome
            }

            mutating func hover(_ id: String, _ inside: Bool) {
                highlighted = FooterEvents.hover(id, inside: inside, highlighted: highlighted)
            }
        }

        static let down = FooterEvents.Input.key(code: 125, modifiers: [])
        static let returnKey = FooterEvents.Input.key(code: 36, modifiers: [])

        @Test func aClickOutsideAnOpenPopUpOnlyClosesItAndItsMouseUpGoesNowhere() {
            var footer = Footer()
            #expect(footer.send(.mouseDown(inside: false), ids: rows) == .close)
            #expect(!footer.isOpen)
            #expect(footer.send(.mouseUp, ids: rows) == .swallow)
            // The next click is the app's again, down and up.
            #expect(footer.send(.mouseDown(inside: false), ids: rows) == .pass)
            #expect(footer.send(.mouseUp, ids: rows) == .pass)
        }

        @Test func withNothingOpenAClickGoesOn() {
            var footer = Footer(isOpen: false)
            #expect(footer.send(.mouseDown(inside: false), ids: []) == .pass)
            #expect(footer.send(.mouseUp, ids: []) == .pass)
            #expect(footer.send(Self.returnKey, ids: []) == .pass)
        }

        @Test func aClickOnTheFooterOrThePopUpIsItsButtonsAndRows() {
            var footer = Footer()
            #expect(footer.send(.mouseDown(inside: true), ids: rows) == .pass)
            #expect(footer.send(.mouseUp, ids: rows) == .pass)
            #expect(footer.isOpen)
        }

        @Test func downDownReturnRunsTheSecondRow() {
            var footer = Footer()
            #expect(footer.send(Self.down, ids: rows) == .highlight("gateways"))
            #expect(footer.send(Self.down, ids: rows) == .highlight("routines"))
            #expect(footer.send(Self.returnKey, ids: rows) == .run(1))
            #expect(footer.ran == [1])
        }

        @Test func returnRunsOnlyWhatIsLitAfterThePointerCrossesTheRows() {
            var footer = Footer()
            _ = footer.send(Self.down, ids: rows)
            _ = footer.send(Self.down, ids: rows)
            // On its way out the pointer crosses Settings: lit while it's there, then nothing.
            footer.hover("settings", true)
            #expect(footer.highlighted == "settings")
            footer.hover("settings", false)
            #expect(footer.highlighted == nil)
            // With nothing lit, an open pop-up holds Return: nothing runs, and it stays open.
            #expect(footer.send(Self.returnKey, ids: rows) == .swallow)
            #expect(footer.ran.isEmpty)
            #expect(footer.isOpen)
        }

        @Test func leavingARowThatIsNotLitKeepsWhatTheKeysLit() {
            var footer = Footer()
            _ = footer.send(Self.down, ids: rows)
            _ = footer.send(Self.down, ids: rows)
            // An exit from a row the keys have since moved off.
            footer.hover("gateways", false)
            #expect(footer.highlighted == "routines")
            #expect(footer.send(Self.returnKey, ids: rows) == .run(1))
        }

        @Test func keysWithAModifierAndOtherKeysGoOn() {
            var footer = Footer()
            #expect(footer.send(.key(code: 125, modifiers: .command), ids: rows) == .pass)
            #expect(footer.send(.key(code: 126, modifiers: .option), ids: rows) == .pass)
            _ = footer.send(Self.down, ids: rows)
            #expect(footer.send(.key(code: 0, modifiers: []), ids: rows) == .pass)
            #expect(footer.send(.key(code: 53, modifiers: []), ids: rows) == .close)
        }

        /// An open pop-up holds Return: with nothing lit it does nothing, and the draft stays.
        @Test func returnWithNothingLitKeepsThePopUpOpenAndDoesNothing() {
            var footer = Footer()
            #expect(footer.send(Self.returnKey, ids: rows) == .swallow)
            #expect(footer.isOpen)
            #expect(footer.ran.isEmpty)
            #expect(footer.highlighted == nil)
        }

        @Test func returnWithARowLitRunsThatRow() {
            var footer = Footer()
            #expect(footer.send(Self.down, ids: rows) == .highlight("gateways"))
            #expect(footer.send(Self.returnKey, ids: rows) == .run(0))
            #expect(footer.ran == [0])
        }

        @Test func returnWithThePopUpClosedGoesOn() {
            var footer = Footer(isOpen: false)
            #expect(footer.send(Self.returnKey, ids: []) == .pass)
        }

        /// Keypad Enter, and Return with ⇧, ⌥ or ⌘, send from the box; an open pop-up holds them too.
        @Test func enterAndModifiedReturnAreHeldWhileThePopUpIsOpen() {
            var footer = Footer()
            #expect(footer.send(.key(code: 76, modifiers: []), ids: rows) == .swallow)
            #expect(footer.send(.key(code: 36, modifiers: .shift), ids: rows) == .swallow)
            #expect(footer.send(.key(code: 36, modifiers: .option), ids: rows) == .swallow)
            #expect(footer.send(.key(code: 36, modifiers: .command), ids: rows) == .swallow)
            #expect(footer.send(.key(code: 76, modifiers: .numericPad), ids: rows) == .swallow)
            #expect(footer.isOpen)
            #expect(footer.ran.isEmpty)
            // With a row lit they press it, as bare Return does, and still never send.
            #expect(footer.send(Self.down, ids: rows) == .highlight("gateways"))
            #expect(footer.send(.key(code: 36, modifiers: .shift), ids: rows) == .run(0))
            #expect(footer.ran == [0])
        }

        @Test func enterAndModifiedReturnGoOnOnceThePopUpIsClosed() {
            var footer = Footer(isOpen: false)
            #expect(footer.send(.key(code: 76, modifiers: []), ids: []) == .pass)
            #expect(footer.send(.key(code: 36, modifiers: .shift), ids: []) == .pass)
            #expect(footer.send(.key(code: 36, modifiers: .option), ids: []) == .pass)
            #expect(footer.send(.key(code: 36, modifiers: .command), ids: []) == .pass)
        }
    }
#endif
