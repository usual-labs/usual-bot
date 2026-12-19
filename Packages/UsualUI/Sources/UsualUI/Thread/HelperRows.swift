import Foundation
import HermesKit
import SwiftUI

/// One helper under the helpers line. A running one says what it was asked, how long it has run
/// and on what model, and opens onto its latest step, what it wrote lately, a message to it and
/// Stop. A finished one says how it ended and how long it took.
struct HelperRow: View {
    let helper: LiveActivity.Helper
    let thread: ChatThread?

    var body: some View {
        if helper.isRunning, let thread, thread.controlsHelpers, helper.subagentID != nil {
            FoldedRow(symbol: "circle.dotted", tint: Theme.ink) {
                RunningHelperLabel(helper: helper)
            } rows: {
                HelperDetails(helper: helper, thread: thread)
            }
        } else if helper.isRunning {
            // A gateway that can't stop or show a helper: what it's doing, and nothing to open.
            FoldedRow(symbol: "circle.dotted", tint: Theme.ink, opens: false) {
                RunningHelperLabel(helper: helper)
            } rows: {
                EmptyView()
            }
        } else {
            LiveRow(
                symbol: symbol, tint: helper.status == .failed ? Theme.danger : Theme.ink, text: helper.goal,
                detail: detail
            )
            .accessibilityLabel(Text([helper.goal, detail].compactMap(\.self).joined(separator: ", ")))
        }
    }

    /// How a finished one ended and how long it took.
    private var detail: String? {
        [state, helper.seconds.flatMap { $0 >= 1 ? ActivitySummary.duration($0) : nil }]
            .compactMap(\.self).joined(separator: " · ")
    }

    private var symbol: String {
        switch helper.status {
        case .running: "circle.dotted"
        case .done: "checkmark.circle.fill"
        case .failed: "xmark.circle.fill"
        case .stopped: "stop.circle"
        }
    }

    private var state: String {
        switch helper.status {
        case .running: String(localized: "Working")
        case .done: String(localized: "Finished")
        case .failed: String(localized: "Failed")
        case .stopped: String(localized: "Stopped")
        }
    }

    /// What it's doing now, from the tool it used last.
    static func step(_ helper: LiveActivity.Helper) -> String? {
        guard let tool = helper.tool else { return nil }
        return [ActivitySummary.doing(tool), helper.detail].compactMap(\.self).joined(separator: " · ")
    }
}

/// A running helper's line: what it was asked, how long it has run and on what model, and under
/// it its latest step.
private struct RunningHelperLabel: View {
    let helper: LiveActivity.Helper

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) { firstLine }
            Text(HelperRow.step(helper) ?? String(localized: "Getting started"))
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
        }
        .scaledFont(size: 12.5)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Helper working: \(helper.goal)"))
        .accessibilityValue(
            Text(verbatim: [helper.model, HelperRow.step(helper)].compactMap(\.self).joined(separator: ", ")))
    }

    @ViewBuilder private var firstLine: some View {
        Text(helper.goal)
            .foregroundStyle(Theme.ink)
            .lineLimit(1)
            .layoutPriority(-1)
        if let startedAt = helper.startedAt { HelperClock(startedAt: startedAt) }
        if let model = helper.model {
            // Whole or not at all: on an iPhone a long goal left it a letter or two. VoiceOver
            // reads it either way.
            ViewThatFits(in: .horizontal) {
                Text(verbatim: model).lineLimit(1).fixedSize()
                Color.clear.frame(width: 0, height: 0)
            }
            .layoutPriority(-2)
        }
    }
}

/// How long a running helper has run. It moves each second, as the clock it is, and stands still
/// where nobody can see it, as the reply's own does (`ReplyElapsed`): in a chat kept out of sight
/// it ticked on, each tick an update for nothing on screen (read from the code, not measured).
private struct HelperClock: View {
    let startedAt: Date
    @Environment(\.motionPaused) private var motionPaused
    @Environment(\.conversationSight) private var sight

    var body: some View {
        if motionPaused || !sight.isShown {
            label(at: .now)
        } else {
            TimelineView(.periodic(from: .now, by: 1)) { context in label(at: context.date) }
        }
    }

    private func label(at date: Date) -> some View {
        Text(verbatim: ActivitySummary.duration(max(0, date.timeIntervalSince(startedAt))))
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize()
    }
}

/// What opens under a running helper.
private struct HelperDetails: View {
    let helper: LiveActivity.Helper
    let thread: ChatThread
    @State private var output: HelperOutput?
    @State private var hasRead = false
    @State private var message = ""

    /// How often what it wrote is read again while it's open.
    private static let rereadEvery: Duration = .seconds(4)

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let steer = helper.steer {
                Text("You told it: \(steer)")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(3)
            }
            written
            controls
        }
        .task(id: helper.id) {
            // Only while it's open: closing it, or the helper ending, ends this.
            while !Task.isCancelled {
                let latest = await thread.helperOutput(helper.id)
                if latest != nil || !hasRead { output = latest }
                hasRead = true
                try? await Task.sleep(for: Self.rereadEvery)
            }
        }
    }

    @ViewBuilder private var written: some View {
        if let output {
            if output.isCut {
                Text("Earlier output isn't shown.")
                    .scaledFont(size: 11.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
            ReportPeek(text: output.text, style: .code, inset: 0)
        } else if hasRead {
            Text("Nothing written yet")
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
        } else {
            ProgressView().controlSize(.small)
        }
    }

    @ViewBuilder private var controls: some View {
        if !thread.canControl(helper) {
            Text("Reconnect to your gateway to stop or steer it.")
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
        } else {
            HStack(spacing: 8) {
                TextField(
                    helper.acceptsSteer == false
                        ? LocalizedStringKey("It can't take a message right now") : "Tell this helper something",
                    text: $message
                )
                .textFieldStyle(.roundedBorder)
                .textInputTint()
                .scaledFont(size: 13)
                .disabled(helper.acceptsSteer == false || isBusy)
                .onSubmit(send)
                .accessibilityHint(Text("It reads this once its current step is done."))
                if isBusy {
                    ProgressView().controlSize(.small)
                } else {
                    Button("Send", action: send)
                        .buttonStyle(.clickable(.borderless))
                        .scaledFont(size: 12, weight: .semibold)
                        .fixedSize()
                        .disabled(message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .accessibilityLabel(Text("Send to \(helper.goal)"))
                    Button("Stop") { thread.stopHelper(helper.id) }
                        .buttonStyle(.clickable(.borderless))
                        .scaledFont(size: 12, weight: .semibold)
                        .foregroundStyle(Theme.danger)
                        .fixedSize()
                        .accessibilityHint(Text("Stops this helper. The others and the reply go on."))
                        .accessibilityLabel(Text("Stop \(helper.goal)"))
                }
            }
        }
    }

    private var isBusy: Bool { thread.busyHelpers.contains(helper.id) }

    private func send() {
        guard !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        thread.steerHelper(helper.id, with: message)
        message = ""
    }
}
