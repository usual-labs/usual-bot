#if os(macOS)
    import AppKit

    /// What the sidebar footer does with a key or a click in its window while it watches (a pop-up
    /// open, or the mouse-up of the click that closed one), apart from the view so tests can drive it.
    enum FooterEvents {
        enum Input: Equatable {
            case key(code: UInt16, modifiers: NSEvent.ModifierFlags)
            /// `inside`: on the footer or the pop-up, whose own buttons and rows take it.
            case mouseDown(inside: Bool)
            case mouseUp
        }

        enum Outcome: Equatable {
            /// The event goes on to the app.
            case pass
            /// Kept from the app, doing nothing else: the mouse-up of a click that closed the
            /// pop-up, or Return with no row lit while a pop-up is open.
            case swallow
            /// The pop-up closes, and the event is kept from the app.
            case close
            case highlight(String)
            /// Return or Enter, with or without modifiers: the highlighted row, by its place in
            /// `ids`, runs.
            case run(Int)
        }

        /// What's lit once the pointer comes onto a row or leaves it: the row it's on, or what Up and
        /// Down lit when it leaves another. One value, which the rows draw and Return runs.
        static func hover(_ id: String, inside: Bool, highlighted: String?) -> String? {
            inside ? id : highlighted == id ? nil : highlighted
        }

        static func outcome(
            of input: Input, isOpen: Bool, closedByClick: Bool, ids: [String], highlighted: String?
        ) -> Outcome {
            switch input {
            case .mouseUp:
                return closedByClick ? .swallow : .pass
            case .mouseDown(let inside):
                // As a system menu does: a click elsewhere in the window only closes it.
                return isOpen && !inside ? .close : .pass
            case .key(let code, let modifiers):
                guard isOpen else { return .pass }
                let index = highlighted.flatMap { ids.firstIndex(of: $0) }
                // ⌘↑, ⌥↓ and the like are the message box's or a menu's: only bare keys are ours.
                let bare = modifiers.intersection([.command, .option, .control, .shift]).isEmpty
                switch code {
                case 53:  // Esc
                    return .close
                case 125 where bare && !ids.isEmpty:  // Down
                    return .highlight(ids[index.map { min($0 + 1, ids.count - 1) } ?? 0])
                case 126 where bare && !ids.isEmpty:  // Up
                    return .highlight(ids[index.map { max($0 - 1, 0) } ?? ids.count - 1])
                case 36, 76:  // Return, Enter, bare or with modifiers
                    // An open pop-up holds Return: with no row lit it does nothing, and never
                    // sends the message box's draft.
                    return index.map(Outcome.run) ?? .swallow
                default:
                    // Anything else goes on, to the message box or a shortcut.
                    return .pass
                }
            }
        }
    }
#endif
