#if os(iOS)
    import HermesKit
    import SwiftUI
    import UIKit

    /// Where each shown link sits, written by the renderer and read by touch. The renderer may
    /// run off the main thread, so this holds only a lock and plain values.
    final class InlineLinkLayoutStore: @unchecked Sendable {
        private let lock = NSLock()
        private var lines: [InlineLinkHit.Line] = []
        private var drawn: [String: InlineLinkDisplay.Drawn] = [:]

        /// Called on the main queue when the laid-out links change, so VoiceOver's elements
        /// are rebuilt from the rectangles the renderer just wrote.
        var onLayout: (() -> Void)?

        func replace(lines: [InlineLinkHit.Line], drawn: [String: InlineLinkDisplay.Drawn]) {
            lock.lock()
            let changed = self.lines != lines
            self.lines = lines
            self.drawn = drawn
            lock.unlock()
            guard changed else { return }
            DispatchQueue.main.async { [weak self] in self?.onLayout?() }
        }

        func snapshot() -> (lines: [InlineLinkHit.Line], drawn: [String: InlineLinkDisplay.Drawn]) {
            lock.lock()
            defer { lock.unlock() }
            return (lines, drawn)
        }
    }

    /// Link rectangles in window space, so the message's long press can refuse a touch that
    /// started on a link.
    enum InlineLinkAreas {
        private static let lock = NSLock()
        nonisolated(unsafe) private static var boxes: [ObjectIdentifier: () -> [CGRect]] = [:]

        static func register(_ view: UIView, rects: @escaping () -> [CGRect]) {
            lock.lock()
            boxes[ObjectIdentifier(view)] = rects
            lock.unlock()
        }

        static func unregister(_ view: UIView) {
            lock.lock()
            boxes.removeValue(forKey: ObjectIdentifier(view))
            lock.unlock()
        }

        @MainActor static func contains(_ touch: UITouch) -> Bool {
            guard let window = touch.window else { return false }
            let point = touch.location(in: window)
            lock.lock()
            let readers = Array(boxes.values)
            lock.unlock()
            return readers.contains { reader in reader().contains { $0.contains(point) } }
        }
    }

    /// Draws icons, underlines and the pressed fill from the text's layout. No main-actor state.
    struct InlineLinkRenderer: TextRenderer {
        var store: InlineLinkLayoutStore
        var drawn: [String: InlineLinkDisplay.Drawn]
        var size: CGFloat
        var ink: Color
        var dark: Bool
        var pressed: String?
        var states: [TrackedLink: TrackedLinkStatus]

        func draw(layout: Text.Layout, in context: inout GraphicsContext) {
            let metrics = InlineLinkDisplay.Metrics(size: size)
            let font = UIFont.systemFont(ofSize: size)
            var lines: [InlineLinkHit.Line] = []
            for line in layout {
                let midY = InlineLinkHit.bandCenter(
                    originY: line.origin.y, typographic: line.typographicBounds.rect)
                var byId: [String: CGRect] = [:]
                var baselines: [String: CGFloat] = [:]
                for run in line {
                    guard let mark = run[InlineLinkRunAttribute.self] else { continue }
                    let rect = run.typographicBounds.rect
                    byId[mark.id] = byId[mark.id].map { $0.union(rect) } ?? rect
                    let baseline = rect.maxY - run.typographicBounds.descent
                    baselines[mark.id] = baselines[mark.id] ?? baseline
                }
                // The fill sits behind the icon and the label.
                for (id, rect) in byId {
                    let padded = rect.insetBy(dx: -metrics.touchPad, dy: 0)
                    lines.append(
                        InlineLinkHit.Line(
                            id: id, rect: padded, midY: midY, height: line.typographicBounds.rect.height))
                    if pressed == id, let baseline = baselines[id] {
                        let fill = ink.opacity(dark ? 0.16 : 0.15)
                        let box = CGRect(
                            x: padded.minX, y: baseline - metrics.pressAbove, width: padded.width,
                            height: metrics.pressAbove + metrics.pressBelow)
                        context.fill(
                            Path(roundedRect: box, cornerRadius: 4), with: .color(fill))
                    }
                }
                for run in line {
                    if let mark = run[InlineLinkRunAttribute.self], mark.role == .icon {
                        let rect = run.typographicBounds.rect
                        let baseline = rect.maxY - run.typographicBounds.descent
                        // The image holds the slot; the parent ink would paint it, so the
                        // state colour is drawn here.
                        drawIcon(
                            mark, in: rect, baseline: baseline, metrics: metrics, font: font,
                            context: &context)
                        continue
                    }
                    context.draw(run)
                    if let mark = run[InlineLinkRunAttribute.self], mark.role == .label {
                        drawUnderline(run, metrics: metrics, context: &context)
                    }
                }
            }
            store.replace(lines: lines, drawn: drawn)
        }

        private func drawIcon(
            _ mark: InlineLinkRunAttribute, in rect: CGRect, baseline: CGFloat,
            metrics: InlineLinkDisplay.Metrics, font: UIFont, context: inout GraphicsContext
        ) {
            let made = drawn[mark.id]?.link
            let status = made?.tracked.flatMap { states[$0] }
            let color =
                made.map { InlineLinkDisplay.color(for: $0, status: status, mine: mark.mine, ink: ink) }
                ?? Theme.secondaryInk
            let middle = metrics.middle(of: mark.label, cap: font.capHeight, xHeight: font.xHeight)
            context.drawLayer { layer in
                let symbol = Text(Image(systemName: mark.symbol))
                    .font(.system(size: metrics.symbol, weight: mark.weight))
                    .foregroundStyle(color)
                let resolved = layer.resolve(symbol)
                let drawn = resolved.measure(in: CGSize(width: 80, height: 80))
                // The slot is as wide as the widest ink. Each symbol's ink ends one gap
                // before the label, so a narrow arrow leaves the same gap as a globe.
                let ink = InlineLinkDisplay.symbolInk(
                    of: mark.symbol, size: metrics.size, pull: mark.weight == .semibold)
                let scale = ink.imageWidth > 0 ? drawn.width / ink.imageWidth : 1
                let inkRight = (ink.minX + ink.width) * scale
                let origin = CGPoint(
                    x: rect.maxX - metrics.gap - inkRight, y: baseline - middle - drawn.height / 2)
                layer.draw(resolved, at: origin, anchor: .topLeading)
            }
        }

        private func drawUnderline(
            _ run: Text.Layout.Run, metrics: InlineLinkDisplay.Metrics, context: inout GraphicsContext
        ) {
            let rect = run.typographicBounds.rect
            let baseline = run.typographicBounds.rect.maxY - run.typographicBounds.descent
            let top = baseline + metrics.underlineTop
            let underline = CGRect(
                x: rect.minX, y: top, width: rect.width, height: metrics.underlineThickness)
            context.fill(Path(underline), with: .color(ink.opacity(dark ? 0.42 : 0.38)))
        }
    }

    /// A reply's words on iPhone: shortened links, per-link touch, and Find's marks.
    struct InlineLinkReplyText: View {
        let text: AttributedString
        var ink: Color = Theme.ink
        var mine = false
        var inCell = false
        var size: CGFloat? = nil
        var highlight: FindHighlight? = nil
        @Environment(\.messageTextSize) private var messageSize
        @Environment(\.colorScheme) private var scheme
        @Environment(\.openURL) private var openURL
        @State private var states: [TrackedLink: TrackedLinkStatus] = [:]
        @State private var pressed: String?
        @State private var store = InlineLinkLayoutStore()
        /// Bumped when the renderer writes new link rectangles, so the spoken links rebuild.
        @State private var layoutEpoch = 0

        var body: some View {
            let size = size ?? messageSize
            let shown = marked(
                InlineLinkDisplay.shown(text, size: size, ink: ink, mine: mine, inCell: inCell, states: states))
            let drawn = drawnMap(shown)
            let reading = InlineLinkDisplay.reading(shown)
            composed(shown, drawn: drawn, size: size)
                .textRenderer(
                    InlineLinkRenderer(
                        store: store, drawn: drawn, size: size, ink: ink, dark: scheme == .dark,
                        pressed: pressed, states: states)
                )
                // A label left the stored string, isolate marks and all, as the static text
                // VoiceOver reads. The representation replaces that text; the links follow it.
                .accessibilityRepresentation {
                    Text(verbatim: reading)
                }
                .overlay {
                    InlineLinkTouchCatcher(
                        store: store, pressed: $pressed, openURL: openURL, states: states, size: size
                    )
                    .accessibilityHidden(true)
                }
                .overlay {
                    InlineLinkSpokenLinks(
                        store: store, reading: reading, openURL: openURL, epoch: layoutEpoch)
                }
                .onAppear {
                    store.onLayout = { layoutEpoch += 1 }
                    // The renderer may have written the rectangles before this callback was set.
                    layoutEpoch += 1
                }
                .modifier(InlineLinkLookup(links: links(in: text), states: $states))
        }

        private func marked(_ text: AttributedString) -> AttributedString {
            highlight.map { $0.marked(text) } ?? text
        }

        private func drawnMap(_ text: AttributedString) -> [String: InlineLinkDisplay.Drawn] {
            var map: [String: InlineLinkDisplay.Drawn] = [:]
            for run in text.runs {
                guard let value = run[WrittenLinkAttribute.self] else { continue }
                let id = value.url.absoluteString + "\u{1E}" + value.written
                if map[id] == nil {
                    map[id] = InlineLinkDisplay.drawn(
                        url: value.url, written: value.written, inCell: inCell,
                        status: TrackedLink(url: value.url).flatMap { states[$0] }, mine: mine)
                }
            }
            return map
        }

        /// The reply's text, with each icon slot replaced by the symbol image the Mac draws.
        private func composed(
            _ text: AttributedString, drawn: [String: InlineLinkDisplay.Drawn], size: CGFloat
        ) -> Text {
            var result = Text(verbatim: "")
            for run in text.runs {
                if let mark = run[InlineLinkRunKey.self], mark.role == .icon {
                    result =
                        result
                        + Text(Image(uiImage: slotImage(size: size)))
                        .foregroundStyle(.clear)
                        .customAttribute(mark)
                } else if let mark = run[InlineLinkRunKey.self] {
                    // Text turns a `.link` into its own VoiceOver link, named with the isolate
                    // marks. The overlay opens this link, so the run keeps no address.
                    result = result + Text(withoutLink(text[run.range])).customAttribute(mark)
                } else {
                    result = result + Text(AttributedString(text[run.range]))
                }
            }
            return result
        }

        private func links(in text: AttributedString) -> [TrackedLink] {
            var found: [TrackedLink] = []
            InlineLink.tracked(in: text, into: &found, limit: InlineLink.lookups)
            return found
        }

        /// The run as drawn, without the address Text would offer as a link of its own.
        private func withoutLink(_ slice: AttributedSubstring) -> AttributedString {
            var piece = AttributedString(slice)
            piece.link = nil
            return piece
        }

        /// A clear image as wide as the reserved slot, so every label starts at one distance.
        private func slotImage(size: CGFloat) -> UIImage {
            let slot = InlineLinkDisplay.reservedSlot(size: size)
            let height = InlineLinkDisplay.Metrics(size: size).box
            let format = UIGraphicsImageRendererFormat.preferred()
            format.opaque = false
            return UIGraphicsImageRenderer(size: CGSize(width: slot, height: height), format: format).image { _ in }
        }
    }

    /// Takes a tap or a hold that starts on a link; other touches fall through.
    private struct InlineLinkTouchCatcher: UIViewRepresentable {
        var store: InlineLinkLayoutStore
        @Binding var pressed: String?
        var openURL: OpenURLAction
        var states: [TrackedLink: TrackedLinkStatus]
        var size: CGFloat

        func makeUIView(context: Context) -> Catcher {
            let view = Catcher()
            view.store = store
            view.openURL = openURL
            view.states = states
            view.size = size
            view.onPress = { pressed = $0 }
            return view
        }

        func updateUIView(_ view: Catcher, context: Context) {
            view.store = store
            view.openURL = openURL
            view.states = states
            view.size = size
            view.onPress = { pressed = $0 }
        }

        final class Catcher: UIView, UIContextMenuInteractionDelegate {
            var store: InlineLinkLayoutStore?
            var openURL: OpenURLAction?
            var states: [TrackedLink: TrackedLinkStatus] = [:]
            var size: CGFloat = 17
            var onPress: ((String?) -> Void)?
            private var opener = InlineLinkOpen()
            /// The menu is up, or about to be: the fill stays until it is on screen.
            private var menuUp = false

            override init(frame: CGRect) {
                super.init(frame: frame)
                backgroundColor = .clear
                isAccessibilityElement = false
                accessibilityElementsHidden = true
                addInteraction(UIContextMenuInteraction(delegate: self))
                let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
                addGestureRecognizer(tap)
            }

            required init?(coder: NSCoder) { nil }

            override func didMoveToWindow() {
                super.didMoveToWindow()
                if window == nil {
                    InlineLinkAreas.unregister(self)
                } else {
                    InlineLinkAreas.register(self) { [weak self] in self?.windowRects() ?? [] }
                }
            }

            override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
                hit(point) != nil
            }

            override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
                super.touchesBegan(touches, with: event)
                opener.touchDown()
                if let point = touches.first?.location(in: self) { onPress?(hit(point)) }
            }

            override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
                super.touchesEnded(touches, with: event)
                if !menuUp { onPress?(nil) }
            }

            override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
                super.touchesCancelled(touches, with: event)
                // The menu takes the touch over: keep the fill until it is on screen.
                if !menuUp { onPress?(nil) }
            }

            override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
                super.touchesMoved(touches, with: event)
                guard let point = touches.first?.location(in: self), hit(point) == nil else { return }
                onPress?(nil)
            }

            @objc private func tapped(_ gesture: UITapGestureRecognizer) {
                guard gesture.state == .ended, let id = hit(gesture.location(in: self)),
                    opener.open(), let drawn = store?.snapshot().drawn[id]
                else { return }
                openURL?(drawn.url)
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint
            ) -> UIContextMenuConfiguration? {
                guard let id = hit(location), let drawn = store?.snapshot().drawn[id] else { return nil }
                menuUp = true
                onPress?(id)
                return UIContextMenuConfiguration(identifier: id as NSString, previewProvider: nil) { _ in
                    let header = InlineLinkDisplay.menuHeader(
                        url: drawn.url, written: drawn.written,
                        status: drawn.link?.tracked.flatMap { self.states[$0] })
                    let open = UIAction(title: String(localized: "Open Link"), image: UIImage(systemName: "safari")) {
                        [weak self] _ in
                        self?.openURL?(drawn.url)
                    }
                    let copy = UIAction(
                        title: String(localized: "Copy Link"), image: UIImage(systemName: "doc.on.doc")
                    ) { _ in
                        UIPasteboard.general.url = drawn.url
                    }
                    let title = header.detail.isEmpty ? header.title : header.title + "\n" + header.detail
                    return UIMenu(title: title, children: [open, copy])
                }
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction,
                previewForHighlightingMenuWithConfiguration configuration: UIContextMenuConfiguration
            ) -> UITargetedPreview? {
                lift(configuration)
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction,
                previewForDismissingMenuWithConfiguration configuration: UIContextMenuConfiguration
            ) -> UITargetedPreview? {
                lift(configuration)
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction, willDisplayMenuFor configuration: UIContextMenuConfiguration,
                animator: (any UIContextMenuInteractionAnimating)?
            ) {
                // The fill stays through the lift; it goes once the menu is on screen.
                if let animator {
                    animator.addCompletion { [weak self] in self?.onPress?(nil) }
                } else {
                    onPress?(nil)
                }
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration,
                animator: (any UIContextMenuInteractionAnimating)?
            ) {
                menuUp = false
                onPress?(nil)
            }

            /// The icon and label, lifted as a rounded platter. The catcher itself is clear, so the
            /// preview snapshots the view that draws the reply and shows only the link. The window
            /// cannot be that view: a targeted preview needs a container.
            private func lift(_ configuration: UIContextMenuConfiguration) -> UITargetedPreview? {
                guard let id = Self.linkID(configuration), var host = superview else { return nil }
                while let parent = host.superview, !(parent is UIWindow) { host = parent }
                let rects = store?.snapshot().lines.filter { $0.id == id }.map(\.rect) ?? []
                guard !rects.isEmpty else { return nil }
                let path = UIBezierPath()
                for rect in rects {
                    path.append(UIBezierPath(roundedRect: convert(rect, to: host), cornerRadius: 4))
                }
                let parameters = UIPreviewParameters()
                parameters.backgroundColor = .clear
                parameters.visiblePath = path
                return UITargetedPreview(view: host, parameters: parameters)
            }

            private static func linkID(_ configuration: UIContextMenuConfiguration) -> String? {
                if let id = configuration.identifier as? String { return id }
                return (configuration.identifier as? NSString).map(String.init)
            }

            private func hit(_ point: CGPoint) -> String? {
                guard let store else { return nil }
                let lines = store.snapshot().lines
                return InlineLinkHit.link(
                    at: point, lines: lines, band: InlineLinkDisplay.Metrics(size: size).band)
            }

            private func windowRects() -> [CGRect] {
                guard let store, let window else { return [] }
                let band = InlineLinkDisplay.Metrics(size: size).band
                return store.snapshot().lines.map { line in
                    let rect = CGRect(
                        x: line.rect.minX, y: line.midY - band / 2, width: line.rect.width, height: band)
                    return convert(rect, to: window)
                }
            }
        }
    }
#endif
