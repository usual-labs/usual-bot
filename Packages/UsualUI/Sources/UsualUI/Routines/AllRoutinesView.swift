import HermesKit
import SwiftUI

/// A routine page to open from the Routines view: whose, and which page.
struct OpenRoutine: Identifiable, Hashable {
    let contactID: Contact.ID
    let page: RoutineSheet

    var id: Self { self }
}

/// The Inbox, for the Routines view to show beside List and Week.
struct InboxAccess {
    let inbox: RoutineInbox
    /// Reads every Bot's Inbox.
    let refresh: () async -> Void
    let open: (InboxResult) -> Void
    /// The result open beside the list, to show it chosen.
    var opened: InboxResult.ID? = nil
}

/// Every Bot's routines in one place: a list grouped by Bot, the soonest to run first, the coming
/// week day by day, or the Inbox of results. Opening a routine or a result is left to the caller:
/// the Mac's side panel. iPhone has no all-Bots Routines screen.
struct AllRoutinesView: View {
    enum Mode: String, CaseIterable, Identifiable {
        case list, week, inbox

        var id: Self { self }

        /// `UserDefaults` key: a notification about a result sets it to `inbox` before opening.
        static let key = "routinesMode"
    }

    let groups: [RoutineGroup]
    /// `nil`, or an Inbox no Bot has (Hermes before 0.23.6), leaves the Inbox out.
    var inbox: InboxAccess? = nil
    let open: (OpenRoutine) -> Void
    /// What's open beside the list, to show it chosen.
    var opened: OpenRoutine? = nil

    @AppStorage(Mode.key) private var mode = Mode.list
    @Environment(\.gatewayOnline) private var isOnline

    private var shown: [RoutineGroup] { RoutineGroup.ordered(groups) }

