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
            room: CGFloat? = nil, expect shown: Shown = .line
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
                    // As iOS sizes a toolbar's title item: at its ideal width, never narrower.
                    .fixedSize(horizontal: room != nil, vertical: false)
                    .environment(\.namePillRoom, room)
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

        private typealias State = (String, LinkNote?, WorkingRow.Words?, Date?)
        private static var states: [State] {
            [
                ("online", nil, nil, nil),
                ("working", nil, WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-12)), nil),
                (
                    "working 12m", nil,
                    WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-12 * 60 - 5)), nil
                ),
                (
                    "working 1h 5m", nil,
                    WorkingRow.Words(text: WorkingRow.working, since: .now.addingTimeInterval(-3_900)), nil
                ),
                ("typing", nil, WorkingRow.Words(text: WorkingRow.typing), nil),
                ("running in background", nil, nil, .now),
                ("connecting", .connecting, nil, nil),
                ("no network", .noNetwork, nil, nil),
            ]
        }

        /// The Mac's bar: the line's words start at one x in every state, so they don't move
        /// sideways as the state changes, and the name and its line share a leading edge.
        @Test func onTheMacTheWordsStartAtOnePlace() async throws {
            let idle = try #require(try await frames(metrics: .mac)["statusWords"])
            for (what, note, reply, since) in Self.states {
                let shown = try await frames(metrics: .mac, note: note, reply: reply, workingSince: since)
                let words = try #require(shown["statusWords"])
                let line = try #require(shown["statusLine"])
                let name = try #require(shown["nameWords"])
                #expect(abs(words.minX - idle.minX) < 0.5, "\(what): words at \(words.minX), Online's at \(idle.minX)")
                #expect(abs(words.midY - idle.midY) < 0.5, "\(what): words at y \(words.midY), Online's \(idle.midY)")
                #expect(abs(line.minX - name.minX) < 0.5, "\(what): line at \(line.minX), name at \(name.minX)")
            }
        }

        /// iPhone's pill: the name and its line share a leading edge, the line's mark where the
        /// name starts, whichever is longer.
        @Test(arguments: [false, true])
        func onIPhoneTheLinesShareALeadingEdge(longName: Bool) async throws {
            let contact = longName ? Self.longName : Self.agent
            for (what, note, reply, since) in Self.states {
                let shown = try await frames(contact, metrics: .phone, note: note, reply: reply, workingSince: since)
                let line = try #require(shown["statusLine"])
                let name = try #require(shown["nameWords"])
                #expect(abs(line.minX - name.minX) < 0.5, "\(what): line at \(line.minX), name at \(name.minX)")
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

        /// iOS sizes the pill, a toolbar title item, at its ideal width: a long name or a line with
        /// its time ran under the back button and the trailing buttons. Offered no more than the
        /// bar's room (151 pt with three trailing buttons, 207 with two, on a 402 pt iPhone), the
        /// pill stays inside it: the avatar whole, the name cut, the time dropped and then the words
        /// cut, the two lines still on one leading edge.
        @Test(arguments: [151, 207] as [CGFloat])
        func thePillNeverGoesPastItsRoom(room: CGFloat) async throws {
            let long = Contact(id: "scout", name: "Northwind Pricing Research")
            let forge = Contact(id: "forge", name: "Forge")
            let cases: [(String, Contact, WorkingRow.Words?, Date?)] = [
                ("long name online", long, nil, nil),
                ("long name running in background", long, nil, .now.addingTimeInterval(-3_900)),
                ("Forge running in background · 1h 5m", forge, nil, .now.addingTimeInterval(-3_900)),
                (
                    "Forge working · 1h 5m", forge,
                    WorkingRow.Words(text: "Working", since: .now.addingTimeInterval(-3_900)), nil
                ),
                ("Atlas online", Self.agent, nil, nil),
            ]
            for (what, contact, reply, since) in cases {
                let shown = try await frames(contact, metrics: .phone, reply: reply, workingSince: since, room: room)
                let pill = try #require(shown["name"])
                let avatar = try #require(shown["pillAvatar"])
                let line = try #require(shown["statusLine"])
                let name = try #require(shown["nameWords"])
                #expect(pill.width <= room + 0.5, "\(what): the pill is \(pill.width) pt in \(room)")
                #expect(
                    abs(avatar.width - 32) < 0.5 && avatar.minX >= pill.minX, "\(what): avatar \(avatar) in \(pill)")
                #expect(line.maxX <= pill.maxX + 0.5 && name.maxX <= pill.maxX + 0.5, "\(what): text past the pill")
                #expect(abs(line.minX - name.minX) < 0.5, "\(what): the lines don't share a leading edge")
            }
        }

        /// The room comes from the chat's width and the buttons beside the pill, as measured on
        /// iOS 27.2's bar (`NamePillRoom`), with 6 pt kept clear on each side.
        @Test func theRoomIsTheBarLessItsButtons() {
            #expect(NamePillRoom.width(barWidth: 402, trailingButtons: 3) == 151)
            #expect(NamePillRoom.width(barWidth: 402, trailingButtons: 2) == 207)
            #expect(NamePillRoom.width(barWidth: 402, trailingButtons: 1) == 263)
            #expect(NamePillRoom.width(barWidth: 0, trailingButtons: 3) == nil)
        }

        /// Too narrow for a line (a small phone, a large text size), the pill keeps the avatar
        /// and the name.
        @Test func aNarrowRoomKeepsTheName() async throws {
            let long = Contact(id: "scout", name: "Northwind Pricing Research")
            let shown = try await frames(
                long, metrics: .phone, workingSince: .now.addingTimeInterval(-3_900), room: 80, expect: .noLine)
            let pill = try #require(shown["name"])
            #expect(pill.width <= 80.5)
            #expect(shown["nameWords"] != nil && shown["pillAvatar"] != nil)
        }

        /// Background work in iPhone's pill keeps the first phrase that fits whole, and never
        /// shows "Running in…": the full words with the time, without it, "In background" with the
        /// time, without it, and only then "In background" cut. The Mac's bar has the full words.
        @Test func backgroundWorkTriesItsWordsInOrder() {
            #expect(
                NameLine.workingOptions(seconds: 240, short: true) == [
                    "Running in background · 4m", "Running in background", "In background · 4m", "In background",
                ])
            #expect(NameLine.workingOptions(seconds: 30, short: true) == ["Running in background", "In background"])
            #expect(
                NameLine.workingOptions(seconds: 240, short: false) == [
                    "Running in background · 4m", "Running in background",
                ])
        }

        /// Which phrase each room shows, measured on the pill at iPhone sizes: the full line at
        /// 240 pt, the words without the time at 200, "In background · 4m" at 180, and "In
        /// background" whole in three buttons' 151 pt.
        @Test(arguments: [(240, 159), (200, 130), (180, 110), (151, 81)] as [(CGFloat, CGFloat)])
        func eachRoomShowsAWholePhrase(room: CGFloat, words: CGFloat) async throws {
            let forge = Contact(id: "forge", name: "Forge")
            let shown = try await frames(
                forge, metrics: .phone, workingSince: .now.addingTimeInterval(-240), room: room)
            let line = try #require(shown["statusWords"])
            #expect(abs(line.width - words) < 1, "\(room) pt: the line is \(line.width) pt, not \(words)")
            #expect(try #require(shown["name"]).width <= room + 0.5)
        }

        /// The header's avatar, on iPhone's pill and the Mac's bar, has no badge while the Bot works,
        /// as the line beside it says so, and keeps the amber one while the Bot needs you, which the
        /// line never says.
        @Test func theHeadersAvatarKeepsOnlyTheBadgeTheLineDoesntSay() async throws {
            let since = Date.now.addingTimeInterval(-240)
            let cases: [(String, Contact.Activity, WorkingRow.Words?, Date?, Bool)] = [
                ("online", .idle, nil, nil, false),
                ("working", .working, WorkingRow.Words(text: "Working", since: since), nil, false),
                ("background work", .working, nil, since, false),
                ("needs you", .needsYou, nil, since, true),
            ]
            for (what, activity, reply, workingSince, badge) in cases {
                var forge = Contact(id: "forge", name: "Forge")
                forge.activity = activity
                let phone = try await frames(
                    forge, metrics: .phone, reply: reply, workingSince: workingSince, room: 207)
                #expect(phone["pillAvatar"] != nil && (phone["avatarStatus"] != nil) == badge, "\(what): iPhone's pill")
                let mac = try await frames(forge, metrics: .mac, reply: reply, workingSince: workingSince)
                #expect(mac["pillAvatar"] != nil && (mac["avatarStatus"] != nil) == badge, "\(what): the Mac's bar")
            }
        }
    }
#endif
