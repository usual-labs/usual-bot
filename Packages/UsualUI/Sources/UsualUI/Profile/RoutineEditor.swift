import HermesKit
import SwiftUI

/// New Routine, or Edit for an existing one: a name, what to do, when, and where results go.
/// The gateway checks the schedule; when it can't read one, its own explanation shows here.
struct RoutineEditor: View {
    let list: RoutineList
    /// `nil` for a new routine.
    let routine: Routine?
    let agentName: String
    /// Back to New Routine's templates; `nil` where it didn't come from them.
    var back: (() -> Void)? = nil
    /// Saved (with the routine) or cancelled (`nil`).
    let done: (Routine?) -> Void

    @State private var draft: RoutineDraft
    @State private var choice: RoutineSchedule.Choice
    @State private var custom: String
    @State private var isSaving = false
    @State private var problem: String?
    /// While you write what to do, Return starts a new line instead of saving.
    @FocusState private var writingPrompt: Bool

    init(
        list: RoutineList, routine: Routine?, agentName: String, back: (() -> Void)? = nil,
        done: @escaping (Routine?) -> Void
    ) {
        self.list = list
        self.routine = routine
        self.agentName = agentName
        self.back = back
        self.done = done
        let draft = routine.map { RoutineDraft($0, profile: list.profile) } ?? RoutineDraft()
        let choice = routine.map { RoutineSchedule.Choice($0.scheduleText) } ?? .init(preset: .daily)
        _draft = State(initialValue: draft)
        _choice = State(initialValue: choice)
        _custom = State(initialValue: choice.preset == .custom ? draft.schedule : "")
    }

    var body: some View {
        RoutineForm(
            title: Text(routine == nil ? "New Routine" : "Edit Routine"),
            back: back.map { SheetBack(label: Text("Back to templates"), perform: $0) },
            cancel: { done(nil) },
            action: SheetAction(
                title: routine == nil ? "Create" : "Save", isEnabled: canSave, isDefault: !writingPrompt, perform: save),
            busy: isSaving ? (routine == nil ? "Creating…" : "Saving…") : nil
        ) {
            Form {
                field("Name") {
                    TextField("Name", text: $draft.name, prompt: Text("Optional, like Morning brief"))
                        .textInputTint()
                        .labelsHidden()
                }
                whatToDo
                when
                results
                if list.features.hasOptions {
                    RoutineOptions(
                        draft: $draft, features: list.features, isOneOff: RoutineSchedule.isOneOff(schedule),
                        routine: routine, agentName: agentName)
                }
                if let problem {
                    Section {
                        Text(problem)
                            .foregroundStyle(Theme.danger)
                            .textSelection(.enabled)
                    }
                }
            }
        }
        .routineSheetFrame(height: 560)
    }

