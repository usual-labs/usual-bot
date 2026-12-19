import HermesKit
import SwiftUI

/// How full the chat's context is, always in view in the agent's profile: a bar, the numbers, and
/// Compress, which turns prominent once the context is filling up. The Simple view calls it the
/// chat's memory, says how full it is without tokens, and offers Make Room only once it's filling.
struct ContextGauge: View {
    let thread: ChatThread
    let usage: ChatUsage
    let context: ChatUsage.Context
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    /// From here the bar turns amber and Compress is the prominent button. Hermes's own automatic
    /// threshold isn't reported, so the app doesn't name one.
    nonisolated static let fillingPercent = 70

    nonisolated static func isFilling(_ context: ChatUsage.Context) -> Bool { context.percent >= fillingPercent }

    var body: some View {
        if advanced { detailed } else { plain }
    }

    /// The gauge's name in each view.
    nonisolated static func title(advanced: Bool) -> LocalizedStringKey {
        advanced ? "Context" : "Chat memory"
    }

    private var plain: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(Self.title(advanced: false))
                Spacer(minLength: 8)
                Text("\(approx)\(context.percent)% full")
                    .zoomedFont(.subheadline)
                    .monospacedDigit()
                    .foregroundStyle(filling ? Theme.needsYouInk : Theme.secondaryInk)
            }
            bar
            if thread.isCompressing {
                HStack(spacing: 6) {
                    ProgressView().controlSize(.mini)
                    Text("Making room…")
                }
                .zoomedFont(.caption)
                .foregroundStyle(Theme.secondaryInk)
            } else if filling {
                HStack(alignment: .center, spacing: 8) {
                    Text("Nearly full. Making room sums up older messages.")
                        .zoomedFont(.caption)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    compressButton
                }
            }
        }
        .accessibilityElement(children: .contain)
    }

    private var detailed: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(Self.title(advanced: true))
                Spacer(minLength: 8)
                Text(
                    "\(approx)\(ChatThread.tokens(context.used)) of \(ChatThread.tokens(context.max)) · \(approx)\(context.percent)%"
                )
                .zoomedFont(.subheadline)
                .monospacedDigit()
                .foregroundStyle(filling ? Theme.needsYouInk : Theme.secondaryInk)
            }
            bar
            HStack(alignment: .center, spacing: 8) {
                Group {
                    if thread.isCompressing {
                        HStack(spacing: 6) {
                            ProgressView().controlSize(.mini)
                            Text("Summarising older messages…")
                        }
                    } else {
                        details
                    }
                }
                .zoomedFont(.caption)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 4)
                if !thread.isCompressing { compressButton }
            }
            if let cache = thread.promptCache { PromptCacheLine(cache: cache) }
        }
        .accessibilityElement(children: .contain)
    }

    private var filling: Bool { Self.isFilling(context) }

    /// Plain shapes rather than `ProgressView`, whose bar takes no colour on the Mac.
    private var bar: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Theme.ink.opacity(0.1))
                Capsule()
                    .fill(filling ? Theme.needsYouInk : Theme.ink.opacity(0.7))
                    .frame(width: proxy.size.width * min(max(CGFloat(context.percent) / 100, 0), 1))
                    .opacity(thread.isCompressing ? 0.5 : 1)
            }
        }
        .frame(height: 6)
        .animation(.easeOut(duration: 0.3), value: context.percent)
        .accessibilityElement()
        .accessibilityLabel(Text(Self.title(advanced: advanced)))
        .accessibilityValue(Text("\(context.percent) percent full"))
    }

    /// The chat's totals, and how often it was compressed. `Text` with a key, so the counts inflect.
    private var details: Text {
        let totals = Text(
            "\(ChatThread.tokens(usage.input)) in, \(ChatThread.tokens(usage.output)) out, ^[\(usage.calls) call](inflect: true)"
        )
        guard usage.compressions > 0 else { return totals }
        return Text("\(totals) · summarised ^[\(usage.compressions) time](inflect: true)")
    }

    @ViewBuilder private var compressButton: some View {
        let button = Button(advanced ? LocalizedStringKey("Compress") : "Make Room") {
            Task { await thread.compress() }
        }
        .controlSize(.small)
        .disabled(!thread.canCompress)
        .accessibilityHint(Text("Summarises older messages so the Bot has room again"))
        if filling {
            button.buttonStyle(.clickable(.glassProminent)).tint(Theme.needsYouInk)
        } else {
            button.buttonStyle(.clickable(.glass))
        }
    }

    /// Hermes's own count rather than the provider's.
    private var approx: String { context.estimated ? "~" : "" }
}