    var body: some View {
        Form {
            Section {
                Picker("Show", selection: $mode) {
                    Text("List").tag(Mode.list)
                    Text("Week").tag(Mode.week)
                    if let inbox = shownInbox {
                        let unread = inbox.inbox.unreadCount
                        (unread > 0 ? Text("Inbox (\(unread))") : Text("Inbox")).tag(Mode.inbox)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                if !isOnline {
                    Label(
                        "Offline. These may be out of date.",
                        systemImage: "wifi.slash"
                    )
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                }
                if let failing = failingSummary {
                    Label(failing, systemImage: "exclamationmark.triangle.fill")
                        .scaledFont(size: 13, weight: .medium)
                        .foregroundStyle(Theme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            switch shownMode {
            case .list: list
            case .week: RoutineWeekView(groups: shown, open: open)
            case .inbox:
                if let inbox = shownInbox {
                    InboxList(
                        inbox: inbox.inbox, groups: groups, refresh: inbox.refresh, open: inbox.open,
                        opened: inbox.opened)
                }
            }
        }
        .formStyle(.grouped)
        // The side panel keeps 390 points. At the window's 520 the list takes what is left, so
        // the picture viewer over the window is laid out at the window's width.
        .frame(minWidth: 0, maxWidth: .infinity)
        .thinScroller()
        .toggleStyle(.systemSwitch)
        // Every Bot's, while this shows; templates load when New Routine opens.
        .task(id: groups.map(\.id)) { await RoutineRefresh.keep(groups.map(\.list), templates: false) }
    }

    /// The Inbox, when a Bot has one.
    private var shownInbox: InboxAccess? {
        inbox.flatMap { $0.inbox.isAvailable ? $0 : nil }
    }

    /// The Inbox chosen on a gateway without one shows the list.
    private var shownMode: Mode { mode == .inbox && shownInbox == nil ? .list : mode }

    /// "2 routines went wrong last time", so a failure is seen before scrolling to it.
    private var failingSummary: String? {
        let count = groups.flatMap(\.list.routines).filter { $0.lastRunFailed || $0.lastRunBlocked }.count
        switch count {
        case 0: return nil
        case 1: return String(localized: "1 routine went wrong last time, marked in red.")
        default: return String(localized: "\(count) routines went wrong last time, marked in red.")
        }
    }

    @ViewBuilder private var list: some View {
        let withRoutines = shown.filter { !$0.list.routines.isEmpty }
        if withRoutines.isEmpty {
            Section {
                if groups.contains(where: { $0.list.phase == .loading }) && isOnline {
                    ProfileLoading()
                } else if let failure = failure {
                    Text(failure).foregroundStyle(Theme.secondaryInk)
                } else {
                    Text(
                        "No routines yet. Add one on a Bot's page, or ask the Bot in chat."
                    )
                    .foregroundStyle(Theme.secondaryInk)
                }
            }
        }
        ForEach(withRoutines) { group in
            Section {
                ForEach(group.ordered) { routine in
                    RoutineRow(routine: routine, list: group.list) {
                        open(OpenRoutine(contactID: group.id, page: .routine(routine.id)))
                    }
                    .listRowBackground(isOpened(group, routine) ? Theme.ink.opacity(0.08) : nil)
                }
                if let problem = group.list.problem {
                    Text(problem).foregroundStyle(Theme.danger)
                }
            } header: {
                header(group)
            }
        }
        let without = shown.filter { $0.list.phase == .ready && $0.list.routines.isEmpty }
        if !withRoutines.isEmpty, !without.isEmpty {
            Section {
                ForEach(without) { group in
                    Button {
                        open(OpenRoutine(contactID: group.id, page: .new))
                    } label: {
                        Label("New Routine for \(group.contact.name)", systemImage: "plus")
                    }
                    .buttonStyle(.clickable)
                }
            } header: {
                Text("No routines yet")
            }
        }
    }

    /// Why nothing loaded, when every Bot's list failed the same way.
    private var failure: String? {
        for group in groups {
            if case .failed(let message) = group.list.phase { return message }
        }
        return nil
    }

    private func isOpened(_ group: RoutineGroup, _ routine: Routine) -> Bool {
        opened == OpenRoutine(contactID: group.id, page: .routine(routine.id))
    }

    private func header(_ group: RoutineGroup) -> some View {
        HStack(spacing: 8) {
            AgentAvatar(contact: group.contact.withoutActivity, size: 22)
                .accessibilityHidden(true)
            Text(group.contact.name)
                .zoomedFont(.subheadline)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            Button("New Routine for \(group.contact.name)", systemImage: "plus") {
                open(OpenRoutine(contactID: group.id, page: .new))
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .clickable()
            .tip("New Routine", hint: false)
            .disabled(group.list.phase != .ready)
        }
        .textCase(nil)
    }
}

extension Contact {
    /// For a small avatar in a list, which never pulses.
    var withoutActivity: Contact {
        var copy = self
        copy.activity = .idle
        return copy
    }
}

/// The coming seven days, each with the routines that run on it and when.
struct RoutineWeekView: View {
    let groups: [RoutineGroup]
    let open: (OpenRoutine) -> Void

    var body: some View {
        let days = Self.days(groups)
        ForEach(days, id: \.start) { day in
            Section {
                if day.entries.isEmpty {
                    Text("Nothing runs.")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                }
                ForEach(day.entries, id: \.id) { entry in
                    Button {
                        open(OpenRoutine(contactID: entry.group.id, page: .routine(entry.routine.id)))
                    } label: {
                        row(entry)
                    }
                    .buttonStyle(.clickable)
                }
            } header: {
                Text(Self.title(day.start))
                    .zoomedFont(.subheadline)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityAddTraits(.isHeader)
            }
        }
        Section {
        } footer: {
            Text("Paused routines aren't shown. Times are this device's.")
        }
    }

    private func row(_ entry: Entry) -> some View {
        let wentWrong = entry.routine.lastRunFailed || entry.routine.lastRunBlocked
        return HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(Self.times(entry))
                .scaledFont(size: 13, weight: .medium)
                .monospacedDigit()
                .foregroundStyle(Theme.ink)
                .zoomedFrame(minWidth: 72, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.routine.title(in: entry.group.list.profile))
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                HStack(spacing: 5) {
                    AgentAvatar(contact: entry.group.contact.withoutActivity, size: 14)
                        .accessibilityHidden(true)
                    Text(entry.group.contact.name)
                    if wentWrong {
                        Text("· last run went wrong").foregroundStyle(Theme.danger)
                    }
                }
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
            }
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Shows the routine"))
    }

    /// "9:00 AM", or "96 times from 12:00 AM" for one that runs often.
    private static func times(_ entry: Entry) -> String {
        let first = entry.first.formatted(date: .omitted, time: .shortened)
        return entry.count == 1 ? first : String(localized: "\(entry.count)× from \(first)")
    }

    /// "Today", "Tomorrow", then "Friday, Dec 12".
    private static func title(_ day: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(day) { return String(localized: "Today") }
        if calendar.isDateInTomorrow(day) { return String(localized: "Tomorrow") }
        return day.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())
    }

    struct Entry {
        let group: RoutineGroup
        let routine: Routine
        let first: Date
        let count: Int

        var id: String { "\(group.id) \(routine.id)" }
    }

    struct Day {
        let start: Date
        var entries: [Entry]
    }

    /// Each Bot's week, merged day by day in time order.
    @MainActor static func days(_ groups: [RoutineGroup], now: Date = .now) -> [Day] {
        var merged: [Day] = []
        for group in groups {
            let byID = Dictionary(group.list.routines.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for (index, day) in RoutineWeek.days(group.list.routines, from: now).enumerated() {
                if merged.count <= index { merged.append(Day(start: day.start, entries: [])) }
                merged[index].entries += day.entries.compactMap { entry in
                    byID[entry.routineID].map {
                        Entry(group: group, routine: $0, first: entry.first, count: entry.count)
                    }
                }
            }
        }
        if merged.isEmpty {
            merged = RoutineWeek.days([], from: now).map { Day(start: $0.start, entries: []) }
        }
        for index in merged.indices { merged[index].entries.sort { $0.first < $1.first } }
        return merged
    }
}
