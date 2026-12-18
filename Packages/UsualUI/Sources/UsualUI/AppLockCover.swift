import HermesKit
import SwiftUI

/// What shows instead of the app while it's locked (Settings › Privacy), and on iPhone in the app
/// switcher: the app's mark and Unlock, nothing of the chats.
public struct AppLockCover: View {
    let lock: AppLock

    public init(lock: AppLock) {
        self.lock = lock
    }

    public var body: some View {
        VStack(spacing: 28) {
            HermesMark()
                .zoomedFrame(width: 120, height: 120)
            // Only while locked: the app switcher's cover over an open app has nothing to unlock.
            if lock.isLocked {
                Button("Unlock") { Task { await lock.unlock() } }
                    .buttonStyle(.clickable(.glassProminent))
                    .controlSize(.large)
                    .disabled(lock.isAsking)
                if !lock.canAsk {
                    Text(Self.noPasscode)
                        .font(.callout)
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 320)
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.window)
        .ignoresSafeArea()
        .tint(Theme.ink)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(lock.isLocked ? Text("Usual Bot is locked. Unlock") : Text("Usual Bot"))
        .accessibilityHint(lock.isLocked && !lock.canAsk ? Text(Self.noPasscode) : Text(verbatim: ""))
        .accessibilityAddTraits(lock.isLocked ? .isButton : [])
        .accessibilityAction {
            guard lock.isLocked else { return }
            Task { await lock.unlock() }
        }
    }
}

extension AppLockCover {
    /// The lock is on but the device has no passcode now, so there's nothing to ask for.
    fileprivate static var noPasscode: LocalizedStringKey {
        #if os(macOS)
            return "This Mac has no login password, so Unlock opens Usual Bot without asking."
        #else
            return "This iPhone has no passcode, so Unlock opens Usual Bot without asking."
        #endif
    }
}

extension EnvironmentValues {
    /// The app is locked behind `AppLockCover`: nothing beneath counts as seen, and a voice chat
    /// asked for by Siri waits until you unlock.
    @Entry public var appIsLocked = false
}

extension View {
    /// A window's root on the Mac: covered while the app is locked. The window keeps running
    /// beneath, so a voice chat or a reply carries on, but takes no clicks or typing.
    public func coveredWhileLocked(_ lock: AppLock) -> some View {
        modifier(LockCovering(lock: lock))
    }
}

private struct LockCovering: ViewModifier {
    let lock: AppLock

    func body(content: Content) -> some View {
        content
            .disabled(lock.isLocked)
            .accessibilityHidden(lock.isLocked)
            .environment(\.appIsLocked, lock.isLocked)
            .coversTooltips(lock.isLocked)
            .overlay {
                if lock.isLocked { AppLockCover(lock: lock).appPreferences() }
            }
    }
}
