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
                LabeledContent {
                    stop
                } label: {
                    Label {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(BackgroundProcess.plainSummary).foregroundStyle(Theme.ink)
                            detail(since: since)
                        }
                    } icon: {
                        PulsingDot()
                            #if os(iOS)
                                .frame(width: iconWidth)
                            #endif
                    }
                }
            } header: {
                ProfileSectionHeader("Running")
            }
        }
    }

    /// How long it's run, or that Stop waits for the link.
    @ViewBuilder private func detail(since: Date) -> some View {
        Group {
            if thread.isAttached {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    Text(RunTime.text(context.date.timeIntervalSince(since))).monospacedDigit()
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
            .tip("Stops it, and tells the Bot.")
            .accessibilityLabel(Text("Stop what's running in the background"))
        }
    }
}
