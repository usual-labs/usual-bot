import HermesKit
import SwiftUI

/// Background commands the Bot left running in this chat, above the message box: one line saying
/// what runs and for how long, and on a tap each command with its latest output and a Stop. Before
/// it, only the sidebar's dot said anything was running, and a reply that ended said nothing more.
/// When the last one ends the bar goes, and the chat's line for it says how it ended. The Simple
/// view says only that the Bot works in the background, for how long, and Stop: a command reads as
/// code, and Hermes doesn't say what one is for.
struct ProcessesBar: View {
    let thread: ChatThread
    @State private var isOpen = false
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    private var processes: [BackgroundProcess] { thread.runningProcesses }

    var body: some View {
        if advanced { detailed } else { plain }
    }

    private var plain: some View {
        HStack(spacing: 8) {
            PulsingDot().zoomedFrame(width: 16)
            Text(BackgroundProcess.plainSummary)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
                .layoutPriority(-1)
            if let since = processes.map(\.startedAt).min() { RunTime(since: since) }
            Spacer(minLength: 0)
            if !thread.isAttached {
                Text("Offline").scaledFont(size: 12).foregroundStyle(Theme.secondaryInk).fixedSize()
            }
            if processes.allSatisfy({ thread.stoppingProcesses.contains($0.id) }) {
                ProgressView().controlSize(.small)
            } else {
                Button("Stop") {
                    for process in processes { thread.stopProcess(process.id) }
                }
                .buttonStyle(.clickable(.borderless))
                .scaledFont(size: 12, weight: .semibold)
                .fixedSize()
                .disabled(!thread.isAttached)
                .help(Text("Stops what's running in the background. The Bot is told it was stopped."))
                .accessibilityLabel(Text("Stop what's running in the background"))
            }
        }
        .zoomedFrame(minHeight: 34)
        .padding(.leading, 14)
        .padding(.trailing, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 17, style: .continuous))
        .accessibilityElement(children: .contain)
    }

    private var detailed: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: toggle) { line }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, toggle)
                .accessibilityLabel(Text(BackgroundProcess.summary(processes) ?? ""))
                .accessibilityValue(Text(isOpen ? "Details shown" : "Details hidden"))
                .accessibilityHint(Text("Shows or hides each command and what it printed last"))
                .zoomedFrame(minHeight: 34)
            if isOpen {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(processes) { process in
                        Divider().padding(.trailing, 6)
                        ProcessRow(
                            thread: thread, process: process,
                            namesCommand: processes.count > 1 || process.command != process.title)
                    }
                }
                .padding(.bottom, 8)
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 17, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Background commands"))
        // The last one ending closes it, so the next one starts closed.
        .onChange(of: processes.isEmpty) { _, empty in if empty { isOpen = false } }
    }

    private func toggle() {
        withAnimation(.smooth(duration: 0.2)) { isOpen.toggle() }
    }

    private var line: some View {
        HStack(spacing: 8) {
            PulsingDot().zoomedFrame(width: 16)
            if let process = processes.first, processes.count == 1 {
                Text(process.title)
                    .scaledFont(size: 12.5, design: .monospaced)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .layoutPriority(-1)
                RunTime(since: process.startedAt)
            } else {
                Text(BackgroundProcess.summary(processes) ?? "")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if !thread.isAttached {
                Text("Offline").scaledFont(size: 12).foregroundStyle(Theme.secondaryInk).fixedSize()
            }
            Image(systemName: "chevron.up")
                .zoomedFont(size: 9, weight: .bold)
                .foregroundStyle(.tertiary)
                .rotationEffect(.degrees(isOpen ? 180 : 0))
        }
        .contentShape(Rectangle())
    }
}

/// One command: what it is, how long it's run, Stop, and the last lines it printed.
private struct ProcessRow: View {
    let thread: ChatThread
    let process: BackgroundProcess
    /// The line above already names a lone one-line command and its time.
    let namesCommand: Bool

    /// The tail Hermes keeps can be pages of a watcher's polling; the last few lines say how it's going.
    static let shownLines = 6

    private var isStopping: Bool { thread.stoppingProcesses.contains(process.id) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                if namesCommand {
                    Text(process.command)
                        .scaledFont(size: 12.5, design: .monospaced)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(2)
                        .truncationMode(.middle)
                        .textSelection(.enabled)
                        .layoutPriority(-1)
                    RunTime(since: process.startedAt)
                } else {
                    Text("Latest output")
                        .scaledFont(size: 12, weight: .medium)
                        .foregroundStyle(Theme.secondaryInk)
                }
                Spacer(minLength: 0)
                if isStopping {
                    ProgressView().controlSize(.small)
                } else {
                    Button("Stop") { thread.stopProcess(process.id) }
                        .buttonStyle(.clickable(.borderless))
                        .scaledFont(size: 12, weight: .semibold)
                        .fixedSize()
                        .disabled(!thread.isAttached)
                        .help(
                            Text(
                                thread.isAttached
                                    ? String(localized: "Stops this command. The Bot is told it was stopped.")
                                    : String(localized: "Reconnect to your gateway to stop it"))
                        )
                        .accessibilityLabel(Text("Stop \(process.title)"))
                }
            }
            if let tail = Self.tail(process.output) {
                Text(tail)
                    .scaledFont(size: 11.5, design: .monospaced)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(Self.shownLines)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityLabel(Text("Last output: \(tail)"))
            } else {
                Text("Nothing printed yet")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .padding(.top, 8)
        .padding(.trailing, 6)
    }

    /// The output's last non-empty lines, or `nil` when it hasn't printed anything.
    nonisolated static func tail(_ output: String) -> String? {
        let lines = output.split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
        let kept = lines.reversed().drop(while: \.isEmpty).prefix(shownLines).reversed().drop(while: \.isEmpty)
        return kept.isEmpty ? nil : kept.joined(separator: "\n")
    }
}

/// How long a command has run, kept current between the gateway's reads.
private struct RunTime: View {
    let since: Date

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            Text(verbatim: "· " + Self.text(context.date.timeIntervalSince(since)))
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .monospacedDigit()
                .lineLimit(1)
                .fixedSize()
        }
    }

    nonisolated static func text(_ seconds: TimeInterval) -> String {
        guard seconds >= 60 else { return String(localized: "just started") }
        return Duration.seconds(seconds).formatted(.units(allowed: [.hours, .minutes], width: .abbreviated))
    }
}

/// The sidebar's working dot and its ring, so the bar reads as the same thing still going on.
private struct PulsingDot: View {
    var body: some View {
        Circle()
            .fill(Theme.online)
            .frame(width: 8, height: 8)
            .background(WorkingPulse(color: Theme.online))
            .accessibilityHidden(true)
    }
}