    @ViewBuilder private var whatToDo: some View {
        if let routine, routine.worksWithoutPrompt, routine.prompt.trimmingCharacters(in: .whitespaces).isEmpty {
            field("What to do") {
                Text("Runs a script or skills set up in Hermes. Change them there.")
                    .scaledFont(size: 13.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else {
            field("What to do") {
                TextEditor(text: $draft.prompt)
                    .textInputTint()
                    .focused($writingPrompt)
                    .scaledFont(size: 14)
                    .scrollContentBackground(.hidden)
                    // The Mac drew a full-height knob in the empty box, with nothing to scroll.
                    .scrollIndicators(draft.prompt.isEmpty ? .never : .automatic)
                    .zoomedFrame(minHeight: 110)
                    .overlay(alignment: .topLeading) {
                        if draft.prompt.isEmpty {
                            // TextEditor has no prompt of its own.
                            Text("Like “Check our dependencies for updates”")
                                .scaledFont(size: 14)
                                .foregroundStyle(.tertiary)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 8)
                                .allowsHitTesting(false)
                                .accessibilityHidden(true)
                        }
                    }
                    .accessibilityLabel(Text("What to do"))
            }
        }
    }

    private var when: some View {
        field("When") {
            Picker("Repeats", selection: $choice.preset) {
                ForEach(RoutineSchedule.Preset.allCases) { preset in
                    Text(Self.title(preset)).tag(preset)
                }
            }
            .clickable()
            .pickerStyle(.menu)
            if choice.preset == .weekly {
                Picker("Day", selection: $choice.weekday) {
                    // Monday first, as most calendars here start the week.
                    ForEach([1, 2, 3, 4, 5, 6, 0], id: \.self) { day in
                        Text(RoutineSchedule.weekdayName(day)).tag(day)
                    }
                }
                .clickable()
                .pickerStyle(.menu)
            }
            if choice.preset.hasTime {
                DatePicker("Time", selection: time, displayedComponents: .hourAndMinute)
                    .clickable()
            }
            if choice.preset.hasAmount {
                HStack(spacing: 10) {
                    Stepper(value: $choice.amount, in: 1...999) {
                        (choice.preset == .once ? Text("In \(choice.amount)") : Text("Every \(choice.amount)"))
                            .monospacedDigit()
                    }
                    .accessibilityValue(Text(RoutineSchedule.plainWords(choice.expression ?? "")))
                    Picker("Unit", selection: $choice.unit) {
                        Text("minutes").tag(RoutineSchedule.Unit.minutes)
                        Text("hours").tag(RoutineSchedule.Unit.hours)
                        Text("days").tag(RoutineSchedule.Unit.days)
                    }
                    .labelsHidden()
                    .pickerStyle(.menu)
                    .clickable()
                    .fixedSize()
                }
            }
            if choice.preset == .custom {
                VaultTextField(title: "Like every 2h or weekdays at 9am", text: $custom, isLiteral: true)
                Text(
                    "Also “every monday 9am”, “in 2h” to run once, or cron like “0 9 * * 1-5”."
                )
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
            } else if let expression = choice.expression {
                // An existing routine keeps its clock; a new one keeps this device's.
                Text(RoutineSchedule.plainWords(expression, clock: routine?.otherClock()))
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
    }

    private var results: some View {
        field("Send results to") {
            Picker("Send results to", selection: $draft.delivery) {
                RoutineDeliveryChoices(list: list, original: original)
            }
            .clickable()
            .labelsHidden()
            // Radio buttons on the Mac; iPhone has none, so a menu there.
            #if os(macOS)
                .pickerStyle(.radioGroup)
            #else
                .pickerStyle(.menu)
            #endif
            Text(resultsHint)
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
        }
        .task { await list.loadDeliveryTargets() }
    }

    private var original: RoutineDelivery? {
        routine.map { RoutineDelivery(deliver: $0.deliver, profile: list.profile) }
    }

    private var resultsHint: String {
        switch draft.delivery {
        case .thisChat:
            String(localized: "\(agentName) reads it here and replies, which uses a turn.")
        case .pastRunsOnly:
            String(localized: "Nothing is posted. Open the routine to read each run.")
        case .inbox:
            String(localized: "Filed unread in the Inbox, under Routines. Reply there to carry it on.")
        case .elsewhere(let raw) where list.deliveryTargets.contains(where: { $0.id == raw }):
            String(localized: "Posted in its home channel there.")
        case .elsewhere:
            String(localized: "Set up in Hermes. Usual Bot leaves it as it is.")
        }
    }

    private var schedule: String { choice.expression ?? custom }

    private var canSave: Bool {
        var filled = draft
        filled.schedule = schedule
        return filled.isComplete(editing: routine) && !isSaving
    }

    /// The preset's time of day, for the time picker.
    private var time: Binding<Date> {
        Binding {
            Calendar.current.date(bySettingHour: choice.hour, minute: choice.minute, second: 0, of: .now) ?? .now
        } set: { date in
            let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
            choice.hour = parts.hour ?? choice.hour
            choice.minute = parts.minute ?? choice.minute
        }
    }

    private func save() {
        guard canSave else { return }
        var filled = draft
        filled.schedule = schedule
        isSaving = true
        problem = nil
        Task {
            defer { isSaving = false }
            do {
                if let routine {
                    done(try await list.save(filled, to: routine))
                } else {
                    done(try await list.create(filled))
                }
            } catch {
                // The form stays as typed, to fix and save again.
                problem = RoutineList.describe(error)
            }
        }
    }

    private func field(_ label: LocalizedStringKey, @ViewBuilder content: () -> some View) -> some View {
        Section {
            content()
        } header: {
            Text(label)
        }
    }

    /// The row under the picker says how long: "In 30 minutes".
    static func title(_ preset: RoutineSchedule.Preset) -> String {
        switch preset {
        case .daily: String(localized: "Every day")
        case .weekdays: String(localized: "Weekdays")
        case .weekly: String(localized: "Every week")
        case .monthly: String(localized: "Every month, on the 1st")
        case .hourly: String(localized: "Every hour")
        case .every15Minutes: String(localized: "Every 15 minutes")
        case .interval: String(localized: "Interval")
        case .once: String(localized: "Once")
        case .custom: String(localized: "Custom")
        }
    }
}
