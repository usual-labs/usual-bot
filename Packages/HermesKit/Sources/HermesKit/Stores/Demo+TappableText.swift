#if DEBUG
    import Foundation

    /// Ops books a visit to swap db-1's disk: its reply holds a date, an address, a phone number
    /// and a file path, which a tap or click acts on in the app (`DetectedItem` in UsualUI).
    enum DemoTappableText {
        static let turn = [
            HistoryMessage(role: "user", text: "Can someone swap the failing disk in db-1 this week?"),
            HistoryMessage(role: "assistant", text: reply),
        ]

        /// A made-up address, and a number from the range kept for fiction.
        static let reply = """
            Booked. The data centre can swap it **next Thursday at 10:00 AM**, at 1200 Harbor Road, \
            Oakland, CA 94607. If you're running late, their front desk is on (415) 555-0142.

            I left the visit checklist in /Users/Shared/Ops/db-1-disk-swap.txt, and `/var/lib/postgresql` \
            stays untouched: the swap is on the replica's disk.
            """
    }
#endif
