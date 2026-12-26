#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The line under a chat's name, on the Mac's bar and in iPhone's pill (its sizes, drawn in a
    /// Mac window: the iPhone's own tests need a Simulator). Its words start at one place in every
    /// state, a Bot's line is always there, and where the pill runs out of room the time goes
    /// before the words are cut.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct NameStatusLineTests {
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }

        private static let agent = Contact(id: "atlas", name: "Atlas")
        private static let longName = Contact(id: "gtm", name: "Smoketest GTM")
        private static let room = Contact(id: "crew", name: "Launch crew", kind: .room(memberIDs: ["atlas", "forge"]))

        private enum Shown { case line, noLine }

        private func frames(
            _ contact: Contact = agent, metrics: NamePill.Metrics, note: LinkNote? = nil,
            reply: WorkingRow.Words? = nil, workingSince: Date? = nil, width: CGFloat = 600,
            expect shown: Shown = .line
        ) async throws -> [String: CGRect] {
            let frames = Frames()
            let window = FocusWindow.make(width: width, height: 120, style: [.borderless])
            let members = [Contact(id: "atlas", name: "Atlas"), Contact(id: "forge", name: "Forge")]
            let host = NSHostingView(
                rootView: AnyView(
                    NamePill(
                        contact: contact, members: contact.kind == .agent ? [] : members, note: note,
                        workingSince: workingSince, reply: reply, action: {}, metrics: metrics
                    )
                    .environment(\.testFrames) { name, frame in frames.each[name] = frame }
                    .frame(width: width, height: 120, alignment: .leading)))
            host.frame = NSRect(x: 0, y: 0, width: width, height: 120)
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.contentView = host
            window.orderFrontRegardless()
            defer { window.orderOut(nil) }
            try await poll(
                "the name's line", step: { host.layoutSubtreeIfNeeded() },
                seen: { "\(frames.each.keys.sorted())" }
            ) {
                frames.each["nameWords"] != nil && (shown == .line) == (frames.each["statusWords"] != nil)
                    && (reply == nil || frames.each["replyStatus"] != nil)
            }
            // A link note shows once it has held a moment.
            if note != nil {
                try await poll("the link note", step: { host.layoutSubtreeIfNeeded() }) {
                    frames.each["linkNote"] != nil
                }
            }
            return frames.each
        }

        /// Online, Working (in its first minute and after), Typing, Connecting… and No network:
        /// the words start at one x, so they don't move sideways as the state changes.
        @Test(arguments: [false, true])
        func theWordsStartAtOnePlace(onPhone: Bool) async throws {
            let metrics: NamePill.Metrics = onPhone ? .phone : .mac
            let idle = try #require(try await frames(metrics: metrics)["statusWords"])
            let states: [(String, LinkNote?, WorkingRow.Words?)] = [
                ("working", nil, WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-12))),
                (
                    "working 1h 5m", nil,
                    WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-3_900))
                ),
                ("typing", nil, WorkingRow.Words(text: WorkingRow.typing)),
                ("connecting", .connecting, nil),
                ("no network", .noNetwork, nil),
            ]
            for (what, note, reply) in states {
                let words = try #require(try await frames(metrics: metrics, note: note, reply: reply)["statusWords"])
                #expect(abs(words.minX - idle.minX) < 0.5, "\(what): words at \(words.minX), Online's at \(idle.minX)")
                #expect(
                    abs(words.midY - idle.midY) < 0.5, "\(what): words at y \(words.midY), Online's at \(idle.midY)")
            }
        }

        /// At rest a Bot's line says Online, on iPhone as on the Mac; a room's says how many Bots
        /// it has on the Mac and nothing on iPhone, as before.
        @Test func atRestABotIsOnline() async throws {
            #expect(NamePill.idleWords(.agent, members: 0, onPhone: true) == "Online")
            #expect(NamePill.idleWords(.agent, members: 0, onPhone: false) == "Online")
            #expect(NamePill.idleWords(Self.room.kind, members: 2, onPhone: false) == "2 Bots")
            #expect(NamePill.idleWords(Self.room.kind, members: 2, onPhone: true) == nil)
            _ = try await frames(Self.room, metrics: .phone, expect: .noLine)
            _ = try await frames(Self.room, metrics: .mac)
        }

        /// iPhone's pill has about 182 pt between the back button and three trailing buttons. A long
        /// name is cut there; the line keeps "Working" whole and drops the time when the time
        /// doesn't fit, and nothing runs past the pill.
        @Test func thePillsTimeGoesBeforeItsWordsAreCut() async throws {
            let long = WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-3_900))
            let wide = try await frames(Self.longName, metrics: .phone, reply: long, width: 400)
            let wideName = try #require(wide["nameWords"])
            let wideTime = try #require(wide["statusTime"], "no time with room to spare")

            let shown = try await frames(Self.longName, metrics: .phone, reply: long, width: 182)
            let pill = try #require(shown["name"])
            let name = try #require(shown["nameWords"])
            let status = try #require(shown["replyStatus"])
            #expect(pill.maxX <= 182.5, "the pill \(pill) runs past 182 pt")
            #expect(name.width < wideName.width - 1, "the name \(name) isn't cut at 182 pt")
            #expect(status.maxX <= pill.maxX, "the line \(status) runs past the pill \(pill)")
            // Whether the time fits depends on its words; when it doesn't, it goes, and Working stays.
            if let time = shown["statusTime"] {
                #expect(abs(time.width - wideTime.width) < 0.5, "the time line was cut: \(time)")
            }

            let narrow = try await frames(Self.longName, metrics: .phone, reply: long, width: 150)
            #expect(narrow["statusTime"] == nil, "the time still shows in a 150 pt pill")
            let working = try #require(narrow["statusWords"])
            let alone = try await frames(Self.agent, metrics: .phone, reply: WorkingRow.Words(text: "Working"))
            let whole = try #require(alone["statusWords"])
            #expect(abs(working.width - whole.width) < 0.5, "Working was cut: \(working), whole \(whole)")
        }

        /// Commands left running, in iPhone's pill: short of room the time goes first, then the
        /// words are cut at their end. The pill hugs its words up to the room it has.
        @Test func backgroundWorkDropsItsTimeThenCutsItsWords() async throws {
            let since = Date.now.addingTimeInterval(-3_900)
            for contact in [Self.agent, Self.longName] {
                let room = try await frames(contact, metrics: .phone, workingSince: since)
                let pill = try #require(room["name"])
                let time = try #require(room["statusTime"], "\(contact.name): no time with room to spare")
                let whole = try await frames(contact, metrics: .phone, workingSince: .now)
                let words = try #require(whole["statusWords"])
                let wholePill = try #require(whole["name"])
                #expect(time.width > words.width)

                // Just short of the time: the time goes, the words stay whole.
                let short = try await frames(contact, metrics: .phone, workingSince: since, width: pill.width - 2)
                #expect(short["statusTime"] == nil, "\(contact.name): the time still shows")
                let kept = try #require(short["statusWords"])
                #expect(abs(kept.width - words.width) < 0.5, "\(contact.name): words cut before the time went")

                // Short of the words too: cut at their end, inside the pill.
                let narrow = try await frames(
                    contact, metrics: .phone, workingSince: since, width: wholePill.width - 30)
                let cut = try #require(narrow["statusWords"])
                let narrowPill = try #require(narrow["name"])
                #expect(cut.width < words.width - 1, "\(contact.name): the words weren't cut")
                #expect(cut.maxX <= narrowPill.maxX + 0.5, "\(contact.name): the words run past the pill")
            }
        }
    }
#endif
