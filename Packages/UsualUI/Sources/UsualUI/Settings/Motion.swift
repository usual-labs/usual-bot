import SwiftUI

#if os(macOS)
    import AppKit
#endif

extension EnvironmentValues {
    /// Looping motion stands still, as nobody can see it: in a chat kept out of sight, and in a Mac
    /// window that's covered, minimized or on another Space. `ShimmerText` and a working avatar's
    /// breathing redraw their window on every frame, which the main thread pays for either way.
    @Entry var motionPaused = false
}

/// Pauses looping motion below while the window can't be seen. iPhone stops drawing an app in
/// the background by itself.
struct OutOfSightMotion: ViewModifier {
    @State private var isVisible = true

    func body(content: Content) -> some View {
        #if os(macOS)
            content
                .transformEnvironment(\.motionPaused) { if !isVisible { $0 = true } }
                .background(WindowVisibility(isVisible: $isVisible))
        #else
            content
        #endif
    }
}

#if os(macOS)
    /// Reports whether any of the window it's in can be seen (`NSWindow.occlusionState`).
    private struct WindowVisibility: NSViewRepresentable {
        @Binding var isVisible: Bool

        func makeNSView(context: Context) -> Watcher { Watcher() }

        func updateNSView(_ view: Watcher, context: Context) {
            view.changed = { visible in if isVisible != visible { isVisible = visible } }
        }

        final class Watcher: NSView {
            var changed: (Bool) -> Void = { _ in }
            private var observer: NSObjectProtocol?

            /// Leaving the window, it stops listening.
            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if let observer { NotificationCenter.default.removeObserver(observer) }
                observer = nil
                guard let window else { return }
                observer = NotificationCenter.default.addObserver(
                    forName: NSWindow.didChangeOcclusionStateNotification, object: window, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.report() }
                }
                report()
            }

            private func report() {
                let visible = window?.occlusionState.contains(.visible) ?? true
                // Not during the update that moved this view into its window.
                DispatchQueue.main.async { [weak self] in self?.changed(visible) }
            }
        }
    }
#endif
