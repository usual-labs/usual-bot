import SwiftUI

/// The keys a tooltip shows in grey after its label, written as the Mac's menus write them: ⌥⌘↩.
struct TipShortcut: Equatable, Sendable {
    let keys: String

    init(_ key: KeyEquivalent, modifiers: EventModifiers = .command) {
        keys = Self.symbols(for: modifiers) + Self.symbol(for: key)
    }

    /// Keys a `KeyEquivalent` can't name, such as ⌘1–9.
    init(verbatim keys: String) { self.keys = keys }

    /// In the menus' order: ⌃⌥⇧⌘.
    static func symbols(for modifiers: EventModifiers) -> String {
        var symbols = ""
        if modifiers.contains(.control) { symbols += "⌃" }
        if modifiers.contains(.option) { symbols += "⌥" }
        if modifiers.contains(.shift) { symbols += "⇧" }
        if modifiers.contains(.command) { symbols += "⌘" }
        return symbols
    }

    static func symbol(for key: KeyEquivalent) -> String {
        switch key {
        case .return: "↩"
        case .escape: "⎋"
        case .tab: "⇥"
        case .space: "Space"
        case .delete: "⌫"
        case .upArrow: "↑"
        case .downArrow: "↓"
        case .leftArrow: "←"
        case .rightArrow: "→"
        default: String(key.character).uppercased()
        }
    }

    /// Send: Return, or ⌘Return with Settings' "⌘Return sends" on.
    static func send(commandReturn: Bool) -> TipShortcut {
        TipShortcut(.return, modifiers: commandReturn ? .command : [])
    }

    /// Send when this reply ends: Option with Send's keys (`MessageBox`'s Return handler).
    static func queue(commandReturn: Bool) -> TipShortcut {
        TipShortcut(.return, modifiers: commandReturn ? [.option, .command] : .option)
    }

    /// Stop Reply, in the menu bar.
    static let stop = TipShortcut(".")
    /// `DictateKey`: press to dictate and again to stop.
    static let dictate = TipShortcut("d")
    static let profile = TipShortcut("i")
    static let terminal = TipShortcut("j")
    static let search = TipShortcut("k")
    static let library = TipShortcut("l", modifiers: [.command, .shift])
    static let sidebar = TipShortcut("s", modifiers: [.command, .control])
    static let newBot = TipShortcut("n")
    static let newRoom = TipShortcut("n", modifiers: [.command, .shift])
    static let settings = TipShortcut(",")
    static let escape = TipShortcut(.escape, modifiers: [])
}
