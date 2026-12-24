#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The call's settings sit over the chat, right edge on the box's and 8 pt above it, at any size.
    @MainActor struct TrayPopUpTests {
        @MainActor final class Frames {
            var box = CGRect.null
            var panel = CGRect.null
        }

        private func frame(_ set: @escaping (CGRect) -> Void) -> some View {
            GeometryReader { proxy in
                Color.clear.onAppear { set(proxy.frame(in: .named("pane"))) }
            }
        }

        @Test(arguments: [(CGFloat(80), CGFloat(200)), (130, 320), (44, 500)])
        func goesAboveTheBoxRightEdgeOnItsRight(box: CGFloat, panel: CGFloat) {
            let frames = Frames()
            let content = AnyView(
                Color.red.frame(width: 360, height: panel).background(frame { frames.panel = $0 }))
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 448, height: 900), styleMask: [.borderless], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: VStack {
                    Spacer()
                    Color.blue.frame(height: box).background(frame { frames.box = $0 }).popUp(content)
                        .padding(.horizontal, 16)
                }
                .frame(width: 448, height: 900)
                .coordinateSpace(.named("pane")))
            for _ in 0..<4 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            window.contentView = nil
            #expect(frames.panel.size == CGSize(width: 360, height: panel))
            #expect(abs(frames.panel.maxX - frames.box.maxX) < 0.5)
            #expect(abs(frames.panel.maxY - (frames.box.minY - 8)) < 0.5)
        }
    }
#endif
