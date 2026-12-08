import HermesKit
import SwiftUI

/// Settings › Privacy: the app lock. Turning it off asks first; turning it on doesn't, as the
/// next lock asks anyway.
struct PrivacySettings: View {
    @Bindable var lock: AppLock
    /// Read once: what the device asks for, and whether it has a passcode at all.
    @State private var method = AppLock.method
    @State private var isAvailable = AppLock.isAvailable

    var body: some View {
        Section {
            Toggle(isOn: isOn) { Text(Self.title(method)) }
                .disabled(lock.isAsking || (!lock.isOn && !isAvailable))
            if lock.isOn {
                Picker("Lock", selection: $lock.delay) {
                    Text("Immediately").tag(AppLock.Delay.immediately)
                    Text("After 1 Minute").tag(AppLock.Delay.oneMinute)
                    Text("After 15 Minutes").tag(AppLock.Delay.fifteenMinutes)
                    Text("After 1 Hour").tag(AppLock.Delay.oneHour)
                }
                .clickable()
            }
        } header: {
            Text("App Lock")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                if !isAvailable && !lock.isOn { Self.noPasscode }
                Self.whatLocks(method)
                Self.notifications
            }
        }
    }

    private var isOn: Binding<Bool> {
        Binding(
            get: { lock.isOn },
            set: { on in
                if on {
                    lock.turnOn()
                } else {
                    Task { await lock.turnOff() }
                }
            })
    }

    static func title(_ method: AppLock.Method) -> LocalizedStringKey {
        switch method {
        case .faceID: return "Require Face ID"
        case .touchID: return "Require Touch ID"
        case .opticID: return "Require Optic ID"
        case .password:
            #if os(macOS)
                return "Require Password"
            #else
                return "Require Passcode"
            #endif
        }
    }

    private static func whatLocks(_ method: AppLock.Method) -> Text {
        #if os(macOS)
            switch method {
            case .touchID:
                return Text(
                    "Usual Bot asks for Touch ID or your password when it opens and when you come back to it after the time you choose. Quick Message and the menu bar's list ask too. Replies, notifications and messages waiting to send carry on while it's locked."
                )
            default:
                return Text(
                    "Usual Bot asks for your password when it opens and when you come back to it after the time you choose. Quick Message and the menu bar's list ask too. Replies, notifications and messages waiting to send carry on while it's locked."
                )
            }
        #else
            switch method {
            case .faceID:
                return Text(
                    "Usual Bot asks for Face ID or your passcode when it opens and when you come back to it after the time you choose. Replies, notifications and messages waiting to send carry on while it's locked, and the app switcher shows no chats."
                )
            case .touchID:
                return Text(
                    "Usual Bot asks for Touch ID or your passcode when it opens and when you come back to it after the time you choose. Replies, notifications and messages waiting to send carry on while it's locked, and the app switcher shows no chats."
                )
            case .opticID:
                return Text(
                    "Usual Bot asks for Optic ID or your passcode when it opens and when you come back to it after the time you choose. Replies, notifications and messages waiting to send carry on while it's locked, and the app switcher shows no chats."
                )
            case .password:
                return Text(
                    "Usual Bot asks for your passcode when it opens and when you come back to it after the time you choose. Replies, notifications and messages waiting to send carry on while it's locked, and the app switcher shows no chats."
                )
            }
        #endif
    }

    private static var noPasscode: Text {
        #if os(macOS)
            return Text("Set a login password for this Mac in System Settings to use the lock.")
        #else
            return Text("Set a passcode for this iPhone in Settings › Face ID & Passcode to use the lock.")
        #endif
    }

    /// The lock covers the app, not its notifications: the system's previews setting keeps them
    /// off the Lock Screen and still shows them once you've unlocked.
    private static var notifications: Text {
        #if os(macOS)
            return Text(
                "Notifications still show what Bots say. To keep it off the lock screen, set Show previews to When Unlocked in System Settings › Notifications › Usual Bot, or turn off Show previews in Notifications here."
            )
        #else
            return Text(
                "Notifications still show what Bots say. To keep it off the Lock Screen, set Show Previews to When Unlocked in Settings › Notifications › Usual Bot, or turn off Show previews in Notifications here."
            )
        #endif
    }
}
