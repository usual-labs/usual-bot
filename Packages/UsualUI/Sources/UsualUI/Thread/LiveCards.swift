import HermesKit
import SwiftUI

/// One quiet line that opens onto its rows: an icon, what happened and a chevron. Tool activity,
/// to-do lists, helpers and Hermes's own results all fold this way, so they look and open alike.
/// The rows hang off a thin rail under the icon rather than sitting in a card of their own, so
/// they read as belonging to their line.
struct FoldedRow<Label: View, Rows: View>: View {
    /// Before the label; `nil` when the label brings its own, as the working avatar does.
    var symbol: String? = nil
    var tint: Color = Theme.secondaryInk
    /// `false` for a line with nothing behind it: no chevron, and it doesn't open.
    var opens = true
    /// Open until you fold it, as a run of steps is while it runs. Its line folds once this turns
    /// `false`, unless you opened it yourself.
    var openByDefault = false
    /// `false` when what opens is a message of its own, as a routine's output is: it keeps a
    /// reply's edge and width, not the rail other folded rows hang from.
    var railsRows = true
    @ViewBuilder let label: Label
    @ViewBuilder let rows: Rows
    @State private var chosen: Bool?
    /// A routine's output stays in the tree through its close, then leaves. Closed, it costs nothing.
    @State private var mounted = false
    /// Height the routine's output is showing, 0 closed and 1 open. The close animation ends at 0.
    @State private var shown: CGFloat = 0
    /// Bumped on every open and close, so a close that finishes after a reopen leaves the output up.
    @State private var mountEpoch = 0
    /// Opened by you: shown once laid out, if it opened under the message box (`FoldReveal`).
    @State private var revealing = false
    @Environment(\.foldReveal) private var foldReveal
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var expanded: Bool { chosen ?? openByDefault }
    @ScaledSize(relativeTo: .footnote) private var iconWidth: CGFloat = 16

    private static var iconInset: CGFloat { 8 }

