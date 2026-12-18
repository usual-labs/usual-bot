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
                Self.whatLocks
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

    private static var whatLocks: Text {
        #if os(macOS)
            return Text(
                "Quick Message and the menu bar lock too. Replies and queued messages carry on while it's locked.")
        #else
            return Text(
                "Replies and queued messages carry on while it's locked, and the app switcher shows no chats.")
        #endif
    }

    private static var noPasscode: Text {
        #if os(macOS)
            return Text("Set a login password in System Settings to use the lock.")
        #else
            return Text("Set a passcode in Settings › Face ID & Passcode to use the lock.")
        #endif
    }

    /// The lock covers the app, not its notifications.
    private static var notifications: Text {
        Text("Notifications still show what Bots say. Turn off Show previews in Notifications to hide it.")
    }
}
