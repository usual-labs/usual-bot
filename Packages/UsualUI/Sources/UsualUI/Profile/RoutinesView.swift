import HermesKit
import SwiftUI

/// The agent's routines: each one's schedule, switch and last result, and New Routine. Opening one
/// shows its detail in a sheet, or in the Mac's side panel in place of the list (`inPlace`).
struct RoutinesView: View {
    let list: RoutineList
    let agentName: String
    /// The Mac panel's page title, above the page.
    var top: AnyView? = nil
    /// The routine page open in place of the list, in a side panel; `nil` opens them as sheets.
    var inPlace: Binding<RoutineSheet?>? = nil

    @State private var sheet: RoutineSheet?

    var body: some View {
        Group {
            if let inPlace, let open = inPlace.wrappedValue {
                RoutinePage(sheet: open, list: list, agentName: agentName) { inPlace.wrappedValue = nil }
                    .environment(\.routinePanel, RoutinePanel { inPlace.wrappedValue = nil })
                    .environment(\.mediaProfile, list.profile)
            } else {
                page
            }
        }
        // Next-run times move on, and jobs can change from chat: keep the list fresh while it shows.
        .task(id: list.profile) { await RoutineRefresh.keep([list]) }
    }

    /// Opens `routine`'s page: in place in a panel, else as a sheet.
    private func show(_ page: RoutineSheet) {
        if let inPlace { inPlace.wrappedValue = page } else { sheet = page }
    }

    private var page: some View {
        ProfileForm(top: top) {
            Section {
                switch list.phase {
                case .loading:
                    ProfileLoading()
                case .failed(let message):
                    ProfileFailure(message: message) { await list.refresh() }
                case .ready:
                    if list.routines.isEmpty {
                        Text(
                            "No routines yet. A routine has \(agentName) do something on a schedule."
                        )
                        .foregroundStyle(.secondary)
                    }
                    ForEach(list.routines) { routine in
                        RoutineRow(routine: routine, list: list) { show(.routine(routine.id)) }
                    }
                    if let problem = list.problem {
                        Text(problem).foregroundStyle(Theme.danger)
                    }
                }
            } header: {
                ProfileSectionHeader("Scheduled") {
                    Button("New Routine", systemImage: "plus") { show(.new) }
                        .tip("New Routine")
                        .disabled(list.phase != .ready)
                }
            } footer: {
                Text("Or ask \(agentName) in chat, like “every Monday at 9, check our dependencies”.")
            }
        }
        #if DEBUG
            .task(id: "\(list.phase) \(list.templatePhase)") { openFromLaunch() }
        #endif
        .sheet(item: $sheet) { sheet in
            RoutinePage(sheet: sheet, list: list, agentName: agentName) { self.sheet = nil }
                .environment(\.mediaProfile, list.profile)
        }
    }
}

/// New Routine or one routine's page, wherever it shows.
struct RoutinePage: View {
    let sheet: RoutineSheet
    let list: RoutineList
    let agentName: String
    let done: () -> Void

    var body: some View {
        switch sheet {
        case .new:
            NewRoutineSheet(list: list, agentName: agentName, done: done)
        case .routine(let id):
            RoutineDetail(list: list, id: id, agentName: agentName)
        }
    }
}

#if DEBUG
    extension RoutinesView {
        /// `USUALBOT_OPEN_ROUTINE=new`, `=new/<template key>`, `=<id>`, `=<id>/edit`, `=<id>/run` (its
        /// latest run) or `=<id>/start` (Run Now) opens that sheet once the list loads, for
        /// screenshots without clicking.
        static let launchRoute = ProcessInfo.processInfo.environment["USUALBOT_OPEN_ROUTINE"]?
            .split(separator: "/").map(String.init)

        fileprivate func openFromLaunch() {
            guard let route = Self.launchRoute, list.phase == .ready, sheet == nil, inPlace?.wrappedValue == nil
            else { return }
            if route.first == "new" {
                // A template's form waits for the templates.
                guard route.count == 1 || list.templatePhase != .loading else { return }
                show(.new)
            } else if let id = route.first, list.routines.contains(where: { $0.id == id }) {
                show(.routine(id))
            }
        }
    }
#endif

