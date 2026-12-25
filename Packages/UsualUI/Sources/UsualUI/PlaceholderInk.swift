import SwiftUI

#if canImport(AppKit)
    import AppKit
#elseif canImport(UIKit)
    import UIKit
#endif

extension View {
    /// Draws this field's placeholder in `Theme.placeholderInk`. SwiftUI's `prompt` colour is
    /// ignored on some fields, which leaves the system grey under 4.5:1.
    func placeholderInk(_ text: String) -> some View {
        background(PlaceholderInk(text: text))
    }
}

#if os(macOS)
    private struct PlaceholderInk: NSViewRepresentable {
        let text: String

        func makeNSView(context: Context) -> InkView { InkView() }

        func updateNSView(_ view: InkView, context: Context) {
            view.text = text
            view.paint()
        }

        final class InkView: NSView {
            var text = ""

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                paint()
            }

            override func layout() {
                super.layout()
                paint()
            }

            func paint() {
                guard !text.isEmpty else { return }
                if let field = nearestField() {
                    Self.tint(field, text: text)
                } else if let root = window?.contentView {
                    Self.paintMatching(text, in: root)
                }
                // SwiftUI writes the system placeholder again after this layout.
                DispatchQueue.main.async { [weak self] in
                    guard let self, !self.text.isEmpty else { return }
                    if let field = self.nearestField() {
                        Self.tint(field, text: self.text)
                    } else if let root = self.window?.contentView {
                        Self.paintMatching(self.text, in: root)
                    }
                }
            }

            private func nearestField() -> NSTextField? {
                var view: NSView? = self
                while let current = view {
                    if let field = current as? NSTextField { return field }
                    if let parent = current.superview {
                        for sibling in parent.subviews where sibling !== current {
                            if let field = Self.findField(in: sibling) { return field }
                        }
                    }
                    view = current.superview
                }
                return nil
            }

            private static func findField(in view: NSView) -> NSTextField? {
                if let field = view as? NSTextField { return field }
                for child in view.subviews {
                    if let field = findField(in: child) { return field }
                }
                return nil
            }

            private static func paintMatching(_ text: String, in view: NSView) {
                if let field = view as? NSTextField,
                    field.placeholderString == text || field.placeholderAttributedString?.string == text
                {
                    tint(field, text: text)
                }
                for child in view.subviews { paintMatching(text, in: child) }
            }

            private static func tint(_ field: NSTextField, text: String) {
                let shown = field.placeholderString ?? field.placeholderAttributedString?.string ?? ""
                guard shown.isEmpty || shown == text else { return }
                var attributes = field.placeholderAttributedString?.attributes(at: 0, effectiveRange: nil) ?? [:]
                if let font = field.font { attributes[.font] = font }
                attributes[.foregroundColor] = NSColor(Theme.placeholderInk)
                field.placeholderAttributedString = NSAttributedString(string: text, attributes: attributes)
            }
        }
    }
