#if os(macOS)
    import SwiftUI

    /// The Mac call settings: an opaque panel with an arrow on the gear. Footer pop-ups keep
    /// `PopUpPanel`'s glass; this chrome is only for the call.
    struct CallSettingsPopUp<Content: View>: View {
        /// Distance from the panel's right edge to the gear's centre.
        var gearFromTrailing: CGFloat?
        @ViewBuilder let content: Content
        @State private var panelWidth: CGFloat = 444

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: 10)
            VStack(spacing: 0) {
                content
                    .frame(width: 444)
                    .background(Theme.callPanelFill, in: shape)
                    .overlay { shape.strokeBorder(Theme.cardOnGlassEdge, lineWidth: 1).allowsHitTesting(false) }
                    // The arrow hangs below the body, so the body's bottom is what sits 8 pt above the tray.
                    .overlay(alignment: .bottom) {
                        CallPopUpArrow()
                            .fill(Theme.callPanelFill)
                            .frame(width: 20, height: 9)
                            .overlay {
                                CallPopUpArrow().stroke(Theme.cardOnGlassEdge, lineWidth: 1)
                            }
                            .offset(x: arrowOffset, y: 9)
                    }
                    .shadow(color: .black.opacity(0.28), radius: 16, y: 6)
            }
            .background {
                GeometryReader { proxy in
                    Color.clear
                        .onAppear { remember(proxy) }
                        .onChange(of: proxy.frame(in: .global).minX) { _, _ in remember(proxy) }
                }
            }
        }

        private var arrowOffset: CGFloat {
            // The arrow is laid out on the panel's centre; shift it onto the gear.
            let fromTrailing = gearFromTrailing ?? 70
            return panelWidth / 2 - fromTrailing
        }

        private func remember(_ proxy: GeometryProxy) {
            panelWidth = proxy.size.width
        }
    }

    /// 20 × 9, tip at the bottom centre.
    struct CallPopUpArrow: Shape {
        func path(in rect: CGRect) -> Path {
            var path = Path()
            path.move(to: CGPoint(x: rect.midX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
            path.closeSubpath()
            return path
        }
    }
#endif
