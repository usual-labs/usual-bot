import Foundation
import Synchronization
import Testing

@testable import HermesKit
@testable import UsualUI

/// The box's videos go one at a time, the others waiting, and a room's message has its 25 MB in
/// all. Exports and loads here are stand-ins the test lets finish.
@MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct PreparingVideosTests {
    /// Exports that wait until the test finishes them, by the video's name.
    final class Exports: Sendable {
        let calls = Mutex<[(name: String, budget: Int)]>([])
        private let waiting = Mutex<[String: CheckedContinuation<HermesKit.Attachment, any Error>]>([:])

        func prepare(_ url: URL, _ name: String, _ budget: Int, _ progress: @Sendable (Double) -> Void)
            async throws -> HermesKit.Attachment
        {
            progress(0.4)
            return try await withCheckedThrowingContinuation { done in
                waiting.withLock { $0[name] = done }
                calls.withLock { $0.append((name, budget)) }
            }
        }

        var names: [String] { calls.withLock { $0.map(\.name) } }

        func finish(_ name: String, bytes: Int) {
            waiting.withLock { $0.removeValue(forKey: name) }?
                .resume(returning: HermesKit.Attachment(name: name + ".mp4", data: Data(count: bytes)))
        }
    }

    /// What the box has attached.
    @MainActor final class Box {
        var attachments: [HermesKit.Attachment] = []
        let messageLimit: Int?

        init(messageLimit: Int? = nil) { self.messageLimit = messageLimit }

        var destination: PreparingVideos.Destination {
            PreparingVideos.Destination(
                budget: { [self] in
                    guard let messageLimit else { return HermesKit.Attachment.fileSizeLimit }
                    return min(RoomThread.maxFileBytes, messageLimit - attachments.reduce(0) { $0 + $1.data.count })
                },
                fileLimit: messageLimit == nil ? HermesKit.Attachment.fileSizeLimit : RoomThread.maxFileBytes,
                problem: { [self] in messageLimit == nil ? nil : RoomThread.filesProblem(attachments + [$0]) },
                attach: { [self] in attachments.append($0) })
        }
    }

    private func original(in folder: URL) throws -> URL {
        let url = folder.appending(path: UUID().uuidString + ".mov")
        try Data("not a real video".utf8).write(to: url)
        return url
    }

    private func folder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: "PreparingVideosTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    @Test func oneIsPreparedAtATimeAndTheNextStartsWhenItsDone() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let exports = Exports()
        let videos = PreparingVideos(prepare: exports.prepare)
        let box = Box()
        let first = try original(in: folder)
        let second = try original(in: folder)
        videos.add(name: "Video 1", to: box.destination) { first }
        videos.add(name: "Video 2", to: box.destination) { second }

        // Photos hands them over in any order; the first to arrive goes first.
        try await poll("one preparing and the other waiting") {
            exports.names.count == 1 && Set(videos.items.map(\.phase)) == [.preparing(0.4), .waiting]
        }
        let started = try #require(exports.names.first)
        let other = started == "Video 1" ? "Video 2" : "Video 1"
        exports.finish(started, bytes: 1_000)
        try await poll("the other preparing once the first is attached") {
            exports.names == [started, other] && box.attachments.map(\.name) == [started + ".mp4"]
        }
        #expect(videos.items.map(\.name) == [other])
        exports.finish(other, bytes: 1_000)
        try await poll("both attached") { !videos.isPreparing }
        #expect(box.attachments.map(\.name) == [started + ".mp4", other + ".mp4"])
        #expect(!FileManager.default.fileExists(atPath: first.path))
        #expect(!FileManager.default.fileExists(atPath: second.path))
        #expect(videos.ready.count == 2)
    }

    @Test func removingOneThatWaitsJustRemovesIt() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let exports = Exports()
        let videos = PreparingVideos(prepare: exports.prepare)
        let box = Box()
        let first = try original(in: folder)
        let second = try original(in: folder)
        videos.add(name: "Video 1", to: box.destination) { first }
        videos.add(name: "Video 2", to: box.destination) { second }
        // The export is called a moment after its video is marked preparing: both, then.
        try await poll("one preparing and one waiting") {
            exports.names.count == 1 && videos.items.contains { $0.phase == .waiting }
        }
        let waiting = try #require(videos.items.first { $0.phase == .waiting })
        let running = try #require(exports.names.first)

        videos.remove(waiting.id)

        #expect(videos.items.map(\.name) == [running])
        #expect(!FileManager.default.fileExists(atPath: (waiting.name == "Video 1" ? first : second).path))
        exports.finish(running, bytes: 1_000)
        try await poll("the other attached") { !videos.isPreparing }
        #expect(exports.names == [running])
        #expect(box.attachments.map(\.name) == [running + ".mp4"])
    }

    /// Removed while Photos is still handing it over: the copy is deleted as it lands.
    @Test func aCopyThatLandsAfterItsVideoWasRemovedIsDeleted() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let exports = Exports()
        let videos = PreparingVideos(prepare: exports.prepare)
        let copy = try original(in: folder)
        let landed = AsyncStream<Void>.makeStream()
        let handOver = Mutex<CheckedContinuation<Void, Never>?>(nil)
        videos.add(name: "Video 1", to: Box().destination) {
            await withCheckedContinuation { done in
                handOver.withLock { $0 = done }
                landed.continuation.yield()
            }
            // Ends the wait below once the copy is handed over.
            defer { landed.continuation.finish() }
            return copy
        }
        var loading = landed.stream.makeAsyncIterator()
        _ = await loading.next()
        #expect(videos.items.map(\.phase) == [.loading])

        videos.remove(try #require(videos.items.first).id)
        handOver.withLock { $0?.resume() }
        _ = await loading.next()

        try await poll("the copy deleted") { !FileManager.default.fileExists(atPath: copy.path) }
        #expect(exports.names.isEmpty)
        #expect(!videos.isPreparing)
    }

    @Test func inARoomAVideoHasWhatTheMessageHasLeft() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let exports = Exports()
        let videos = PreparingVideos(prepare: exports.prepare)
        let box = Box(messageLimit: RoomThread.maxMessageBytes)
        box.attachments = [HermesKit.Attachment(name: "Photo 1.jpg", data: Data(count: 15_000_000))]
        let first = try original(in: folder)
        videos.add(name: "Video 1", to: box.destination) { first }

        try await poll("the video preparing") { !exports.names.isEmpty }
        #expect(exports.calls.withLock { $0.first?.budget } == 10_000_000)

        // A photo added meanwhile takes the room the video came out to need.
        box.attachments.append(HermesKit.Attachment(name: "Photo 2.jpg", data: Data(count: 2_000_000)))
        exports.finish("Video 1", bytes: 9_000_000)
        try await poll("the video given up on") { !videos.isPreparing }
        #expect(box.attachments.map(\.name) == ["Photo 1.jpg", "Photo 2.jpg"])
        #expect(videos.problem == "Together these are over 25 MB. Send them in parts.")
    }

    /// A video whose turn finds no room left is refused, and the one behind it still starts:
    /// it doesn't wait for ever with Send off.
    @Test func theVideoAfterOneRefusedStillStarts() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let exports = Exports()
        let videos = PreparingVideos(prepare: exports.prepare)
        let box = Box(messageLimit: RoomThread.maxMessageBytes)
        box.attachments = [HermesKit.Attachment(name: "Photo 1.jpg", data: Data(count: 14_000_000))]
        let first = try original(in: folder)
        let second = try original(in: folder)
        let third = try original(in: folder)
        // One at a time, so they wait in this order.
        videos.add(name: "Video 1", to: box.destination) { first }
        try await poll("the first preparing") { exports.names == ["Video 1"] }
        videos.add(name: "Video 2", to: box.destination) { second }
        try await poll("the second waiting") { videos.items.last?.phase == .waiting }
        // Its own box: a chat's, with room. In the same room it would be refused too.
        let chat = Box()
        videos.add(name: "Video 3", to: chat.destination) { third }
        try await poll("the third waiting") { videos.items.count == 3 && videos.items.last?.phase == .waiting }

        // The first leaves 1 MB of the message's 25: too little for the second.
        exports.finish("Video 1", bytes: 10_000_000)

        try await poll("the third preparing") { exports.names == ["Video 1", "Video 3"] }
        #expect(videos.items.map(\.name) == ["Video 3"])
        #expect(
            videos.problem == "There's no room left in this message for a video. Send what's attached first.")
        #expect(!FileManager.default.fileExists(atPath: second.path))
        exports.finish("Video 3", bytes: 100)
        try await poll("the third attached") { chat.attachments.map(\.name) == ["Video 3.mp4"] }
    }

    @Test func aRoomMessageWithNoRoomLeftSaysSoWhenTheVideoIsPicked() throws {
        let videos = PreparingVideos(prepare: Exports().prepare)
        let box = Box(messageLimit: RoomThread.maxMessageBytes)
        box.attachments = [HermesKit.Attachment(name: "Photo 1.jpg", data: Data(count: 24_500_000))]
        videos.add(name: "Video 1", to: box.destination) { throw CocoaError(.fileReadNoSuchFile) }
        #expect(!videos.isPreparing)
        #expect(
            videos.problem == "There's no room left in this message for a video. Send what's attached first.")
    }
}
