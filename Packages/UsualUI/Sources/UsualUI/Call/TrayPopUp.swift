import CoreGraphics
import Observation
import SwiftUI

/// What the call tray shows over the message box, its settings: drawn by the box outside its glass,
/// whose growing part is clipped (`RevealSlot`), with its right edge on the tray's and 8 pt above it.
@MainActor @Observable final class TrayPopUp {
    var content: AnyView?
    /// How far the gear's centre is from the tray's right edge, so the arrow can sit on it.
    var gearFromTrailing: CGFloat?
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

/// A press the pointer didn't aim: when the tray comes or goes, the box and the bars over it slide,
/// and a pointer left where it was, say on End, is over something else, such as the usage banner's
/// ×. For the slide and one double-click's time after it, one plain left press there is dropped,
/// with its mouse-up; then the hold is over. Anything else ends it at once and goes through: a
/// press elsewhere, a right-click or a modified click. A drag from the dropped press, past the
/// point or two a click moves, gets the press back. That control's tooltip waits out the hold too (`TooltipMachine.holdStill`).
struct PointerHold: Equatable {
    /// Where the pointer was when things moved under it, on screen; `nil` while nothing is held.
    private(set) var at: CGPoint?
    private var until = Date.distantPast
    /// Where a press was kept from the app: its mouse-up is too, or a drag gets it back.
    private var keptPress: CGPoint?
    /// How far a drag goes from the kept press before it is one: a click moves a point or two as
    /// the hand presses, and AppKit reports that as a drag.
    static let dragSlop: CGFloat = 3

    var isOn: Bool { at != nil || keptPress != nil }

    /// Things moved in `region` (on screen); held until `until` if the pointer is in it.
    mutating func begin(pointer: CGPoint, region: CGRect, until: Date) {
        at = region.contains(pointer) ? pointer : nil
        self.until = until
        keptPress = nil
    }

    /// A mouse-down at `pointer`: `true` keeps it from the app. `plain`: the left button, with no
    /// modifier keys.
    mutating func press(at pointer: CGPoint, plain: Bool, now: Date) -> Bool {
        guard let at else { return false }
        self.at = nil
        guard plain, now < until, hypot(pointer.x - at.x, pointer.y - at.y) < 1 else { return false }
        keptPress = at
        return true
    }

    enum Drag: Equatable {
        /// Not from a kept press: the app has it.
        case notKept
        /// Still the kept click, moved a point or two: dropped too.
        case held
        /// A drag after all: the app gets the press back, then the drags.
        case replay
    }

    /// The pointer dragged to `pointer` (on screen) with the button down.
    mutating func dragged(to pointer: CGPoint) -> Drag {
        guard let press = keptPress else { return .notKept }
        guard hypot(pointer.x - press.x, pointer.y - press.y) > Self.dragSlop else { return .held }
        keptPress = nil
        return .replay
    }

    /// A mouse-up: kept if its mouse-down was.
    mutating func release() -> Bool {
        defer { keptPress = nil }
        return keptPress != nil
    }
}

#if os(macOS)
    extension EnvironmentValues {
        /// The message box and the bars over it, which slide together when the tray comes or goes.
        @Entry var composerStack: ViewProbe.Box? = nil
    }
#endif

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
