#if os(macOS)
    import AppKit
    import ObjectiveC

    /// The AppKit field behind a SwiftUI `TextField`, found from a view laid over it.
    @MainActor enum MacTextField {
        /// AppKit clears `placeholderString` when `placeholderAttributedString` is set, and the
        /// other way round. Find and ⌘K colour the attributed placeholder, so the getter still
        /// returns those words: `FindFocusTests` and `FarJumpTests` find the field by them.
        private static let keepPlaceholderWords: Void = {
            let selector = NSSelectorFromString("placeholderString")
            guard let method = class_getInstanceMethod(NSTextField.self, selector) else { return }
            let original = method_getImplementation(method)
            typealias Getter = @convention(c) (AnyObject, Selector) -> NSString?
            let originalGetter = unsafeBitCast(original, to: Getter.self)
            let block: @convention(block) (NSTextField) -> NSString? = { field in
                if let words = originalGetter(field, selector), words.length > 0 { return words }
                if let words = field.placeholderAttributedString?.string, !words.isEmpty {
                    return words as NSString
                }
                return originalGetter(field, selector)
            }
            method_setImplementation(method, imp_implementationWithBlock(block))
        }()

        /// The editable text field whose frame covers this anchor's centre.
        static func field(over anchor: NSView) -> NSTextField? {
            _ = keepPlaceholderWords
            guard let root = anchor.window?.contentView else { return nil }
            let point = anchor.convert(NSPoint(x: anchor.bounds.midX, y: anchor.bounds.midY), to: nil)
            return field(in: root, over: point)
        }

        static func field(in view: NSView, over point: NSPoint) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable,
                field.convert(field.bounds, to: nil).contains(point)
            {
                return field
            }
            for child in view.subviews {
                if let found = field(in: child, over: point) { return found }
            }
            return nil
        }
    }
#endif
