#if DEBUG
    import Foundation

    extension ChatThread {
        /// For `USUALBOT_REPLY_BENCH`: sends `prompt` and plays a reply as a busy gateway sends one,
        /// a thinking line, two tool calls, then about 2,000 characters of Markdown a few words at a
        /// time, every 40 ms. Returns when the turn is done.
        public func playBenchTurn(_ prompt: String) async {
            state.sendLocally(prompt)
            func event(_ type: String, _ payload: JSONValue) {
                apply(GatewayEvent(type: type, sessionID: "bench", seq: nil, payload: payload))
            }
            func pause(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }
            event("thinking.delta", ["text": "(◔_◔) mulling..."])
            await pause(0.6)
            for (index, name) in ["read_file", "terminal"].enumerated() {
                let id = "bench-\(index)"
                event("tool.start", ["tool_id": .string(id), "name": .string(name), "context": "notes.md"])
                await pause(0.5)
                event("tool.complete", ["tool_id": .string(id), "duration_s": 0.5])
            }
            await pause(0.3)
            var words = Self.benchReply.split(separator: " ", omittingEmptySubsequences: false)[...]
            while !words.isEmpty {
                let chunk = words.prefix(3)
                words = words.dropFirst(3)
                event("message.delta", ["text": .string(chunk.joined(separator: " ") + (words.isEmpty ? "" : " "))])
                await pause(0.04)
            }
            event("message.complete", [:])
        }

        private static let benchReply = """
            Here's where the migration stands, and what I'd do next.

            ## What changed

            The `orders` table now has the `fulfilled_at` column, filled for every row since March. \
            I backfilled it in batches of 5,000 so the database never held a lock for long, and the \
            slowest batch took 1.8 seconds.

            - **Reads:** the dashboard query uses the new index and dropped from 420 ms to 35 ms.
            - **Writes:** inserts are about 3% slower, which is the price of the index.
            - **Storage:** the index adds 210 MB, well inside what the plan allows.

            ```sql
            CREATE INDEX CONCURRENTLY orders_fulfilled_at_idx
                ON orders (fulfilled_at)
                WHERE fulfilled_at IS NOT NULL;
            ```

            ## What's left

            1. Switch the nightly report to the new column. It still reads the old status field, \
            which works but misses orders refunded after fulfilment.
            2. Drop the old trigger once the report has run on the new column for a week.
            3. Tell support that "fulfilled" now means shipped, not paid; their saved searches use it.

            | Step | Owner | When |
            | --- | --- | --- |
            | Nightly report | me | today |
            | Drop the trigger | me | next Thursday |
            | Note to support | you | this week |

            Nothing here needs a deploy outside working hours. If you'd rather keep the trigger as \
            a safety net for longer, say so and I'll leave it in place and check its cost each Monday. \
            I'll open the pull request for the report as soon as the tests pass, and link it here.
            """
    }
#endif
