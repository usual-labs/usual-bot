import HermesKit
import SwiftUI

// A chat's or room's notification level and mute (`ChatAlerts`): a section in the Bot's profile
// and the room's details, a Notifications menu on its sidebar row and in its chat's menus, and a
// muted mark on the row. Muting silences notifications and leaves the chat in the list; snoozing,
// on the row's menu too, hides it for a while.

extension EnvironmentValues {
    /// Where each chat's level and mute live, with the rest of push; `nil` hides the controls.
    @Entry var pushSettings: PushSettings?
}

/// The section in a Bot's profile and a room's details: the level, the mute and what's left of
/// it, and whether it reaches every device.
struct ChatAlertsSection: View {
    let contact: Contact

    @Environment(\.pushSettings) private var push
    @Environment(\.gatewayOnline) private var isOnline
    @State private var problem: String?
    @State private var isSaving = false

    var body: some View {
        if let push {
            let rules = push.alerts(for: contact.id)
            let locked = !push.alertsSettled || (push.alertsOnGateway && !isOnline)
            Section {
                Picker("Notify Me", selection: level(push, rules)) {
                    ForEach(ChatAlerts.Level.allCases, id: \.self) { level in
                        Text(level.title).tag(level)
                    }
                }
                if rules.isMuted() {
                    // Once a minute, so the time left keeps up.
                    TimelineView(.everyMinute) { context in
                        LabeledContent {
                            Button("Unmute") { save { try await push.mute(contact.id, for: nil) } }
                                .buttonStyle(.clickable(.borderless))
                        } label: {
                            #if os(iOS)
                                // No symbol, so it starts where Notify Me does.
                                Text(rules.summary(at: context.date) ?? "").foregroundStyle(Theme.ink)
                            #else
                                Label(rules.summary(at: context.date) ?? "", systemImage: "bell.slash")
                                    .foregroundStyle(Theme.ink)
                            #endif
                        }
                    }
                } else {
                    #if os(iOS)
                        // A row like Notify Me's: its name, then its state and the menu's arrows.
                        LabeledContent {
                            Menu {
                                muteLengths(push)
                            } label: {
                                HStack(spacing: 4) {
                                    Text("Off")
                                    Image(systemName: "chevron.up.chevron.down").imageScale(.small)
                                }
                            }
                            .accessibilityLabel(Text("Mute"))
                            .accessibilityValue(Text("Off"))
                        } label: {
                            // The menu says it to VoiceOver, as "Mute, Off".
                            Text("Mute").accessibilityHidden(true)
                        }
                    #else
                        Menu {
                            muteLengths(push)
                        } label: {
                            Label("Mute", systemImage: "bell.slash")
                        }
                        .clickable()
                    #endif
                }
                if let problem {
                    Text(problem).foregroundStyle(Theme.danger)
                }
            } header: {
                ProfileSectionHeader("Notifications")
            } footer: {
                Text(footer(push, rules: rules, locked: locked))
            }
            .disabled(locked || isSaving)
        }
    }

    @ViewBuilder private func muteLengths(_ push: PushSettings) -> some View {
        ForEach(ChatAlerts.MuteLength.allCases, id: \.self) { length in
            Button(length.title) { save { try await push.mute(contact.id, for: length) } }
        }
    }

    private func footer(_ push: PushSettings, rules: ChatAlerts, locked: Bool) -> String {
        var lines = [rules.level.explanation]
        if locked {
            lines.append(String(localized: "Connect to your gateway to change this."))
        } else if let hereOnly = push.alertsHereOnly {
            lines.append(hereOnly)
        } else {
            lines.append(String(localized: "The same on all your devices."))
        }
        return lines.joined(separator: " ")
    }

    private func level(_ push: PushSettings, _ rules: ChatAlerts) -> Binding<ChatAlerts.Level> {
        Binding(get: { rules.level }, set: { level in save { try await push.setLevel(level, for: contact.id) } })
    }

    private func save(_ action: @escaping () async throws -> Void) {
        problem = nil
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                try await action()
            } catch {
                problem = String(localized: "Couldn't change notifications. \(AppModel.describe(error))")
            }
        }
    }
}

/// Notifications, as a submenu of a row's or a chat's menu.
struct ChatAlertsMenu: View {
    let contact: Contact

    @Environment(\.pushSettings) private var push
    @Environment(\.gatewayOnline) private var isOnline

    var body: some View {
        if let push {
            Menu {
                ChatAlertsItems(contact: contact, push: push, isOnline: isOnline)
            } label: {
                Label("Notifications", systemImage: push.isQuiet(contact.id) ? "bell.slash" : "bell")
            }
        }
    }
}

/// The level as a choice with a tick, then Mute or Unmute, and what holds now. In the menus above
/// and the Mac's menu bar, which has no environment of its own.
struct ChatAlertsItems: View {
    let contact: Contact
    let push: PushSettings
    var isOnline = true

    var body: some View {
        let rules = push.alerts(for: contact.id)
        let locked = !push.alertsSettled || (push.alertsOnGateway && !isOnline)
        if let summary = rules.summary() {
            Text(summary)
        }
        Picker(selection: level(rules)) {
            ForEach(ChatAlerts.Level.allCases, id: \.self) { level in
                Text(level.title).tag(level)
            }
        } label: {
            Text("Notify Me")
        }
        .pickerStyle(.inline)
        .disabled(locked)
        Divider()
        if rules.isMuted() {
            Button("Unmute", systemImage: "bell") { save { try await push.mute(contact.id, for: nil) } }
                .disabled(locked)
        } else {
            Menu("Mute", systemImage: "bell.slash") {
                ForEach(ChatAlerts.MuteLength.allCases, id: \.self) { length in
                    Button(length.title) { save { try await push.mute(contact.id, for: length) } }
                }
            }
            .disabled(locked)
        }
        if locked {
            Text("Connect to your gateway to change this")
        } else if push.alertsHereOnly != nil {
            Text("On this device only")
        }
    }

    private func level(_ rules: ChatAlerts) -> Binding<ChatAlerts.Level> {
        Binding(get: { rules.level }, set: { level in save { try await push.setLevel(level, for: contact.id) } })
    }

    /// A menu has nowhere to show a problem, so VoiceOver hears it and the menu stays as it was.
    private func save(_ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
            } catch {
                AccessibilityNotification.Announcement(
                    String(localized: "Couldn't change notifications. \(AppModel.describe(error))")
                ).post()
            }
        }
    }
}

/// The sidebar row's mark for a chat whose notifications are muted or turned down.
struct MutedMark: View {
    let contact: Contact
    var size: CGFloat

    @Environment(\.pushSettings) private var push

    var body: some View {
        if push?.isQuiet(contact.id) == true {
            Image(systemName: "bell.slash.fill")
                .scaledFont(size: size)
                .foregroundStyle(Theme.secondaryInk.opacity(0.75))
                .accessibilityHidden(true)
        }
    }
}

#if os(macOS)
    /// The open chat's Notifications, for the menu bar's View menu.
    struct ChatAlertsCommand {
        let contact: Contact
        let push: PushSettings
        let isOnline: Bool
    }

    extension FocusedValues {
        @Entry var chatAlerts: ChatAlertsCommand?
    }
#endif