    var body: some View {
        // Rail folds keep their gap only while open. A routine's output keeps the gap
        // inside its own height, and is in the tree only while open or still closing.
        VStack(alignment: .leading, spacing: railsRows ? 4 : 0) {
            if opens {
                Button {
                    chosen = !expanded
                    revealing = expanded && foldReveal != nil
                } label: {
                    line
                }
                .buttonStyle(.clickable)
                .accessibilityValue(expanded ? Text("Expanded") : Text("Collapsed"))
            } else {
                line
            }
            if railsRows {
                if expanded {
                    openedRows.transition(.opacity)
                }
            } else if expanded || mounted {
                // The output's top stays under the line. The clip follows the height down,
                // and the rows below rise with it.
                openedRows
                    .padding(.top, 4)
                    .modifier(FoldedHeight(progress: reduceMotion ? (expanded ? 1 : 0) : shown))
                    .allowsHitTesting(expanded)
                    .accessibilityHidden(!expanded)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // Only this row: an animation started here used to redraw every message's wrap with it.
        .animation(reduceMotion ? nil : .smooth(duration: 0.2), value: expanded)
        .onAppear {
            if expanded {
                mounted = true
                shown = 1
            }
        }
        .onChange(of: expanded) { _, open in noteMount(open) }
        .revealsInConversation($revealing)
    }

    /// Holds a routine's output through the close animation, then lets it go. Reduce Motion
    /// drops it at once. A reopen bumps `mountEpoch`, so the close that was running cannot
    /// take the output away under the new open.
    private func noteMount(_ open: Bool) {
        guard !railsRows else { return }
        mountEpoch += 1
        if open {
            mounted = true
            if reduceMotion {
                shown = 1
            } else {
                withAnimation(.smooth(duration: 0.2)) { shown = 1 }
            }
            return
        }
        if reduceMotion {
            shown = 0
            mounted = false
            return
        }
        let epoch = mountEpoch
        withAnimation(.smooth(duration: 0.2), completionCriteria: .logicallyComplete) {
            shown = 0
        } completion: {
            if mountEpoch == epoch, !expanded {
                mounted = false
                shown = 0
            }
        }
    }

    private var line: some View {
        HStack(spacing: 6) {
            if let symbol {
                Image(systemName: symbol)
                    .scaledFont(size: 12)
                    .foregroundStyle(tint)
                    .frame(width: iconWidth)
                    .accessibilityHidden(true)
            }
            label
            if opens {
                Image(systemName: "chevron.right")
                    .scaledFont(size: 10, weight: .semibold)
                    .rotationEffect(.degrees(expanded ? 90 : 0))
                    .accessibilityHidden(true)
            }
        }
        .padding(.leading, symbol == nil ? 0 : Self.iconInset)
        .scaledFont(size: 13)
        .foregroundStyle(Theme.secondaryInk)
        .zoomedFrame(minHeight: 28)
        .contentShape(Rectangle())
    }

    @ViewBuilder private var openedRows: some View {
        if railsRows {
            VStack(alignment: .leading, spacing: 6) { rows }
                .padding(.leading, 12)
                .padding(.vertical, 4)
                .overlay(alignment: .leading) {
                    Capsule().fill(Theme.secondaryInk.opacity(0.35)).frame(width: 1.5)
                }
                .padding(.leading, Self.iconInset + iconWidth / 2)
                .zoomedFrame(maxWidth: Theme.bubbleWidth, alignment: .leading)
        } else {
            // The width a reply is offered, so a list or a long line wraps where a reply wraps.
            VStack(alignment: .leading, spacing: 6) { rows }
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Shows `progress` of its child's height from the top. Laid out again on each frame of the
/// fold's animation, so the rows below follow the close instead of jumping when the child goes.
private struct FoldedHeight: ViewModifier {
    var progress: CGFloat

    func body(content: Content) -> some View {
        FoldedHeightLayout(progress: progress) { content }
            .clipped()
    }
}

private struct FoldedHeightLayout: Layout {
    var progress: CGFloat

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width
        let size = subviews.first?.sizeThatFits(ProposedViewSize(width: width, height: nil)) ?? .zero
        return CGSize(width: width ?? size.width, height: size.height * progress)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let subview = subviews.first else { return }
        let height = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
        subview.place(
            at: CGPoint(x: bounds.minX, y: bounds.minY), anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: height))
    }
}

/// The turn's to-do list and helpers, while it runs.
struct LiveCards: View {
    let live: LiveActivity
    let thread: ChatThread

    var body: some View {
        ProgressLines(todos: live.countedTodos, helpers: live.helpers, thread: thread)
    }
}

/// A to-do list and helpers: the running turn's, or those a finished turn kept in its place.
struct ProgressLines: View {
    let todos: [LiveActivity.Todo]
    let helpers: [LiveActivity.Helper]
    /// The chat, for helpers still running: Stop, Steer and what they wrote.
    var thread: ChatThread? = nil

    var body: some View {
        // When the turn ends the same lines become a transcript item, so they leave without a fade.
        if !todos.isEmpty {
            TodoLine(todos: todos).transition(.asymmetric(insertion: .settle, removal: .identity))
        }
        if !helpers.isEmpty {
            HelperLine(helpers: helpers, thread: thread)
                .transition(.asymmetric(insertion: .settle, removal: .identity))
        }
    }
}

/// The agent's to-do list while the turn runs.
private struct TodoLine: View {
    let todos: [LiveActivity.Todo]

    var body: some View {
        FoldedRow(symbol: "checklist") {
            Text(summary).lineLimit(1)
        } rows: {
            ForEach(todos) { todo in
                LiveRow(symbol: symbol(todo), tint: tint(todo), text: todo.text)
                    .accessibilityLabel(Text("\(state(todo)): \(todo.text)"))
            }
        }
    }

    private var summary: String {
        let done = todos.filter { $0.status == .done }.count
        let progress = String(localized: "\(done) of \(todos.count) done")
        guard let active = todos.first(where: { $0.status == .active }) else { return progress }
        return "\(progress) · \(active.text)"
    }

    private func symbol(_ todo: LiveActivity.Todo) -> String {
        switch todo.status {
        case .done: "checkmark.circle.fill"
        case .active: "circle.dotted"
        case .pending, .cancelled: "circle"
        }
    }

    private func tint(_ todo: LiveActivity.Todo) -> Color {
        todo.status == .done ? Theme.secondaryInk : Theme.ink
    }

    private func state(_ todo: LiveActivity.Todo) -> String {
        switch todo.status {
        case .done: String(localized: "Done")
        case .active: String(localized: "In progress")
        case .pending, .cancelled: String(localized: "To do")
        }
    }
}

/// The helpers this turn handed work to: while it runs, and what a finished turn kept.
private struct HelperLine: View {
    let helpers: [LiveActivity.Helper]
    let thread: ChatThread?

    var body: some View {
        FoldedRow(
            symbol: failed ? "xmark.circle" : "arrow.triangle.branch",
            tint: failed ? Theme.danger : Theme.secondaryInk
        ) {
            Text(summary).lineLimit(1)
        } rows: {
            ForEach(helpers) { helper in
                HelperRow(helper: helper, thread: thread)
            }
        }
    }

    private var failed: Bool { helpers.contains { $0.status == .failed } }

    private var summary: String {
        let running = helpers.filter { $0.status == .running }
        let failed = helpers.filter { $0.status == .failed }.count
        var line: String
        let ended = helpers.count - running.count - failed
        switch (running.count, helpers.count) {
        case (0, 1): line = String(localized: "1 helper finished")
        case (0, let all): line = String(localized: "\(all) helpers finished")
        case (1, _): line = String(localized: "1 helper working")
        case (let count, _): line = String(localized: "\(count) helpers working")
        }
        if !running.isEmpty, ended > 0 { line += " · " + String(localized: "\(ended) finished") }
        if failed > 0 { line += " · " + String(localized: "\(failed) failed") }
        if let tool = running.last?.tool { line += " · " + ActivitySummary.doing(tool) }
        return line
    }
}

/// A line under a folded line: an icon, its text and what's under it.
struct LiveRow: View {
    let symbol: String
    let tint: Color
    let text: String
    var detail: String?

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: symbol)
                .scaledFont(size: 11)
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(text).foregroundStyle(tint).lineLimit(2)
                if let detail {
                    Text(detail).foregroundStyle(Theme.secondaryInk).lineLimit(1)
                }
            }
        }
        .scaledFont(size: 12.5)
        .accessibilityElement(children: .ignore)
    }
}
