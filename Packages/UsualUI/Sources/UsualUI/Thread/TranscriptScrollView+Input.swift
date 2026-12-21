#if os(macOS)
    import AppKit

    /// The keys that go to the newest message, and where the pointer is.
    extension TranscriptScrollView {
        // MARK: Keys

        /// End and ⌘↓ mean the newest message. From the scroll view itself, or passed up from the
        /// messages (`doCommand`, a message's text).
        override func scrollToEndOfDocument(_ sender: Any?) {
            toNewest()
        }

        override func moveToEndOfDocument(_ sender: Any?) {
            scrollToEndOfDocument(sender)
        }

        override func keyDown(with event: NSEvent) {
            if Self.goesToEnd(event) {
                scrollToEndOfDocument(nil)
            } else {
                super.keyDown(with: event)
            }
        }

        /// End, or ⌘↓.
        nonisolated static func goesToEnd(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .shift, .option, .control])
            return (event.keyCode == 119 && modifiers.isEmpty) || (event.keyCode == 125 && modifiers == .command)
        }

        // MARK: Pointer

        override func mouseEntered(with event: NSEvent) {
            pointerInside = true
            point()
        }

        override func mouseMoved(with event: NSEvent) { point() }

        override func mouseExited(with event: NSEvent) {
            pointerInside = false
            point()
        }

        /// Tells the messages where the pointer is: nowhere over the bars the conversation
        /// scrolls under. Not during a scroll, when each message passing under it would show its
        /// bar (`ConversationPointer.holds`).
        func point() {
            guard !isLive else { return }
            pointer.holds = false
            guard pointerInside, shown, let window else {
                pointer.location = nil
                return
            }
            let place = convert(window.mouseLocationOutsideOfEventStream, from: nil)
            let top = isFlipped ? insets.top : insets.bottom
            let inSight = CGRect(
                x: bounds.minX, y: bounds.minY + top, width: bounds.width,
                height: bounds.height - insets.top - insets.bottom)
            pointer.location = inSight.contains(place) ? document.convert(place, from: self) : nil
        }

        /// The same once this pass is over: SwiftUI's views can't change while it lays them out,
        /// which is when it says the content's height and whether the chat is shown.
        func pointSoon() {
            guard !pointsSoon else { return }
            pointsSoon = true
            DispatchQueue.main.async { [weak self] in
                self?.pointsSoon = false
                self?.point()
            }
        }
    }
#endif
