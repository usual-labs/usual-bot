#if os(macOS)
    import AppKit
    import Foundation
    import HermesKit
    import Testing

    @testable import UsualUI

    /// A private pasteboard stands in for the drag's, and a temporary folder for where macOS's
    /// screenshot thumbnail stages its file.
    @MainActor struct DroppedItemsTests {
        private let pasteboard = NSPasteboard.withUniqueName()
        private let staging: URL
        private let folder: URL

        init() throws {
            let root = FileManager.default.temporaryDirectory.appending(path: "DroppedItemsTests-\(UUID().uuidString)")
            staging = root.appending(path: "NSIRD_screencaptureui_test")
            folder = root.appending(path: "Dropped Files")
            try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        }

        private func staged(_ name: String, bytes: Int = 64) throws -> URL {
            let url = staging.appending(path: name)
            try Data(repeating: 7, count: bytes).write(to: url)
            return url
        }

        private func drag(_ urls: [URL]) {
            pasteboard.clearContents()
            pasteboard.writeObjects(urls.map { $0 as NSURL })
        }

        private func contents(_ url: URL) -> [String] {
            (try? FileManager.default.contentsOfDirectory(atPath: url.path)) ?? []
        }

        @Test func aFileTakenAwayRightAfterTheDropStillAttachesUnderItsName() async throws {
            let url = try staged("Screen Recording 2026-12-23 at 14.02.11.mov")
            drag([url])
            let dropped = DroppedItems.capture(pasteboard, providers: [], into: folder)
            // screencaptureui empties its folder once the drop is accepted.
            try FileManager.default.removeItem(at: staging)
            // Read after the drop, as the loader always did, the file is gone.
            #expect(await AttachmentLoader.load(url) == nil)

            let intake = await dropped.load()
            #expect(intake.attachments.map(\.name) == ["Screen Recording 2026-12-23 at 14.02.11.mov"])
            #expect(intake.attachments.first?.data.count == 64)
            #expect(intake.notice == nil)
            // The copy goes once it's attached.
            #expect(contents(folder).isEmpty)
        }

        @Test func aFileThatCantBeReadSaysSo() async throws {
            let gone = staging.appending(path: "Screenshot 2026-12-23 at 14.02.11.png")
            drag([gone])
            let intake = await DroppedItems.capture(pasteboard, providers: [], into: folder).load()
            #expect(intake.attachments.isEmpty)
            #expect(
                intake.notice?.text == "“Screenshot 2026-12-23 at 14.02.11.png” couldn't be read, so it isn't attached."
            )
            #expect(intake.notice?.kept == [])
        }

        @Test func aTooBigFileThatWouldBeGoneIsKept() async throws {
            let url = try staged("Screen Recording 2026-12-23 at 14.02.11.mov", bytes: 2 * 1024 * 1024 + 1)
            drag([url])
            let dropped = DroppedItems.capture(pasteboard, providers: [], into: folder)
            try FileManager.default.removeItem(at: staging)
            let intake = await dropped.load(limit: 2 * 1024 * 1024)
            #expect(intake.attachments.isEmpty)
            #expect(
                intake.notice?.text
                    == "“Screen Recording 2026-12-23 at 14.02.11.mov” is over the 2 MB limit, so it isn't attached. A copy is kept."
            )
            let kept = try #require(intake.notice?.kept.first)
            #expect(kept.lastPathComponent == "Screen Recording 2026-12-23 at 14.02.11.mov")
            #expect(FileManager.default.fileExists(atPath: kept.path))
        }

        @Test func aTooBigFileThatStaysWhereItIsIsntCopied() async throws {
            // A file in the user's own folders, as Finder drags them; a temporary one counts as staged.
            let home = FileManager.default.homeDirectoryForCurrentUser.appending(
                path: "Library/Caches/DroppedItemsTests-\(UUID().uuidString)")
            try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: home) }
            let url = home.appending(path: "report.pdf")
            try Data(repeating: 1, count: 2048).write(to: url)
            drag([url])
            let intake = await DroppedItems.capture(pasteboard, providers: [], into: folder).load(limit: 1024)
            #expect(intake.notice?.kept == [])
            #expect(intake.notice?.text.hasPrefix("“report.pdf” is over the") == true)
            #expect(contents(folder).isEmpty)
        }

        @Test func severalLeftOutAreCounted() async throws {
            let gone = [staging.appending(path: "a.png"), staging.appending(path: "b.png")]
            drag(gone)
            let intake = await DroppedItems.capture(pasteboard, providers: [], into: folder).load()
            #expect(intake.notice?.text == "2 files aren't attached: they couldn't be read or are too big.")
        }

        @Test func aPromisedFileAttachesOnceItLands() async throws {
            let promised = PromisedFile(name: "Screenshot.png")
            let holder = folder.appending(path: UUID().uuidString)
            try FileManager.default.createDirectory(at: holder, withIntermediateDirectories: true)
            let url = holder.appending(path: "Screenshot.png")
            Task.detached {
                // sleep-ok: lands after the load starts waiting, whichever comes first either way passes.
                try? await Task.sleep(for: .milliseconds(50))
                try? Data(repeating: 3, count: 10).write(to: url)
                promised.land(.success(url))
            }
            let intake = await DroppedItems(sources: [.promise(promised)], folder: folder).load()
            #expect(intake.attachments.map(\.name) == ["Screenshot.png"])
        }

        @Test func aPromiseThatNeverLandsSaysSo() async {
            let promised = PromisedFile(name: "Screenshot.png")
            #expect((try? await promised.landed(timeout: .milliseconds(20)).get()) == nil)
            let intake = await DroppedItems(sources: [.promise(promised)], folder: folder).load()
            #expect(intake.notice?.text == "“Screenshot.png” couldn't be read, so it isn't attached.")
        }

        @Test func aPastedFileThatCantBeReadSaysSo() async {
            let intake = await PastedAttachments.load(.files([staging.appending(path: "missing.pdf")]))
            #expect(intake.attachments.isEmpty)
            #expect(intake.notice?.text == "“missing.pdf” couldn't be read, so it isn't attached.")
        }
    }
#endif
