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

        @Test func aDropReadAfterLeavingItsChatIsKeptAndSaysSo() async throws {
            let read = AttachmentIntake(attachments: [Attachment(name: "Screenshot.png", data: Data([1, 2, 3]))])
            let stayed = await DroppedItems.deliver(read, droppedOn: "forge", open: "forge", keepIn: folder)
            #expect(stayed.attachments.count == 1)
            #expect(stayed.notice == nil)

            let left = await DroppedItems.deliver(read, droppedOn: "forge", open: "atlas", keepIn: folder)
            #expect(left.attachments.isEmpty)
            #expect(
                left.notice?.text
                    == "“Screenshot.png” isn't attached: you left the chat it was dropped on. A copy is kept.")
            let kept = try #require(left.notice?.kept.first)
            #expect(try Data(contentsOf: kept) == Data([1, 2, 3]))
        }

        @Test func aDropReadAfterItsPaneWentIsKeptToo() async throws {
            // A room picked, or the window closed: the pane says no chat is open.
            let read = AttachmentIntake(attachments: [Attachment(name: "Screen Recording.mov", data: Data([4]))])
            let gone = await DroppedItems.deliver(read, droppedOn: "forge", open: nil, keepIn: folder)
            #expect(gone.attachments.isEmpty)
            #expect(gone.notice?.text.hasSuffix("A copy is kept.") == true)
            let kept = try #require(gone.notice?.kept.first)
            #expect(FileManager.default.fileExists(atPath: kept.path))
        }

        @Test func aFileStillWhereItLastsIsShownNotCopied() async throws {
            let home = FileManager.default.homeDirectoryForCurrentUser.appending(
                path: "Library/Caches/DroppedItemsTests-\(UUID().uuidString)")
            try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: home) }
            let url = home.appending(path: "report.pdf")
            try Data(repeating: 1, count: 16).write(to: url)
            drag([url])
            let read = await DroppedItems.capture(pasteboard, providers: [], into: folder).load()
            #expect(read.attachments.count == 1)

            let left = await DroppedItems.deliver(read, droppedOn: "forge", open: "atlas", keepIn: folder)
            #expect(left.notice?.text == "“report.pdf” isn't attached: you left the chat it was dropped on.")
            #expect(left.notice?.kept.map(\.path) == [url.path])
            #expect(contents(folder).isEmpty)
        }

        @Test func aCopyNoNoticeTellsOfGoesAtOnce() async throws {
            // The Bot picture drop: over its limit, with nothing to say so.
            let url = try staged("Screenshot.png", bytes: 2048)
            drag([url])
            let dropped = DroppedItems.capture(pasteboard, providers: [], into: folder)
            try FileManager.default.removeItem(at: staging)
            let intake = await dropped.load(limit: 1024, keeps: false)
            #expect(intake.notice?.kept == [])
            #expect(contents(folder).isEmpty)
        }

        @Test func aFolderIsntCopiedAndSaysSo() async throws {
            let dragged = staging.appending(path: "Screenshots")
            try FileManager.default.createDirectory(at: dragged, withIntermediateDirectories: true)
            drag([dragged])
            let intake = await DroppedItems.capture(pasteboard, providers: [], into: folder).load()
            #expect(
                intake.notice?.text == "“Screenshots” is a folder, so it isn't attached. Drop the files in it.")
            #expect(contents(folder).isEmpty)
        }

        @Test func aPromiseLandingAfterItWasGivenUpOnIsRefused() {
            let promised = PromisedFile(name: "Screenshot.png")
            promised.discard()
            #expect(!promised.land(.success(staging.appending(path: "Screenshot.png"))))
        }

        @Test func aRoomsLimitReadsAsTheRoomSaysIt() {
            #expect(DroppedItems.Problem.megabytes(RoomThread.maxFileBytes) == 15)
            #expect(DroppedItems.Problem.megabytes(Attachment.fileSizeLimit) == 50)
        }

        @Test func aLongNameIsCutInItsMiddleBeforeTheSentenceIs() throws {
            let name = "Screen Recording 2026-12-23 at 14.02.11 for the quarterly review.mov"
            let notice = try #require(
                DroppedItems.Problem.notice([
                    .init(name: name, reason: .tooLarge(Attachment.fileSizeLimit), kept: folder)
                ]))
            #expect(notice.variants.first == notice.text)
            #expect(notice.variants.dropFirst().first?.contains("…") == true)
            #expect(notice.variants.allSatisfy { $0.hasSuffix("A copy is kept.") })
            #expect(DroppedItems.Problem.cut(name, to: 18).count == 18)
            #expect(DroppedItems.Problem.cut(name, to: 18).hasSuffix("w.mov"))
        }
    }

    /// The week a kept copy lives.
    struct DroppedFilesSweepTests {
        @Test func oldEntriesAndEmptyFoldersGoFreshOnesStay() throws {
            let folder = FileManager.default.temporaryDirectory.appending(
                path: "DroppedFilesSweep-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: folder) }
            let old = try DroppedFiles.holder(in: folder)
            try Data([1]).write(to: old.appending(path: "old.png"))
            let fresh = try DroppedFiles.holder(in: folder)
            try Data([1]).write(to: fresh.appending(path: "fresh.png"))
            let empty = try DroppedFiles.holder(in: folder)
            let now = Date.now.addingTimeInterval(120)
            var values = URLResourceValues()
            values.contentModificationDate = now.addingTimeInterval(-DroppedFiles.keptFor - 60)
            var url = old
            try url.setResourceValues(values)

            DroppedFiles.sweep(folder, now: now)
            #expect(!FileManager.default.fileExists(atPath: old.path))
            #expect(FileManager.default.fileExists(atPath: fresh.appending(path: "fresh.png").path))
            #expect(!FileManager.default.fileExists(atPath: empty.path))
            #expect(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
        }

        @Test func aDebugBuildKeepsItsOwnFolder() {
            #expect(
                DroppedFiles.folder.pathComponents.suffix(2) == [
                    Bundle.main.bundleIdentifier ?? "UsualBot", "Dropped Files",
                ])
        }
    }
#endif
