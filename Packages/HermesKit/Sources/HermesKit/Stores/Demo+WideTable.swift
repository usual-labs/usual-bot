#if DEBUG
    import Foundation

    /// Ops lists the fleet in a table too wide for a bubble: seven columns and a dozen rows, so the
    /// card wraps or scrolls and Expand has something to show. Made-up servers and numbers.
    enum DemoWideTable {
        static let turn = [
            HistoryMessage(role: "user", text: "Give me the whole fleet in one table, with what needs a look."),
            HistoryMessage(role: "tool", name: "terminal", context: "fleet status --all --since 24h"),
            HistoryMessage(role: "assistant", text: reply),
        ]

        static let reply = """
            Here's the fleet as of this morning. Two need a look: **db-1**'s disk and **queue-2**'s memory.

            | Server | Role | Region | CPU peak | Disk used | Last backup | Notes |
            | --- | --- | --- | ---: | ---: | --- | --- |
            | **web-1** | web | Frankfurt | 61% | 42% | 03:00 today | peaked during the nightly backup |
            | **web-2** | web | Frankfurt | 38% | 40% | 03:00 today | quiet all night |
            | **web-3** | web | Helsinki | 44% | 37% | 03:05 today | added last week, still warming its cache |
            | **db-1** | database | Frankfurt | 72% | 78% | 02:30 today | disk up 4 points in a day: swap booked for Thursday |
            | **db-2** | database replica | Helsinki | 35% | 76% | 02:30 today | follows db-1 within a second |
            | **queue-1** | jobs | Frankfurt | 55% | 21% | 03:10 today | cleared 18,400 jobs |
            | **queue-2** | jobs | Helsinki | 83% | 23% | 03:10 today | memory climbing since Tuesday's deploy |
            | **cache-1** | cache | Frankfurt | 27% | 12% | none | holds nothing worth backing up |
            | **search-1** | search | Frankfurt | 49% | 58% | 01:00 today | reindex took 41 minutes |
            | **mail-1** | mail | Helsinki | 9% | 33% | 03:20 today | 2 bounced messages, both typos |
            | **vpn-1** | VPN | Frankfurt | 6% | 8% | weekly | 3 people connected overnight |
            | **build-1** | builds | Helsinki | 91% | 64% | weekly | busy with the release builds |

            Want me to look into queue-2 now, or wait for tonight's numbers?
            """
    }
#endif
