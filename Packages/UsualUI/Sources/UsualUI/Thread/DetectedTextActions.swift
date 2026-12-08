import Foundation
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// One thing a detected item's menu does.
struct DetectedAction: Identifiable {
    let title: String
    let systemImage: String
    let run: @MainActor () -> Void

    var id: String { title }
}

extension DetectedItem {
    /// What its menu offers, the way Messages offers it. `checkingFiles`: look again whether a
    /// path is on this Mac, as a click does; VoiceOver's actions use what detection found.
    @MainActor func actions(checkingFiles: Bool = false) -> [DetectedAction] {
        switch kind {
        case .date:
            return [
                DetectedAction(title: String(localized: "Add to Calendar"), systemImage: "calendar.badge.plus") {
                    DetectedCalendar.add(self)
                },
                copy(String(localized: "Copy")),
            ]
        case .address:
            var maps = URLComponents(string: "https://maps.apple.com/")
            maps?.queryItems = [URLQueryItem(name: "q", value: text.replacingOccurrences(of: "\n", with: ", "))]
            let url = maps?.url
            return [
                DetectedAction(title: String(localized: "Open in Maps"), systemImage: "map") {
                    if let url { Self.open(url) }
                },
                copy(String(localized: "Copy Address")),
            ]
        case .phone(let number):
            let digits = number.filter { $0.isNumber || $0 == "+" }
            #if os(macOS)
                return [
                    DetectedAction(title: String(localized: "Call with FaceTime"), systemImage: "phone") {
                        if let url = URL(string: "facetime-audio:\(digits)") { Self.open(url) }
                    },
                    copy(String(localized: "Copy Phone Number")),
                ]
            #else
                return [
                    DetectedAction(title: String(localized: "Call"), systemImage: "phone") {
                        if let url = URL(string: "tel:\(digits)") { Self.open(url) }
                    },
                    DetectedAction(title: String(localized: "Send Message"), systemImage: "message") {
                        if let url = URL(string: "sms:\(digits)") { Self.open(url) }
                    },
                    copy(String(localized: "Copy Phone Number")),
                ]
            #endif
        case .path(let path, let onThisMac):
            let copyPath = copy(String(localized: "Copy Path"), text: Self.expandedPath(path))
            #if os(macOS)
                guard checkingFiles ? Self.isOnThisMac(path) : onThisMac else { return [copyPath] }
                return [
                    DetectedAction(title: String(localized: "Show in Finder"), systemImage: "folder") {
                        let file = URL(fileURLWithPath: Self.expandedPath(path))
                        NSWorkspace.shared.activateFileViewerSelecting([file])
                    },
                    copyPath,
                ]
            #else
                return [copyPath]
            #endif
        }
    }

    private func copy(_ title: String, text: String? = nil) -> DetectedAction {
        let words = text ?? self.text
        return DetectedAction(title: title, systemImage: "doc.on.doc") {
            #if os(macOS)
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(words, forType: .string)
            #else
                UIPasteboard.general.string = words
            #endif
        }
    }

    @MainActor private static func open(_ url: URL) {
        #if os(macOS)
            NSWorkspace.shared.open(url)
        #else
            UIApplication.shared.open(url)
        #endif
    }
}

extension View {
    /// On iPhone, a tap on a detected item's words in this text shows what it can do. The Mac's
    /// text view shows a menu itself (`SelectableTextView`).
    func detectedTextActions(_ items: [DetectedItem]) -> some View {
        modifier(DetectedTextActions(items: items))
    }
}

private struct DetectedTextActions: ViewModifier {
    let items: [DetectedItem]
    @State private var shown: DetectedItem?

    private var isShowing: Binding<Bool> {
        Binding {
            shown != nil
        } set: {
            if !$0 { shown = nil }
        }
    }

    func body(content: Content) -> some View {
        #if os(iOS)
            content
                .environment(
                    \.openURL,
                    OpenURLAction { url in
                        guard let item = DetectedText.item(for: url, in: items) else { return .systemAction }
                        shown = item
                        return .handled
                    }
                )
                .confirmationDialog(
                    shown?.text ?? "", isPresented: isShowing,
                    titleVisibility: .visible, presenting: shown
                ) { item in
                    ForEach(item.actions()) { action in
                        Button(action.title) { action.run() }
                    }
                }
        #else
            content
        #endif
    }
}

#if os(macOS)
    /// A detected item's menu in a message's text view, for a click or a right-click.
    @MainActor final class DetectedMenu: NSObject {
        private let actions: [DetectedAction]

        private init(actions: [DetectedAction]) { self.actions = actions }

        static func menu(for item: DetectedItem) -> NSMenu {
            let menu = NSMenu()
            let target = DetectedMenu(actions: item.actions(checkingFiles: true))
            for (index, action) in target.actions.enumerated() {
                let entry = NSMenuItem(title: action.title, action: #selector(DetectedMenu.run(_:)), keyEquivalent: "")
                entry.image = NSImage(systemSymbolName: action.systemImage, accessibilityDescription: nil)
                entry.tag = index
                entry.target = target
                // A menu item holds its target weakly; the object keeps it for the menu's life.
                entry.representedObject = target
                menu.addItem(entry)
            }
            return menu
        }

        @objc private func run(_ sender: NSMenuItem) {
            guard actions.indices.contains(sender.tag) else { return }
            actions[sender.tag].run()
        }
    }

    /// Holds a detected item in an AppKit attributed string (`RichText.detected`).
    final class DetectedTextBox: NSObject {
        let item: DetectedItem
        init(_ item: DetectedItem) { self.item = item }
    }
#endif