#else
    private struct PlaceholderInk: UIViewRepresentable {
        let text: String

        func makeUIView(context: Context) -> InkView { InkView() }

        func updateUIView(_ view: InkView, context: Context) {
            view.text = text
            view.paint()
        }

        final class InkView: UIView {
            var text = ""

            override func didMoveToWindow() {
                super.didMoveToWindow()
                paint()
            }

            override func layoutSubviews() {
                super.layoutSubviews()
                paint()
            }

            func paint() {
                paintNow()
                // The search bar is often built after this view's first layout.
                for delay in [0.05, 0.2, 0.6] {
                    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                        self?.paintNow()
                    }
                }
            }

            private func paintNow() {
                guard !text.isEmpty else { return }
                let roots = UIApplication.shared.connectedScenes
                    .compactMap { $0 as? UIWindowScene }
                    .flatMap(\.windows)
                if roots.isEmpty, let root = window {
                    Self.paint(text, in: root)
                } else {
                    for root in roots { Self.paint(text, in: root) }
                }
            }

            private static let searchLabelTag = 0x55_42_49_4E

            private final class SearchInkLabel: UILabel {
                weak var field: UITextField?
                private var link: CADisplayLink?

                @objc func searchEdited(_ field: UITextField) {
                    follow()
                }

                func startFollowing() {
                    guard link == nil else { return }
                    let link = CADisplayLink(target: self, selector: #selector(tick))
                    link.add(to: .main, forMode: .common)
                    self.link = link
                }

                @objc private func tick() { follow() }

                /// Keeps the words on the field as the search bar moves, and hides them once the
                /// field is covered, gone, or has typing in it.
                func follow() {
                    guard let field, let window = field.window else {
                        isHidden = true
                        return
                    }
                    let rect = field.convert(field.bounds, to: window)
                    let centre = CGPoint(x: rect.midX, y: rect.midY)
                    let hit = window.hitTest(centre, with: nil)
                    let showing =
                        rect.intersects(window.bounds) && !field.isHidden && field.alpha > 0.05
                        && (field.text ?? "").isEmpty
                        && (hit === field || hit?.isDescendant(of: field) == true)
                    isHidden = !showing
                    guard showing else { return }
                    let words = text ?? ""
                    field.attributedPlaceholder = NSAttributedString(
                        string: words, attributes: [.foregroundColor: UIColor.clear])
                    InkView.hideFadedPlaceholder(words, near: field, in: window)
                    font = field.font ?? font
                    textColor = UIColor(Theme.placeholderInk)
                    frame = field.convert(field.placeholderRect(forBounds: field.bounds), to: window)
                }
            }

            private static func paint(_ text: String, in view: UIView) {
                if let field = view as? UITextField {
                    let shown = field.placeholder ?? field.attributedPlaceholder?.string ?? ""
                    if shown == text || field is UISearchTextField
                        || field.accessibilityLabel == text || (field.placeholder ?? "").contains(text)
                    {
                        let words = shown.isEmpty ? text : shown
                        field.attributedPlaceholder = NSAttributedString(
                            string: words, attributes: [.foregroundColor: UIColor(Theme.placeholderInk)])
                        // The search bar fades its placeholder, which left `Theme.placeholderInk`
                        // under 4.5:1. The same words are drawn on the window, outside that fade.
                        // Only the search field this view belongs to: another field's ink must
                        // not draw "Search" over a chat's message box.
                        if text == "Search" || text.contains("Search"),
                            field is UISearchTextField || shown == text
                        {
                            showSearchInk(words, on: field)
                        }
                    }
                }
                for child in view.subviews { paint(text, in: child) }
            }

            private static func showSearchInk(_ words: String, on field: UITextField) {
                guard let window = field.window else { return }
                field.attributedPlaceholder = NSAttributedString(
                    string: words, attributes: [.foregroundColor: UIColor.clear])
                hideFadedPlaceholder(words, near: field, in: window)
                let label: SearchInkLabel
                if let existing = window.viewWithTag(searchLabelTag) as? SearchInkLabel {
                    label = existing
                } else {
                    label = SearchInkLabel()
                    label.tag = searchLabelTag
                    label.isUserInteractionEnabled = false
                    label.isAccessibilityElement = false
                    window.addSubview(label)
                    field.addTarget(label, action: #selector(SearchInkLabel.searchEdited(_:)), for: .editingChanged)
                }
                label.field = field
                label.text = words
                label.startFollowing()
                label.follow()
            }

            fileprivate static func hideFadedPlaceholder(_ words: String, near field: UITextField, in view: UIView) {
                if let label = view as? UILabel, label.tag != searchLabelTag, label.text == words,
                    let window = field.window
                {
                    let mine = field.convert(field.bounds, to: window)
                    let theirs = label.convert(label.bounds, to: window)
                    if mine.insetBy(dx: -12, dy: -12).intersects(theirs) { label.textColor = .clear }
                }
                for child in view.subviews { hideFadedPlaceholder(words, near: field, in: child) }
            }
        }
    }
#endif
