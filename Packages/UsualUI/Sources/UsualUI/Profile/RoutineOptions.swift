import HermesKit
import SwiftUI

/// The editor's choices past the basics: stop after a number of runs, hand each run the last
/// one's output, and what to do about runs missed while the gateway was off. Each shows only
/// where the gateway takes it (`RoutineFeatures`).
struct RoutineOptions: View {
    @Binding var draft: RoutineDraft
    let features: RoutineFeatures
    /// A one-off runs once whatever a count says, so Stop After isn't offered for it.
    let isOneOff: Bool
    let routine: Routine?
    let agentName: String

    var body: some View {
        Section {
            if features.stopAfter, !isOneOff {
                Toggle(isOn: stopsAfter) {
                    Text("Stop after a number of runs")
                }
                if let times = draft.repeatTimes {
                    Stepper(value: Binding(get: { times }, set: { draft.repeatTimes = $0 }), in: 1...999) {
                        Text(times == 1 ? "After 1 run" : "After \(times) runs").monospacedDigit()
                    }
                    if let done = routine?.repeatCompleted, done > 0 {
                        hint(done == 1 ? "It has run 1 time so far." : "It has run \(done) times so far.")
                    }
                }
            }
            if features.continuity {
                Toggle(isOn: $draft.continuity) {
                    Text("Each run sees the last one's output")
                }
                hint("Good for watching something: \(agentName) can skip what it already told you.")
            }
            if features.missedRuns {
                Picker("Missed runs", selection: $draft.catchUp) {
                    Text("Hermes's default").tag(Bool?.none)
                    Text("Run once when back").tag(Bool?.some(true))
                    Text("Skip them").tag(Bool?.some(false))
                }
                .pickerStyle(.menu)
                .clickable()
                hint("What happens to a run whose time passed while the gateway was off.")
            }
        } header: {
            Text("Options")
        }
    }

    /// On, it starts at the count it had, or 5.
    private var stopsAfter: Binding<Bool> {
        Binding {
            draft.repeatTimes != nil
        } set: { on in
            draft.repeatTimes = on ? (routine?.repeatTimes ?? 5) : nil
        }
    }

    private func hint(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .scaledFont(size: 12)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
    }
}
