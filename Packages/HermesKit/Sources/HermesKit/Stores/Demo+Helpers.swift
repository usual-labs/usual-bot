#if DEBUG
    import Foundation

    /// The demo's helpers: Ops, busy finding what fills db-1's disk, has handed two parts of it to
    /// helpers that are still at work, and a third has finished.
    enum DemoHelpers {
        /// What each running helper has written so far (`subagent.tail`).
        static let output: [String: String] = [
            "demo-logs": """
            $ du -sh /var/log/* | sort -h | tail -5
            212M  /var/log/syslog.1
            1.4G  /var/log/nginx
            3.1G  /var/log/journal
            9.8G  /var/log/postgresql

            The Postgres logs are most of it. Checking how far back they go before suggesting
            what to delete.
            """,
            "demo-postgres": """
            Reading postgresql.conf.

            log_min_duration_statement = 0 is set, so every statement is logged. That is why
            the logs grow by about 600 MB a day.
            """,
        ]

        @MainActor static func show(in thread: ChatThread?, now: Date) {
            guard let thread else { return }
            func ago(_ seconds: Double) -> JSONValue { .number(now.addingTimeInterval(-seconds).timeIntervalSince1970) }
            let running: JSONValue = [
                [
                    "subagent_id": "demo-logs", "goal": "Size up /var/log on db-1", "status": "running",
                    "model": "claude-haiku-5-5", "started_at": ago(190), "accepting_steer": true,
                ],
                [
                    "subagent_id": "demo-postgres", "goal": "Find out why the Postgres logs grow so fast",
                    "status": "running", "model": "claude-haiku-5-5", "started_at": ago(75), "accepting_steer": true,
                ],
            ]
            thread.state.live.adoptHelpers(running, asked: now)
            let docker: JSONValue = [
                "subagent_id": "demo-docker", "goal": "List Docker images nothing uses", "model": "claude-haiku-5-5",
            ]
            let events: [(String, JSONValue)] = [
                (
                    "subagent.tool",
                    [
                        "subagent_id": "demo-logs", "tool_name": "terminal",
                        "tool_preview": "du -sh /var/log/postgresql/*",
                    ]
                ),
                (
                    "subagent.tool",
                    ["subagent_id": "demo-postgres", "tool_name": "read_file", "tool_preview": "postgresql.conf"]
                ),
                ("subagent.start", docker),
                (
                    "subagent.complete",
                    [
                        "subagent_id": "demo-docker", "goal": "List Docker images nothing uses", "status": "completed",
                        "duration_seconds": 48,
                    ]
                ),
            ]
            for (type, payload) in events {
                thread.apply(GatewayEvent(type: type, sessionID: "sample", seq: nil, payload: payload))
            }
        }
    }
#endif
