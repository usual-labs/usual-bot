import CoreGraphics
import Observation
import SwiftUI

/// What the call tray shows over the message box, its settings: drawn by the box outside its glass,
/// whose growing part is clipped (`RevealSlot`), with its right edge on the tray's and 8 pt above it.
@MainActor @Observable final class TrayPopUp {
    var content: AnyView?
}

extension EnvironmentValues {
    @Entry var trayPopUp: TrayPopUp? = nil
}

/// A call's settings are open. The Mac's sidebar lies over the chat (`RootView`), and a narrow
/// window's box is narrower than the settings, so the chat comes over the sidebar while they show.
struct TrayPopUpShown: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

/// A press the pointer didn't aim: when the tray comes or goes, what's around the box slides, and
/// a pointer left where it was, say on End, is over something else, such as the usage banner's ×.
/// Until the pointer moves, a press there does nothing, mouse-up included, and that control's
/// tooltip waits (`TooltipMachine.holdStill`) until the pointer leaves it.
struct PointerHold: Equatable {
    /// Where the pointer was when things moved under it, on screen; `nil` while nothing is held.
    private(set) var at: CGPoint?
    /// A press was kept from the app: its mouse-up is too.
    private var keptPress = false

    var isOn: Bool { at != nil || keptPress }

    /// Things moved in `region` (on screen); held only if the pointer is in it.
    mutating func begin(pointer: CGPoint, region: CGRect) {
        at = region.contains(pointer) ? pointer : nil
        keptPress = false
    }

    /// A mouse-down at `pointer`: `true` keeps it from the app. One anywhere else ends the hold.
    mutating func press(at pointer: CGPoint) -> Bool {
        guard let at else { return false }
        guard hypot(pointer.x - at.x, pointer.y - at.y) < 1 else {
            self.at = nil
            return false
        }
        keptPress = true
        return true
    }

    /// A mouse-up: kept if its mouse-down was.
    mutating func release() -> Bool {
        defer { keptPress = false }
        return keptPress
    }
}

extension View {
    /// `content` over the chat: its right edge on this view's, its bottom `gap` above this view's top.
    func popUp(_ content: AnyView?, gap: CGFloat = 8) -> some View {
        // A point on this view's top right corner, holding `content` by its bottom right one. A
        // `.top` guide moved to the content's bottom was ignored, and it sat on the tray instead.
        overlay(alignment: .topTrailing) {
            Color.clear.frame(width: 0, height: 0)
                .overlay(alignment: .bottomTrailing) {
                    if let content {
                        content.fixedSize().padding(.bottom, gap).transition(.opacity)
                    }
                }
        }
    }
}
