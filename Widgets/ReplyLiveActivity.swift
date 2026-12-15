#if os(iOS)
    import ActivityKit
    import SwiftUI
    import WidgetKit

    /// A reply you sent, on the Lock Screen and in the Dynamic Island (`ReplyActivities` in the
    /// app): the Bot, how its reply is going and for how long, Open, and Stop while it runs. No
    /// message text.
    struct ReplyLiveActivity: Widget {
        var body: some WidgetConfiguration {
            ActivityConfiguration(for: ReplyActivityAttributes.self) { context in
                ReplyLockScreen(context: context)
                    .widgetURL(context.attributes.link)
            } dynamicIsland: { context in
                let reply = ReplyStatus(context: context)
                return DynamicIsland {
                    DynamicIslandExpandedRegion(.leading) {
                        ChatDot(
                            id: context.attributes.contactID, name: context.attributes.name,
                            tint: context.attributes.tint, size: 36)
                    }
                    DynamicIslandExpandedRegion(.center) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(context.attributes.name).font(.headline).lineLimit(1)
                            reply.line.font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    DynamicIslandExpandedRegion(.trailing) {
                        if reply.isRunning {
                            Text(context.attributes.started, style: .timer)
                                .font(.subheadline.monospacedDigit())
                                .multilineTextAlignment(.trailing)
                                .frame(width: 56)
                        }
                    }
                    DynamicIslandExpandedRegion(.bottom) {
                        ReplyButtons(context: context)
                    }
                } compactLeading: {
                    ChatDot(
                        id: context.attributes.contactID, name: context.attributes.name, tint: context.attributes.tint,
                        size: 22)
                } compactTrailing: {
                    reply.symbol
                } minimal: {
                    ChatDot(
                        id: context.attributes.contactID, name: context.attributes.name, tint: context.attributes.tint,
                        size: 22)
                }
                .widgetURL(context.attributes.link)
                .keylineTint(Color(hex: context.attributes.tint))
            }
        }
    }

    /// What the reply is doing, in words and as a symbol.
    struct ReplyStatus {
        let context: ActivityViewContext<ReplyActivityAttributes>

        /// Still running and still followed by the app.
        var isRunning: Bool {
            !context.isStale && (context.state.phase == .working || context.state.phase == .needsYou)
        }

        var line: Text {
            // Not updated for a while: the app stopped following without saying so.
            if context.isStale, isLive { return Text("Open Usual Bot to see how it's going") }
            switch context.state.phase {
            case .working: return Text("Replying")
            case .needsYou: return Text("Waiting on you")
            case .replied: return Text("Replied")
            case .stopped: return Text("You stopped the reply")
            case .unfollowed: return Text("Open Usual Bot to see the reply")
            }
        }

        @ViewBuilder var symbol: some View {
            switch context.state.phase {
            case .working where !context.isStale:
                Image(systemName: "ellipsis").symbolEffect(.variableColor.iterative)
                    .accessibilityLabel(Text("Replying"))
            case .needsYou:
                Image(systemName: "hand.raised.fill").foregroundStyle(.orange)
                    .accessibilityLabel(Text("Waiting on you"))
            case .replied:
                Image(systemName: "checkmark").foregroundStyle(.green)
                    .accessibilityLabel(Text("Replied"))
            default:
                Image(systemName: "arrow.up.forward.app")
                    .accessibilityLabel(Text("Open Usual Bot"))
            }
        }

        private var isLive: Bool { context.state.phase == .working || context.state.phase == .needsYou }
    }

    struct ReplyLockScreen: View {
        let context: ActivityViewContext<ReplyActivityAttributes>

        var body: some View {
            let reply = ReplyStatus(context: context)
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    ChatDot(
                        id: context.attributes.contactID, name: context.attributes.name, tint: context.attributes.tint,
                        size: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.attributes.name).font(.headline).lineLimit(1)
                        reply.line.font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                    }
                    Spacer(minLength: 8)
                    if reply.isRunning {
                        Text(context.attributes.started, style: .timer)
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 60)
                    } else {
                        reply.symbol.font(.title3)
                    }
                }
                ReplyButtons(context: context)
            }
            .padding(16)
        }
    }

    /// Open always; Stop while the reply runs and the app still follows it.
    struct ReplyButtons: View {
        let context: ActivityViewContext<ReplyActivityAttributes>

        var body: some View {
            HStack(spacing: 10) {
                if ReplyStatus(context: context).isRunning {
                    Button(intent: StopReplyIntent(chat: context.attributes.contactID)) {
                        Label("Stop", systemImage: "stop.fill").frame(maxWidth: .infinity)
                    }
                    .tint(.red)
                }
                if let link = context.attributes.link {
                    Link(destination: link) {
                        Label("Open", systemImage: "arrow.up.forward.app")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .background(.fill.tertiary, in: Capsule())
                    }
                }
            }
            .font(.subheadline.weight(.semibold))
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
        }
    }
#endif
