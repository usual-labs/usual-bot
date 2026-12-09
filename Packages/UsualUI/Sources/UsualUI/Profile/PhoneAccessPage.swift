import HermesKit
import SwiftUI

#if os(iOS)
    import UIKit
#endif

/// What a Bot may use on this iPhone: Calendar, Reminders, Contacts and location, through Hermes
/// Mobile. A page of the Bot's profile, on iPhone only: the Mac has nothing to answer with.
/// Switching a kind on asks first, then iOS the first time; switching off doesn't ask.
struct PhoneAccessPage: View {
    let phone: PhoneAccess
    let profile: String
    let agentName: String
    /// Changes go to the gateway, so they wait for it.
    let isOnline: Bool
    /// Ask Hermes, for a gateway without Hermes Mobile.
    let askHermes: (String) -> Void
    /// The Mac panel's page title, above the page.
    var top: AnyView? = nil

    @State private var asking: PhoneSwitch?

    var body: some View {
        ProfileForm(top: top) {
            switch phone.phase {
            case .unknown:
                Section { ProfileLoading() }
            case .failed(let message):
                Section { ProfileFailure(message: message) { await phone.check() } }
            case .missing:
                missing
            case .ready:
                sections
            }
        }
        .task(id: isOnline) { if phone.phase != .ready, isOnline { await phone.check() } }
        .confirmationDialog(
            asking.map { Text($0.question(agentName)) } ?? Text(""),
            isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
            titleVisibility: .visible, presenting: asking
        ) { change in
            Button("Allow") { set(change.key, true) }
        } message: { change in
            Text(change.note)
        }
    }

    static var footer: LocalizedStringKey { "What the Bot reads goes into the chat and to its model provider." }

    private var choices: PhoneChoices { phone.choices(for: profile) }

    @ViewBuilder private var missing: some View {
        Section {
            Text("Needs Hermes 0.23.6 or later")
            Button("Ask Hermes…") { askHermes(PhoneAccess.installRequest) }
        } footer: {
            Text("Hermes Mobile lets a Bot use this iPhone's calendar, reminders and contacts.")
        }
    }

    @ViewBuilder private var sections: some View {
        if phone.saving.contains(profile) || phone.problems[profile] != nil {
            Section {
                if let problem = phone.problems[profile] {
                    ProfileFailure(message: problem) { await phone.set(choices, for: profile) }
                } else {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Saving…").foregroundStyle(Theme.secondaryInk)
                    }
                }
            }
        }
        Section {
            toggle("Read Events", .readsCalendar)
            toggle("Add Events", .addsEvents)
            if choices.kinds.contains(.calendar) {
                NavigationLink {
                    PhoneCalendarsPage(phone: phone, profile: profile)
                        #if os(iOS)
                            .navigationTitle("Calendars")
                            .navigationBarTitleDisplayMode(.inline)
                        #endif
                } label: {
                    LabeledContent("Calendars", value: calendarCount)
                }
            }
            notAllowed(.calendar)
        } header: {
            ProfileSectionHeader("Calendar")
        }
        Section {
            toggle("Read Reminders", .readsReminders)
            toggle("Add and Complete", .changesReminders)
            notAllowed(.reminders)
        } header: {
            ProfileSectionHeader("Reminders")
        }
        Section {
            toggle("Look Up Contacts", .contacts)
            notAllowed(.contacts)
        } header: {
            ProfileSectionHeader("Contacts")
        }
        Section {
            toggle("Current Location", .location, detail: "While Usual Bot is open")
            notAllowed(.location)
        } header: {
            ProfileSectionHeader("Location")
        } footer: {
            Text(Self.footer)
        }
    }

    /// "2 of 5": how many of the phone's calendars the Bot sees.
    private var calendarCount: String {
        _ = phone.permissionsAsked
        let all = phone.calendars()
        let chosen = all.filter { choices.calendars.contains($0.id) }.count
        return String(localized: "\(chosen) of \(all.count)")
    }

    private func toggle(_ title: LocalizedStringKey, _ key: PhoneSwitch.Key, detail: LocalizedStringKey? = nil)
        -> some View
    {
        _ = phone.permissionsAsked
        return Toggle(isOn: binding(key)) {
            if let detail {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                    Text(detail).zoomedFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                }
            } else {
                Text(title)
            }
        }
        .disabled(!isOnline || phone.permission(key.kind) == .denied)
    }

    private func binding(_ key: PhoneSwitch.Key) -> Binding<Bool> {
        Binding(
            get: { choices[keyPath: key.path] },
            set: { on in
                // Off goes at once; on asks first.
                if on { asking = PhoneSwitch(key: key) } else { set(key, false) }
            })
    }

    private func set(_ key: PhoneSwitch.Key, _ on: Bool) {
        var next = choices
        next[keyPath: key.path] = on
        Task { await phone.set(next, for: profile) }
    }

    /// iOS refused this kind: only its Settings app gives it back.
    @ViewBuilder private func notAllowed(_ kind: PhoneKind) -> some View {
        if phone.permission(kind) == .denied {
            LabeledContent {
                #if os(iOS)
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    }
                #endif
            } label: {
                Text("Not allowed in iOS Settings").foregroundStyle(Theme.secondaryInk)
            }
        }
    }
}

