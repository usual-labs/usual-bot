import HermesKit
import SwiftUI

/// The agent's routines: each one's schedule, switch and last result, and New Routine. Opening one
/// shows its detail in a sheet, or in the Mac's side panel in place of the list (`inPlace`).
struct RoutinesView: View {
    let list: RoutineList
    let agentName: String
    /// The sheet's picture viewer. Required: a routine's run can hold a picture.
    let library: LibraryReading?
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
                .sheetPictureViewer(library: library)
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
                        .fixedSize(horizontal: false, vertical: true)
                    RoutineStatus.scheduleText(for: routine, isRunning: list.isRunning(routine))
                        .zoomedFont(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                    if !list.isRunning(routine), let error = RoutineStatus.errorLine(for: routine) {
                        Text(error)
                            .zoomedFont(.subheadline)
                            .foregroundStyle(Theme.danger)
                            .lineLimit(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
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

/// "Weekdays at 8:00 AM · next tomorrow". The list row keeps the schedule and the time on their
/// own line, never cut, and puts a failed run's gateway text under it.
enum RoutineStatus {
    /// " · " with a no-break space before the dot, so a line never starts with it.
    static let separator = "\u{00A0}· "

    /// The row's schedule and time, in our words. A next time that has passed is left off.
    static func scheduleLine(for routine: Routine, isRunning: Bool, now: Date = .now) -> String {
        var parts: [String] = []
        let words = scheduleWords(of: routine)
        if !words.isEmpty { parts.append(words) }
        if isRunning {
            parts.append(String(localized: "Running now…"))
        } else if routine.isFinished {
            parts.append(String(localized: "Finished"))
        } else if !routine.isOn {
            parts.append(String(localized: "Paused"))
        } else if let next = routine.nextRun, next > now {
            let relative = RoutineDescriptions.relativeWords(next, now: now)
            parts.append(
                isOneOff(routine)
                    ? relative : String(localized: "next \(relative)"))
        }
        if !isRunning {
            if routine.lastRunBlocked {
                parts.append(String(localized: "Last run didn't start"))
            } else if routine.lastRunFailed {
                parts.append(String(localized: "Last run failed"))
            } else if routine.deliveryError != nil {
                parts.append(String(localized: "Last result wasn't posted"))
            }
        }
        return keepingNumberWithUnit(parts.joined(separator: separator))
    }

    /// "7 hours", "6:00 AM": a no-break space between a digit and the word after it, so a wrap
    /// cannot part them. Only that pair. A narrow no-break space from the clock is made the same.
    static func keepingNumberWithUnit(_ line: String) -> String {
        var result = ""
        let scalars = Array(line.unicodeScalars)
        for (index, scalar) in scalars.enumerated() {
            let space = scalar == " " || scalar == "\u{202F}"
            let afterDigit = index > 0 && CharacterSet.decimalDigits.contains(scalars[index - 1])
            let beforeWord =
                index + 1 < scalars.count && CharacterSet.letters.contains(scalars[index + 1])
            if space && afterDigit && beforeWord {
                result.append("\u{00A0}")
            } else {
                result.unicodeScalars.append(scalar)
            }
        }
        return result
    }

    static func scheduleText(for routine: Routine, isRunning: Bool, now: Date = .now) -> Text {
        let line = scheduleLine(for: routine, isRunning: isRunning, now: now)
        if isRunning, let range = line.range(of: String(localized: "Running now…"), options: .backwards) {
            let head = String(line[..<range.lowerBound])
            return Text(
                "\(Text(head).foregroundStyle(Theme.secondaryInk))\(Text("Running now…").foregroundStyle(Theme.ink))"
            )
        }
        let failed = routine.lastRunFailed || routine.lastRunBlocked || routine.deliveryError != nil
        guard failed, let mark = failureMark(for: routine), let range = line.range(of: mark, options: .backwards)
        else {
            return Text(line).foregroundStyle(Theme.secondaryInk)
        }
        let head = String(line[..<range.lowerBound])
        let tail = String(line[range.upperBound...])
        return Text(
            "\(Text(head).foregroundStyle(Theme.secondaryInk))\(Text(mark).foregroundStyle(Theme.danger))\(Text(tail).foregroundStyle(Theme.secondaryInk))"
        )
    }

    /// The gateway's text for a run that failed, didn't start, or whose result wasn't posted.
    static func errorLine(for routine: Routine) -> String? {
        if routine.lastRunFailed || routine.lastRunBlocked { return routine.lastError }
        return routine.deliveryError
    }

    private static func failureMark(for routine: Routine) -> String? {
        if routine.lastRunBlocked { return String(localized: "Last run didn't start") }
        if routine.lastRunFailed { return String(localized: "Last run failed") }
        if routine.deliveryError != nil { return String(localized: "Last result wasn't posted") }
        return nil
    }

    /// A one-off reads "Once": the gateway's "once in 3h" is written once and goes stale.
    private static func scheduleWords(of routine: Routine) -> String {
        if isOneOff(routine) { return String(localized: "Once") }
        return schedule(of: routine)
    }

    private static func isOneOff(_ routine: Routine) -> Bool {
        routine.isOneOff || RoutineSchedule.isOneOff(routine.schedule)
    }

    /// The schedule in words, its times named with their clock when that isn't this device's: a
    /// job set up elsewhere runs on the gateway's.
    static func schedule(of routine: Routine, device: TimeZone = .current) -> String {
        RoutineSchedule.plainWords(routine.schedule, clock: routine.otherClock(from: device))
    }

    /// `failure`: whether a failed last run is part of it, as in the list. The detail says it apart.
    static func status(for routine: Routine, failure: Bool = true, now: Date = .now) -> String {
        if routine.isFinished { return String(localized: "Finished") }
        if !routine.isOn { return String(localized: "Paused") }
        let next = routine.nextRun.map {
            String(localized: "next \(RoutineDescriptions.relativeWords($0, now: now))")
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
}
