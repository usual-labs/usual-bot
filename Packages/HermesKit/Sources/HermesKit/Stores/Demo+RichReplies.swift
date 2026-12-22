#if DEBUG
    import Foundation

    /// Atlas's replies that show what a reply can hold beyond words: a diagram, maths, JSON to open
    /// as a tree, and links with previews.
    enum DemoRichReplies {
        /// Atlas's comparison turn searches twice; these are its calls' IDs (`Demo.atlasChat`).
        static let pricingSearch = "demo-search-pricing"
        static let limitsSearch = "demo-search-limits"
        private static let fusionSearch = "demo-search-fusion"
        private static let fusionRead = "demo-read-fusion"

        static let hybridURL = "https://search.example.org/hybrid-search"
        static let statsURL = "https://docs.example.com/search/stats"
        private static let rrfURL = "https://papers.example.org/reciprocal-rank-fusion"
        /// A made-up post on X, which the demo's card fills in without asking X (`DemoXPosts`).
        static let postURL = "https://x.com/junopark_demo/status/1868000000000000001"

        /// You ask how the trial's search would work; Atlas searches, reads two pages and answers.
        static var turn: [HistoryMessage] {
            [
                HistoryMessage(
                    role: "user",
                    text: "How would docs search route a question, and how should we rank what it finds?"),
                HistoryMessage(
                    role: "tool", name: "web_search", context: "hybrid search reciprocal rank fusion",
                    toolCallId: fusionSearch, args: ["query": "hybrid search reciprocal rank fusion"]),
                HistoryMessage(
                    role: "tool", name: "web_extract", context: hybridURL, toolCallId: fusionRead,
                    args: ["urls": [.string(hybridURL), .string(rrfURL)]]),
                HistoryMessage(role: "assistant", text: reply),
            ]
        }

        private static let reply = #"""
            Here's how a question would flow once the trial is on:

            ```mermaid
            flowchart LR
                Q[Question] --> E[Embed it]
                E --> T{Turbopuffer}
                T -- under 300 ms --> R[Rank]
                T -- error or slow --> F[Old search]
                F --> R
                R --> A[Results]
            ```

            To rank, I'd blend keyword and vector results with reciprocal rank fusion, where $r_i(d)$ is a \#
            page's rank in list $i$ and $k$ keeps the top few from swamping the rest:

            $$
            \mathrm{RRF}(d) = \sum_{i} \frac{1}{k + r_i(d)}
            $$

            With $k = 60$, a page that comes first in both lists scores $\tfrac{2}{61} \approx 0.033$.

            The settings I'd start the trial with:

            ```json
            {
              "index": "docs",
              "fusion": { "method": "rrf", "k": 60 },
              "fallback": { "after_ms": 300, "to": "legacy" },
              "sections": ["guides", "api", "changelog"],
              "reindex": { "nightly": true, "at": "02:00" }
            }
            ```

            There's more on fusion in [this write-up on hybrid search](\#(hybridURL)), and the trial's \#
            numbers will show on \#(statsURL). Another team posted how their move went: \#(postURL)
            """#
    }
#endif
