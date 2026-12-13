import Foundation
import Testing

@testable import HermesKit

@MainActor
struct LibraryTests {
    private func model(_ chats: [(Contact, [HistoryMessage])]) -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.contacts = chats.map(\.0)
        for (contact, history) in chats {
            let thread = ChatThread.sample(contact.id, state: ThreadState(history: history, running: false))
            thread.hasFullHistory = true
            model.threads[contact.id] = thread
        }
        return model
    }

    private func agent(_ id: String, minutesAgo: Double) -> Contact {
        Contact(id: id, name: id.capitalized, lastActive: Date(timeIntervalSince1970: 1_800_000_000 - minutesAgo * 60))
    }

    @Test func findsYourAttachmentsAndTheBotsFilesAndLinks() {
        let sent = LibraryScan.items(
            in: "Look at these\n@image:attachments/cat.png\n@file:attachments/notes.txt", sent: true)
        #expect(sent.map(\.kind) == [.image, .file])
        #expect(sent.map(\.title) == ["cat.png", "notes.txt"])

        let reply = LibraryScan.items(
            in: """
                The chart is ready, and [the dashboard](https://docs.example.com/stats) has more.
                MEDIA:/home/hermes/cache/cpu.png
                MEDIA:`/home/hermes/drafts/post one.md`
                Also see https://hermes.example.com/status.
                """, sent: false)
        #expect(reply.map(\.kind) == [.image, .file, .link, .link])
        #expect(reply.map(\.title) == ["cpu.png", "post one.md", "the dashboard", "https://hermes.example.com/status"])
    }

    @Test func leavesOutCodeOtherSchemesAndRepeats() {
        let found = LibraryScan.items(
            in: """
                ```
                curl https://hermes.example.com/inside-code
                MEDIA:/not/a/file.png
                ```
                Run `open https://hermes.example.com/inline` or write to mailto:someone@example.com.
                https://docs.example.com/a and again https://docs.example.com/a
                """, sent: false)
        #expect(found.map(\.title) == ["https://docs.example.com/a"])
    }

    @Test func aWidgetPageIsntAFileButAFileItShowsIs() {
        let found = LibraryScan.items(
            in: "::preview{file=\"/work/disk.html\"}\n::preview{file=\"/work/report.pdf\"}", sent: false)
        #expect(found.map(\.title) == ["report.pdf"])
    }

    @Test func listsNewestFirstWithWhereEachCameFrom() {
        let model = model([
            (
                agent("atlas", minutesAgo: 60),
                [HistoryMessage(role: "assistant", text: "See https://docs.example.com/old", timestamp: 1_000)]
            ),
            (
                agent("ops", minutesAgo: 1),
                [
                    HistoryMessage(role: "user", text: "Here\n@image:attachments/rack.jpg", timestamp: 2_000),
                    HistoryMessage(role: "assistant", text: "Chart:\nMEDIA:/cache/cpu.png", timestamp: 3_000),
                ]
            ),
        ])
        let items = model.library().items
        #expect(items.map(\.title) == ["cpu.png", "rack.jpg", "https://docs.example.com/old"])
        #expect(items.map(\.contactID) == ["ops", "ops", "atlas"])
        #expect(items.map(\.author) == [.agent, .you, .agent])
        // A gateway file is read as the chat's Bot; a link needs no one.
        #expect(items.map(\.profile) == ["ops", "ops", nil])
    }

    @Test func namesTheChatsNotLoadedInFull() {
        let model = model([
            (agent("atlas", minutesAgo: 1), [HistoryMessage(role: "assistant", text: "https://docs.example.com")]),
            (agent("ledger", minutesAgo: 2), [HistoryMessage(role: "assistant", text: "Invoices are done.")]),
        ])
        model.threads["ledger"]?.hasFullHistory = false
        #expect(model.library().partial == ["ledger"])
    }

    @Test func matchesNamesAndAddressesIgnoringCaseAndAccents() {
        let item = LibraryItem(
            contactID: "atlas", itemID: 1, author: .agent, date: nil, kind: .link, title: "Café menu",
            source: .web(URL(string: "https://docs.example.com/menu")!), profile: nil, position: 0)
        #expect(item.matches("cafe"))
        #expect(item.matches("docs.example menu"))
        #expect(!item.matches("tea"))
        #expect(item.matches("  "))
    }

    @Test func aChatThatGrewKeepsWhatItHadAndAddsTheNew() {
        let first = [
            HistoryMessage(role: "assistant", text: "https://docs.example.com/one", timestamp: 1_000),
            HistoryMessage(role: "assistant", text: "https://docs.example.com/two", timestamp: 2_000),
        ]
        let model = model([(agent("atlas", minutesAgo: 1), first)])
        #expect(model.library().items.count == 2)
        let before = model.libraryRevision()
        model.threads["atlas"]?.state = ThreadState(
            history: first + [HistoryMessage(role: "assistant", text: "MEDIA:/cache/three.png", timestamp: 3_000)],
            running: false)
        #expect(model.libraryRevision() != before)
        #expect(
            model.library().items.map(\.title) == [
                "three.png", "https://docs.example.com/two", "https://docs.example.com/one",
            ])
    }

    @Test func aChatsPicturesGoOldestFirstYoursAndTheBots() {
        let model = model([
            (
                agent("forge", minutesAgo: 1),
                [
                    HistoryMessage(role: "user", text: "Off here\n@image:shared/phone.png", timestamp: 1_000),
                    HistoryMessage(
                        role: "assistant",
                        text: "Fixed, see https://docs.example.com\nMEDIA:/cache/wide.png\nMEDIA:/cache/notes.md",
                        timestamp: 2_000),
                    HistoryMessage(role: "assistant", text: "And narrow:\nMEDIA:/cache/narrow.png", timestamp: 3_000),
                ]
            ),
            (agent("atlas", minutesAgo: 2), [HistoryMessage(role: "assistant", text: "MEDIA:/cache/other.png")]),
        ])
        let pictures = model.pictures(in: "forge")
        #expect(pictures.map(\.title) == ["phone.png", "wide.png", "narrow.png"])
        #expect(pictures.map(\.author) == [.you, .agent, .agent])
        #expect(model.pictures(in: "nobody").isEmpty)
    }

    @Test func pinNotesGoWithTheMessageAsNumberedText() {
        let marked = Attachment(
            name: "screen.png", data: Data(), notes: ["the button is cut off", "", "logo\nis blurry"])
        let plain = Attachment(name: "other.png", data: Data())
        #expect(
            PictureNotes.message("Look", with: [marked, plain])
                == "Look\n\nNotes on screen.png: 1: the button is cut off; 3: logo is blurry")
        #expect(PictureNotes.message("  ", with: [marked]).hasPrefix("Notes on screen.png: 1:"))
        #expect(PictureNotes.message("Look", with: [plain]) == "Look")
        #expect(PictureNotes.message("Look", with: [Attachment(name: "a.png", data: Data(), notes: [" "])]) == "Look")
    }

    @Test func anExportIsNamedForTheDayWhereYouAre() {
        let export = ChatExport(format: .html, content: "")
        // 03:00 on 16 January in UTC is still the 15th in California.
        let evening = Date(timeIntervalSince1970: 1_800_068_400)
        let california = TimeZone(identifier: "America/Los_Angeles")!
        #expect(export.fileName(botName: "Atlas", on: evening, in: california) == "Atlas chat 2027-01-15.html")
    }

    @Test func anExportIsNamedForItsBot() {
        let export = ChatExport(format: .markdown, content: "")
        let day = Date(timeIntervalSince1970: 1_800_000_000)
        #expect(export.fileName(botName: "Atlas/Two", on: day).hasPrefix("Atlas-Two chat 2027-"))
        #expect(export.fileName(botName: "Atlas", on: day).hasSuffix(".md"))
    }
}