/// Keeps routine lists fresh while a view shows them: next-run times move on, and jobs change from
/// chat or another device. Every 30 seconds, and every 5 while a run is going, to see it end.
enum RoutineRefresh {
    /// `templates`: also load New Routine's templates, for a page that offers it.
    @MainActor static func keep(_ lists: [RoutineList], templates: Bool = true) async {
        while !Task.isCancelled {
            // One list after another: a task group here trips the compiler's isolation checker.
            for list in lists {
                await list.refresh()
                // Ready before New Routine opens, so a gateway without templates goes straight to
                // the blank form.
                if templates, list.phase == .ready { await list.loadTemplates() }
            }
            let busy = lists.contains { list in list.routines.contains { list.isRunning($0) } }
            try? await Task.sleep(for: .seconds(busy ? 5 : 30))
        }
    }
}

/// What the routine sheet shows.
enum RoutineSheet: Identifiable, Hashable {
    case new
    case routine(Routine.ID)

    var id: Self { self }
}

struct RoutineRow: View {
    let routine: Routine
    let list: RoutineList
    let open: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            // Plain, so a tap on the switch doesn't open the routine too: a list row runs every
            // bordered button in it.
            Button(action: open) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(routine.title(in: list.profile))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                    RoutineStatus.text(for: routine, isRunning: list.isRunning(routine))
                        .zoomedFont(.subheadline)
                        .lineLimit(6)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .accessibilityElement(children: .combine)
            .accessibilityHint(Text("Shows the routine and its runs"))
            Toggle(isOn: Binding(get: { routine.isOn }, set: { list.setOn($0, for: routine) })) {
                Text(routine.title(in: list.profile))
            }
            .labelsHidden()
            .disabled(routine.isFinished)
        }
    }
}

/// "Weekdays at 8:00 AM · next tomorrow", with a failed last run in red and its reason after.
enum RoutineStatus {
    /// " · " with a no-break space before the dot, so a line never starts with it.
    static let separator = "\u{00A0}· "

    static func text(for routine: Routine, isRunning: Bool, now: Date = .now) -> Text {
        let schedule = Text(schedule(of: routine)).foregroundStyle(Theme.secondaryInk)
        let dot = Text(verbatim: separator).foregroundStyle(Theme.secondaryInk)
        if isRunning { return Text("\(schedule)\(dot)\(Text("Running now…").foregroundStyle(Theme.ink))") }
        let status = status(for: routine, now: now)
        guard !status.isEmpty else { return schedule }
        let wentWrong = routine.lastRunFailed || routine.lastRunBlocked
        let styled = Text(status).foregroundStyle(wentWrong ? Theme.danger : Theme.secondaryInk)
        guard !routine.schedule.isEmpty else { return styled }
        return Text("\(schedule)\(dot)\(styled)")
    }

    /// The schedule in words, its times named with their clock when that isn't this device's: a
    /// job set up elsewhere runs on the gateway's. A one-off's delay is written once, when it is
    /// made, so the row says only "Once" and the live time comes from `nextRun`.
    static func schedule(of routine: Routine, device: TimeZone = .current) -> String {
        if RoutineSchedule.isOneOff(routine.schedule) { return String(localized: "Once") }
        return RoutineSchedule.plainWords(routine.schedule, clock: routine.otherClock(from: device))
    }

    /// `failure`: whether a failed last run is part of it, as in the list. The detail says it apart.
    static func status(for routine: Routine, failure: Bool = true, now: Date = .now) -> String {
        if routine.isFinished { return String(localized: "Finished") }
        if !routine.isOn { return String(localized: "Paused") }
        // A time already past is not "next": the row leaves it out.
        let next = routine.nextRun.flatMap { run -> String? in
            guard run > now else { return nil }
            let words = relative(run, to: now)
            // A one-off already says "Once", so its time is the live "in 2 hours", not "next …".
            if RoutineSchedule.isOneOff(routine.schedule) { return words }
            return String(localized: "next \(words)")
        }
        if failure, routine.lastRunBlocked {
            let blocked = routine.lastError.map { String(localized: "Last run didn't start: \($0)") }
            return [blocked ?? String(localized: "Last run didn't start"), next].compactMap { $0 }.joined(
                separator: separator)
        }
        if failure, routine.lastRunFailed {
            let failed = routine.lastError.map { String(localized: "Last run failed: \($0)") }
            return [failed ?? String(localized: "Last run failed"), next].compactMap { $0 }.joined(separator: separator)
        }
        if failure, routine.deliveryError != nil {
            return [String(localized: "Last result wasn't posted"), next].compactMap { $0 }.joined(separator: separator)
        }
        return next ?? ""
    }

    /// The same relative words the row has always used, against the clock the caller passes.
    private static func relative(_ date: Date, to now: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        formatter.dateTimeStyle = .named
        return formatter.localizedString(for: date, relativeTo: now)
    }
}
