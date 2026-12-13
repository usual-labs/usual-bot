#if DEBUG
    import Foundation

    /// How long the demo's replies took, as if this device had watched them run: history has no
    /// times, so a demo chat built from it would show none.
    enum DemoReplyTimes {
        /// Times the newest replies that came after tool calls, newest first, one total each: a
        /// moment's thinking first, then the calls sharing the rest, longer ones later.
        static func add(_ totals: [TimeInterval], to state: inout ThreadState) {
            var calls: [ToolStep] = []
            var replies: [(id: Int, calls: [ToolStep])] = []
            for item in state.items {
                switch item.content {
                case .user, .botMessage: calls = []
                case .activity(let steps): calls += steps
                case .assistant:
                    if !calls.isEmpty { replies.append((item.id, calls)) }
                    calls = []
                default: break
                }
            }
            for (reply, total) in zip(replies.reversed(), totals) {
                let thinking = (total * 0.2).rounded()
                let weights = reply.calls.indices.map { Double($0 + 1) }
                let share = (total - thinking - 2) / weights.reduce(0, +)
                var steps = [ReplyTime.Step(id: "thinking-0", kind: .thinking, seconds: thinking)]
                for (call, weight) in zip(reply.calls, weights) {
                    steps.append(
                        ReplyTime.Step(
                            id: call.id, kind: .tool(name: call.name, context: call.context),
                            seconds: (share * weight * 10).rounded() / 10, failed: call.state == .failed))
                }
                state.setReplyTime(ReplyTime(steps: steps, seconds: total), for: reply.id)
            }
        }
    }
#endif