/// How hard the Bot thinks in this chat, as a stepped slider over the levels the model takes, with
/// the level's name beside it and Make Default once it's set. Nothing set reads Default, with the
/// knob faded at Medium (or the level the model takes instead) until you move it: the provider's
/// own default isn't reported.
struct ThinkingControl: View {
    let thread: ChatThread
    let model: ChatModel
    let agentName: String

    /// Where the knob is while it's dragged: the level changes once, when you let go, not at every
    /// step it passes.
    @State private var draft: Double?
    @State private var isDragging = false

    private var levels: [ReasoningLevel] { thread.reasoningLevels(for: model) }
    /// A saved level the model doesn't take reads as the one Hermes sends instead.
    private var shown: ReasoningLevel? { thread.shownReasoning(model) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text("Thinking")
                Spacer(minLength: 8)
                Text(ModelControls.levelName(shown))
                    .foregroundStyle(shown == nil ? Theme.secondaryInk : Theme.ink)
                if shown != nil {
                    Button {
                        Task { await thread.makeReasoningDefault() }
                    } label: {
                        Image(systemName: "pin")
                    }
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(Theme.secondaryInk)
                    .tip("Make Default", hint: false)
                    .accessibilityHint(Text("Make this \(agentName)'s default thinking"))
                    .accessibilityLabel(Text("Make Default for \(agentName)"))
                }
            }
            // A model that takes one level has nothing to slide between.
            if let lowest = levels.first, let highest = levels.last, levels.count > 1 {
                // The ends beside the slider rather than as its value labels, which the Mac draws at
                // their own size whatever the zoom.
                HStack(spacing: 6) {
                    Text(ModelControls.name(of: lowest)).zoomedFont(.caption).foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                    Slider(value: index, in: 0...Double(levels.count - 1), step: 1) {
                        Text("Thinking")
                    } onEditingChanged: { editing in
                        isDragging = editing
                        if !editing { commit() }
                    }
                    .opacity(shown == nil && draft == nil ? 0.6 : 1)
                    .labelsHidden()
                    .controlSize(.small)
                    .accessibilityHint(Text("How hard the Bot thinks in this chat"))
                    .accessibilityValue(Text(ModelControls.levelName(shown)))
                    Text(ModelControls.name(of: highest)).zoomedFont(.caption).foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                }
            }
        }
    }

    private var index: Binding<Double> {
        Binding(
            get: {
                draft ?? Double(levels.firstIndex(of: shown ?? ReasoningLevel.medium.nearest(in: levels)) ?? 0)
            },
            set: { value in
                draft = value
                // The keyboard and VoiceOver step without a drag.
                if !isDragging { commit() }
            })
    }

    private func commit() {
        defer { draft = nil }
        guard let draft, !levels.isEmpty else { return }
        let level = levels[min(max(Int(draft.rounded()), 0), levels.count - 1)]
        if level != shown { thread.setReasoning(level) }
    }
}

/// Whether the provider still has the chat cached, so the next message reads it cheaply, counting
/// down to when it goes cold.
struct PromptCacheLine: View {
    let cache: PromptCache

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { timeline in
            Label {
                Text(Self.words(cache, at: timeline.date))
            } icon: {
                Image(systemName: cache.isWarm(at: timeline.date) ? "bolt.fill" : "snowflake")
            }
            .zoomedFont(.caption)
            .foregroundStyle(Theme.secondaryInk)
            .accessibilityHint(Text("While the prompt is cached, the next message costs less and starts sooner"))
        }
    }

    nonisolated static func words(_ cache: PromptCache, at now: Date) -> String {
        guard cache.isWarm(at: now) else {
            return String(localized: "Prompt cache cold: the next message costs full price")
        }
        let minutes = Int(cache.warmUntil.timeIntervalSince(now) / 60)
        if minutes < 1 { return String(localized: "Prompt cached for under a minute more") }
        return String(localized: "Prompt cached for \(minutes) more min")
    }
}
