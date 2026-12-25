#if os(iOS)
    import SwiftUI
    import UIKit

    /// Each link as its own VoiceOver element, after the reply's words. A UIKit container on
    /// the touch view offered only some of them.
    struct InlineLinkSpokenLinks: View {
        var store: InlineLinkLayoutStore
        var reading: String
        var openURL: OpenURLAction
        var epoch: Int

        var body: some View {
            let _ = epoch
            GeometryReader { geo in
                let snapshot = store.snapshot()
                let names = Dictionary(
                    uniqueKeysWithValues: snapshot.drawn.map { ($0.key, $0.value.spoken) })
                let bounds = CGRect(origin: .zero, size: geo.size)
                let items = InlineLinkSpeech.items(
                    reading: reading, bounds: bounds, lines: snapshot.lines, names: names)
                ForEach(items.filter(\.isLink), id: \.id) { item in
                    let frame = item.frame
                    Color.clear
                        .frame(width: max(frame.width, 1), height: max(frame.height, 1))
                        .accessibilityElement()
                        .accessibilityLabel(Text(verbatim: item.name))
                        .accessibilityAddTraits(item.trait == .link ? .isLink : [])
                        .accessibilityAction {
                            if let url = snapshot.drawn[item.id]?.url { openURL(url) }
                        }
                        .accessibilityAction(named: Text("Open Link")) {
                            if let url = snapshot.drawn[item.id]?.url { openURL(url) }
                        }
                        .accessibilityAction(named: Text("Copy Link")) {
                            if let url = snapshot.drawn[item.id]?.url { UIPasteboard.general.url = url }
                        }
                        .position(x: frame.midX, y: frame.midY)
                        .allowsHitTesting(false)
                }
            }
            .allowsHitTesting(false)
        }
    }
#endif
