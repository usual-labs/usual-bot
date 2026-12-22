#if os(macOS)
    import AppKit

    /// The only way a test makes a window it puts a text field or text view in focus in.
    ///
    /// As a field takes focus, AppKit's AutoFill queues work on the main run loop for that field
    /// and its window, and another test's run loop may run it later (`ComposerRoomTests.settle()`
    /// on CI). By then a freed window aborted the run ("Cannot form weak reference to …
    /// NSWindow"), and a window or field already gone threw ("this method is supposed to only be
    /// invoked on top level items", from `previousValidKeyView`). So these windows, and what's in
    /// them, stay until the process ends: never close one, and never take its field out of it.
    @MainActor enum FocusWindow {
        private static var kept: [NSWindow] = []

        /// An offscreen window kept for the rest of the run.
        static func make(width: CGFloat, height: CGFloat, style: NSWindow.StyleMask = [.titled]) -> NSWindow {
            TestLoad.startIfAsked()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: height), styleMask: style, backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            kept.append(window)
            return window
        }
    }
#endif
