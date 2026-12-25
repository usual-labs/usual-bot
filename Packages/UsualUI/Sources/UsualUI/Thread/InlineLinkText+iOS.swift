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

        func replace(lines: [InlineLinkHit.Line], drawn: [String: InlineLinkDisplay.Drawn]) {
            lock.lock()
            self.lines = lines
            self.drawn = drawn
            lock.unlock()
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
                let midY = line.origin.y + line.typographicBounds.rect.height / 2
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
                let box = CGSize(width: metrics.box, height: metrics.box)
                let origin = CGPoint(
                    x: rect.minX + metrics.bearing, y: baseline - middle - metrics.box / 2)
                layer.draw(resolved, in: CGRect(origin: origin, size: box))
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

        var body: some View {
            let size = size ?? messageSize
            let shown = marked(
                InlineLinkDisplay.shown(text, size: size, ink: ink, mine: mine, inCell: inCell, states: states))
            let drawn = drawnMap(shown)
            composed(shown, drawn: drawn, size: size)
                .textRenderer(
                    InlineLinkRenderer(
                        store: store, drawn: drawn, size: size, ink: ink, dark: scheme == .dark,
                        pressed: pressed, states: states)
                )
                // The stored string holds the joiner and isolate marks; VoiceOver reads the
                // label and the link elements on the overlay instead.
                .accessibilityHidden(true)
                .overlay {
                    InlineLinkTouchCatcher(
                        store: store, pressed: $pressed, openURL: openURL, states: states, size: size,
                        reading: InlineLinkDisplay.reading(shown))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: InlineLinkDisplay.reading(shown)))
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
            let metrics = InlineLinkDisplay.Metrics(size: size)
            for run in text.runs {
                if let mark = run[InlineLinkRunKey.self], mark.role == .icon {
                    result =
                        result
                        + Text(Image(systemName: layoutSymbol(mark, drawn: drawn)))
                        .font(.system(size: metrics.symbol, weight: mark.weight))
                        .foregroundStyle(.clear)
                        .customAttribute(mark)
                } else if let mark = run[InlineLinkRunKey.self] {
                    result = result + Text(AttributedString(text[run.range])).customAttribute(mark)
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

        /// The widest symbol this link may show, so a state arriving does not change the slot.
        private func layoutSymbol(
            _ mark: InlineLinkRunAttribute, drawn: [String: InlineLinkDisplay.Drawn]
        ) -> String {
            guard let link = drawn[mark.id]?.link else { return mark.symbol }
            let symbols: [String] =
                switch link.kind {
                case .page: ["globe"]
                case .issue: ["smallcircle.filled.circle"]
                case .pullRequest, .linearIssue:
                    link.tracked.map { tracked in
                        let states: [TrackedLinkStatus.State?] = [
                            nil, .open, .draft, .merged, .closed, .triage, .backlog, .unstarted, .started,
                            .completed, .canceled,
                        ]
                        return states.map { TrackedLinkChip.symbol(for: $0, link: tracked) }
                    } ?? ["globe"]
                }
            return symbols.max(by: { symbolWidth($0, mark: mark) < symbolWidth($1, mark: mark) }) ?? mark.symbol
        }

        private func symbolWidth(_ symbol: String, mark: InlineLinkRunAttribute) -> CGFloat {
            let weight: UIImage.SymbolWeight = mark.weight == .semibold ? .semibold : .medium
            let metrics = InlineLinkDisplay.Metrics(size: size ?? messageSize)
            let config = UIImage.SymbolConfiguration(pointSize: metrics.symbol, weight: weight)
            return UIImage(systemName: symbol, withConfiguration: config)?.size.width ?? 0
        }
    }

    /// Takes a tap or a hold that starts on a link; other touches fall through.
    private struct InlineLinkTouchCatcher: UIViewRepresentable {
        var store: InlineLinkLayoutStore
        @Binding var pressed: String?
        var openURL: OpenURLAction
        var states: [TrackedLink: TrackedLinkStatus]
        var size: CGFloat
        var reading: String

        func makeUIView(context: Context) -> Catcher {
            let view = Catcher()
            view.store = store
            view.openURL = openURL
            view.states = states
            view.size = size
            view.reading = reading
            view.onPress = { pressed = $0 }
            return view
        }

        func updateUIView(_ view: Catcher, context: Context) {
            view.store = store
            view.openURL = openURL
            view.states = states
            view.size = size
            view.reading = reading
            view.onPress = { pressed = $0 }
        }

        final class Catcher: UIView, UIContextMenuInteractionDelegate {
            var store: InlineLinkLayoutStore?
            var openURL: OpenURLAction?
            var states: [TrackedLink: TrackedLinkStatus] = [:]
            var size: CGFloat = 17
            var reading = ""
            var onPress: ((String?) -> Void)?
            private var opener = InlineLinkOpen()
            private var held: String?

            override init(frame: CGRect) {
                super.init(frame: frame)
                backgroundColor = .clear
                isAccessibilityElement = false
                addInteraction(UIContextMenuInteraction(delegate: self))
                let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
                addGestureRecognizer(tap)
                let hold = UILongPressGestureRecognizer(target: self, action: #selector(held(_:)))
                hold.minimumPressDuration = MessagePressTiming.hold
                addGestureRecognizer(hold)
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
                onPress?(nil)
            }

            override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
                super.touchesCancelled(touches, with: event)
                onPress?(nil)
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

            @objc private func held(_ gesture: UILongPressGestureRecognizer) {
                if gesture.state == .began {
                    held = hit(gesture.location(in: self))
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                }
            }

            func contextMenuInteraction(
                _ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint
            ) -> UIContextMenuConfiguration? {
                guard let id = hit(location), let drawn = store?.snapshot().drawn[id] else { return nil }
                held = id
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

            /// The icon and label, lifted as a rounded platter.
            private func lift(_ configuration: UIContextMenuConfiguration) -> UITargetedPreview? {
                guard let id = configuration.identifier as? String, let host = superview else { return nil }
                let rects = store?.snapshot().lines.filter { $0.id == id }.map(\.rect) ?? []
                guard var box = rects.first else { return nil }
                for rect in rects.dropFirst() { box = box.union(rect) }
                let parameters = UIPreviewParameters()
                parameters.backgroundColor = .clear
                parameters.visiblePath = UIBezierPath(roundedRect: box.insetBy(dx: -4, dy: -2), cornerRadius: 6)
                return UITargetedPreview(view: host, parameters: parameters)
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
                return store.snapshot().lines.map {
                    convert($0.rect.insetBy(dx: 0, dy: -((band - $0.height) / 2)), to: window)
                }
            }

            override var accessibilityElements: [Any]? {
                get {
                    let reply = UIAccessibilityElement(accessibilityContainer: self)
                    reply.accessibilityLabel = reading
                    reply.accessibilityFrameInContainerSpace = bounds
                    reply.accessibilityTraits = .staticText
                    var elements: [Any] = [reply]
                    guard let store else { return elements }
                    let drawn = store.snapshot().drawn
                    var seen: [String: CGRect] = [:]
                    for line in store.snapshot().lines {
                        seen[line.id] = seen[line.id].map { $0.union(line.rect) } ?? line.rect
                    }
                    for (id, rect) in seen {
                        guard let link = drawn[id] else { continue }
                        let element = LinkElement(accessibilityContainer: self)
                        element.accessibilityLabel = link.spoken
                        element.accessibilityTraits = .link
                        element.accessibilityFrameInContainerSpace = rect
                        element.open = { [weak self] in self?.openURL?(link.url) }
                        element.copy = { UIPasteboard.general.url = link.url }
                        elements.append(element)
                    }
                    return elements
                }
                set {}
            }
        }

        /// One link VoiceOver can swipe to, open, and copy.
        private final class LinkElement: UIAccessibilityElement {
            var open: (() -> Void)?
            var copy: (() -> Void)?

            override func accessibilityActivate() -> Bool {
                open?()
                return true
            }

            override var accessibilityCustomActions: [UIAccessibilityCustomAction]? {
                get {
                    [
                        UIAccessibilityCustomAction(name: String(localized: "Open Link")) { [weak self] _ in
                            self?.open?()
                            return true
                        },
                        UIAccessibilityCustomAction(name: String(localized: "Copy Link")) { [weak self] _ in
                            self?.copy?()
                            return true
                        },
                    ]
                }
                set {}
            }
        }
    }
#endif
