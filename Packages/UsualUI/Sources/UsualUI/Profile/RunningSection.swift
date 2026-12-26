import HermesKit
import SwiftUI

/// First on the Bot's profile while commands it left running in this chat still run: that it works
/// in the background, for how long, and Stop. The Simple view's chat has no bar for them, only a
/// line under the name (`NameLine`), and the name opens this; the Advanced view has its bar too.
/// The profile animates it coming and going, so what's below slides rather than jumps.
struct RunningSection: View {
    let thread: ChatThread
    #if os(iOS)
        /// The Settings tiles' width (`ProfileRowIcon`), so the dot sits in their column.
        @ScaledMetric(relativeTo: .body) private var iconWidth: CGFloat = 29
    #endif

    private var processes: [BackgroundProcess] { thread.runningProcesses }

    var body: some View {
        if let since = processes.map(\.startedAt).min() {
            Section {
                #if os(iOS)
                    LabeledContent {
                        stop
                    } label: {
                        Label {
                            lines(since: since)
                        } icon: {
                            PulsingDot().frame(width: iconWidth)
                        }
                    }
                #else
                    // The panel's This Chat rows have no icon column, so a Label's would indent the
                    // text past theirs: the dot starts where their text does. A Label and
                    // LabeledContent also hold the dot and Stop to the first line; they centre on
                    // both, as on iPhone.
                    HStack(spacing: 8) {
                        PulsingDot()
                        lines(since: since)
                        Spacer(minLength: 8)
                        stop
                    }
                    // As tall as the row was as a LabeledContent, so nothing below it moves.
                    .padding(.vertical, 1)
                #endif
            } header: {
                ProfileSectionHeader("Running")
            }
        }
    }

    private func lines(since: Date) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(BackgroundProcess.plainSummary).foregroundStyle(Theme.ink)
            detail(since: since)
        }
    }

    /// How long it's run, or that Stop waits for the link.
    @ViewBuilder private func detail(since: Date) -> some View {
        Group {
            if thread.isAttached {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    let seconds = context.date.timeIntervalSince(since)
                    Text(RunTime.text(seconds)).monospacedDigit().accessibilityLabel(RunTime.spoken(seconds))
                }
            } else {
                Text("Offline")
            }
        }
        #if os(iOS)
            .font(.subheadline)
        #else
            .zoomedFont(.subheadline)
        #endif
        .foregroundStyle(Theme.secondaryInk)
        .lineLimit(1)
    }

    @ViewBuilder private var stop: some View {
        if processes.allSatisfy({ thread.stoppingProcesses.contains($0.id) }) {
            ProgressView().controlSize(.small)
        } else {
            Button("Stop") {
                for process in processes { thread.stopProcess(process.id) }
            }
            // Only the word takes the tap, not the whole row.
            .buttonStyle(.clickable(.borderless))
            .fixedSize()
            .disabled(!thread.isAttached)
            .tip(thread.isAttached ? "" : String(localized: "Reconnect to stop it"), hint: false)
            .accessibilityHint(Text("Stops it, and tells the Bot."))
            .accessibilityLabel(Text("Stop what's running in the background"))
        }
    }
}