/// A switch on the Phone page that asks before it goes on.
struct PhoneSwitch: Identifiable {
    enum Key: CaseIterable {
        case readsCalendar, addsEvents, readsReminders, changesReminders, contacts, location

        var path: WritableKeyPath<PhoneChoices, Bool> {
            switch self {
            case .readsCalendar: \.readsCalendar
            case .addsEvents: \.addsEvents
            case .readsReminders: \.readsReminders
            case .changesReminders: \.changesReminders
            case .contacts: \.contacts
            case .location: \.location
            }
        }

        var kind: PhoneKind {
            switch self {
            case .readsCalendar, .addsEvents: .calendar
            case .readsReminders, .changesReminders: .reminders
            case .contacts: .contacts
            case .location: .location
            }
        }
    }

    let key: Key
    var id: Key { key }

    func question(_ name: String) -> String {
        switch key {
        case .readsCalendar: String(localized: "Let \(name) read your calendars?")
        case .addsEvents: String(localized: "Let \(name) add events to your calendars?")
        case .readsReminders: String(localized: "Let \(name) read your reminders?")
        case .changesReminders: String(localized: "Let \(name) add and complete reminders?")
        case .contacts: String(localized: "Let \(name) look up your contacts?")
        case .location: String(localized: "Let \(name) see where you are?")
        }
    }

    /// Under the question: a switch that changes things does it without asking each time, which
    /// the line about reading doesn't say.
    var note: LocalizedStringKey {
        switch key {
        case .addsEvents: "It adds them without asking you each time."
        case .changesReminders: "It changes them without asking you each time."
        default: PhoneAccessPage.footer
        }
    }
}

/// Which calendars the Bot reads and adds to. Every one starts chosen; a calendar you can't add
/// to says so.
struct PhoneCalendarsPage: View {
    let phone: PhoneAccess
    let profile: String

    var body: some View {
        let choices = phone.choices(for: profile)
        ProfileForm(top: nil) {
            Section {
                ForEach(phone.calendars()) { calendar in
                    Button {
                        var next = choices
                        if let index = next.calendars.firstIndex(of: calendar.id) {
                            next.calendars.remove(at: index)
                        } else {
                            next.calendars.append(calendar.id)
                        }
                        Task { await phone.set(next, for: profile) }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(calendar.title).foregroundStyle(Theme.ink)
                                if !calendar.writable {
                                    Text("Read only").zoomedFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                                }
                            }
                            Spacer(minLength: 8)
                            if choices.calendars.contains(calendar.id) {
                                Image(systemName: "checkmark").foregroundStyle(.tint)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.clickable)
                    .accessibilityAddTraits(choices.calendars.contains(calendar.id) ? .isSelected : [])
                }
            }
        }
    }
}
