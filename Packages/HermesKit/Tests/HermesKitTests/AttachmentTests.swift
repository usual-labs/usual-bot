import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import HermesKit

struct AttachmentRefTests {
    @Test func splitsAttachmentLinesOffTheMessage() {
        let message =
            "What's in these?\n\n@image:/home/h/.hermes/images/upload_1.png\n@file:`attachments/Q3 report.pdf`"
        let (text, attachments) = AttachmentRef.split(message)
        #expect(text == "What's in these?")
        #expect(
            attachments == [
                AttachmentRef(kind: .image, path: "/home/h/.hermes/images/upload_1.png"),
                AttachmentRef(kind: .file, path: "attachments/Q3 report.pdf"),
            ])
        #expect(attachments[1].name == "Q3 report.pdf")
    }

    @Test func readsHermesTextOnlyImageRows() {
        let path = "/Users/h/.hermes/cache/documents/native-inputs/f4eb/upload one.png"
        for message in [
            "Testing share button\n\n[Image attached at: \(path)]\n[screenshot]",
            "Testing share button\n@image:`\(path)`\n[screenshot]",
        ] {
            let (text, attachments) = AttachmentRef.split(message)
            #expect(text == "Testing share button")
            #expect(attachments == [AttachmentRef(kind: .image, path: path)])
        }
        let alone = AttachmentRef.split("What do you see in this image?\n\n[Image attached at: \(path)]\n[screenshot]")
        #expect(alone.text.isEmpty)
        #expect(alone.attachments == [AttachmentRef(kind: .image, path: path)])
        #expect(AttachmentRef.split("What do you see in this image?").text == "What do you see in this image?")
        #expect(AttachmentRef.split("Look\n[screenshot]").text == "Look\n[screenshot]")
        #expect(AttachmentRef.split("[Image attached at: ]").attachments.isEmpty)
    }

    /// A turn with an image keeps what Hermes added for the model in the stored text (#71998).
    @Test func historyDropsWhatHermesAddedToAnImageTurn() throws {
        let path = "/Users/h/.hermes/cache/documents/native-inputs/af16/upload_1.png"
        let voice = "<usual-bot-voice>Usual Bot is a messenger: reply like a text.</usual-bot-voice>"
        let context = "<usual-bot-context version=\"2\">\nThis chat is in Usual Bot.\n</usual-bot-context>"
        let memory = "<memory-context>\n[System note: recalled]\n\n- likes tea\n</memory-context>"
        let row = "What do you see in this image?\n\n[Image attached at: \(path)]\n[screenshot]"
        for added in [voice, context + "\n\n" + voice, memory + "\n\n" + context] {
            let json = try JSONEncoder().encode(["role": "user", "text": row + "\n" + added])
            let message = try JSONDecoder().decode(HistoryMessage.self, from: json)
            let (text, attachments) = AttachmentRef.split(try #require(message.text))
            #expect(text.isEmpty)
            #expect(attachments == [AttachmentRef(kind: .image, path: path)])
        }
        let quoted = "What does <usual-bot-voice>x</usual-bot-voice> mean?"
        #expect(InjectedContext.strip(quoted) == quoted)
        #expect(InjectedContext.strip("Hi " + voice) == "Hi " + voice)
        let reply = try JSONEncoder().encode(["role": "assistant", "text": "Done.\n" + voice])
        #expect(try JSONDecoder().decode(HistoryMessage.self, from: reply).text == "Done.\n" + voice)
    }

    @Test func leavesOrdinaryMessagesAlone() {
        for message in ["Hello", "Use @file:notes.md for this", "@image: not a path", ""] {
            #expect(AttachmentRef.split(message).text == message)
            #expect(AttachmentRef.split(message).attachments.isEmpty)
        }
        #expect(AttachmentRef.split("@image:a.png").text.isEmpty)
    }

    @Test func quotesPathsTheWayHermesReadsThemBack() {
        #expect(AttachmentRef(kind: .file, path: "attachments/notes.md").line == "@file:attachments/notes.md")
        #expect(AttachmentRef(kind: .file, path: "a b.pdf").line == "@file:`a b.pdf`")
        #expect(AttachmentRef(kind: .image, path: "it`s (1).png").line == "@image:\"it`s (1).png\"")
        #expect(AttachmentRef(line: AttachmentRef(kind: .file, path: "a b.pdf").line)?.path == "a b.pdf")
    }

    /// A message naming a file comes back from history with what Hermes read from it after the
    /// words (`agent/context_references.py`); the chat shows only the words and the file.
    @Test func historyDropsHermesAttachedContext() {
        let block =
            "📎 @file:.hermes/attachments/image (application/octet-stream, 432.6 KB) — binary file, "
            + "not inlined as text. It is available on disk at `/Users/h/.hermes/attachments/image`."
        let row = "Add this to my calendar\n\n@file:.hermes/attachments/image\n\n--- Attached Context ---\n\n" + block
        let (text, attachments) = AttachmentRef.split(InjectedContext.strip(row))
        #expect(text == "Add this to my calendar")
        #expect(attachments == [AttachmentRef(kind: .file, path: ".hermes/attachments/image")])

        // Older Hermes took the reference out of the words: it comes back from the block.
        let older =
            "Read this\n\n--- Context Warnings ---\n- big\n\n--- Attached Context ---\n\n"
            + "📄 @file:`notes v2.md` (12 tokens)\n```md\nhello\n```"
        #expect(InjectedContext.strip(older) == "Read this\n\n@file:`notes v2.md`")
        #expect(InjectedContext.strip("Hi\n\n--- Context Warnings ---\n- missing") == "Hi")
        let typed = "My notes say --- Attached Context --- here"
        #expect(InjectedContext.strip(typed) == typed)
    }

    /// A photo pasted or shared as just "image" goes as an image, not a file the agent can't see.
    @Test func namesAnImageWithoutAnExtensionByItsContent() throws {
        let png = NSMutableData()
        let context = try #require(
            CGContext(
                data: nil, width: 2, height: 2, bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        let destination = try #require(CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try #require(context.makeImage()), nil)
        #expect(CGImageDestinationFinalize(destination))

        let image = Attachment.converting(name: "image", data: png as Data)
        #expect(image.name == "image.png")
        #expect(image.kind == .image)
        #expect(Attachment.converting(name: "", data: png as Data).name == "Image.png")
        #expect(Attachment.converting(name: "notes.txt", data: png as Data).name == "notes.txt")
        #expect(Attachment.converting(name: "README", data: Data("hello".utf8)).name == "README")
    }

    @Test func kindFollowsTheExtension() {
        #expect(Attachment(name: "Photo.JPG", data: Data()).kind == .image)
        #expect(Attachment(name: "IMG_0001.heic", data: Data()).kind == .file)
        #expect(Attachment(name: "report.pdf", data: Data()).kind == .file)
    }
}

@MainActor
struct AttachmentSendTests {
    private func openThread() async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    private let photo = Attachment(name: "cat.png", data: Data([0x89, 0x50, 0x4E, 0x47]))
    private let report = Attachment(name: "Q3 report.pdf", data: Data("%PDF".utf8))

    @Test func uploadsEachAttachmentThenSendsTheMessage() async throws {
        let (thread, gateway) = try await openThread()
        let sending = Task { await thread.send("Summarise these", attachments: [photo, report]) }

        let image = try await gateway.answer(
            1, method: "image.attach_bytes", result: ["attached": true, "path": "/h/images/upload_cat.png"])
        #expect(image["content_base64"] == .string(photo.data.base64EncodedString()))
        #expect(image["filename"] == "cat.png")
        let file = try await gateway.answer(
            2, method: "file.attach",
            result: ["attached": true, "ref_text": "@file:`attachments/Q3 report.pdf`", "name": "Q3 report.pdf"])
        #expect(
            file["data_url"] == .string("data:application/octet-stream;base64," + report.data.base64EncodedString()))
        let submit = try await gateway.answer(3, method: "prompt.submit", result: ["status": "streaming"])

        #expect(await sending.value)
        #expect(submit["text"] == "Summarise these\n\n@file:`attachments/Q3 report.pdf`")
        #expect(
            thread.state.items.map(\.content) == [
                .user("Summarise these\n\n@image:/h/images/upload_cat.png\n@file:`attachments/Q3 report.pdf`")
            ])
        #expect(thread.sentImages["/h/images/upload_cat.png"] == photo.data)
    }

    @Test func failedUploadSendsNothingAndTakesQueuedImagesBack() async throws {
        let (thread, gateway) = try await openThread()
        let sending = Task { await thread.send("Look", attachments: [photo, report]) }

        _ = try await gateway.answer(
            1, method: "image.attach_bytes", result: ["attached": true, "path": "/h/images/upload_cat.png"])
        _ = try await gateway.answer(2, method: "file.attach", error: (5028, "disk full"))
        let detach = try await gateway.answer(3, method: "image.detach", result: ["detached": true])

        #expect(await sending.value == false)
        #expect(detach == ["session_id": "live-1", "path": "/h/images/upload_cat.png"])
        #expect(thread.state.items.map(\.content) == [.notice("Couldn't attach Q3 report.pdf: disk full")])
        #expect(!thread.state.isRunning)
        #expect(!thread.isUploading)
    }

    @Test func tooLargeFileIsRefusedBeforeUploading() async throws {
        let (thread, gateway) = try await openThread()
        let huge = Attachment(name: "huge.png", data: Data(count: 25 * 1024 * 1024 + 1))
        #expect(await thread.send("", attachments: [huge]) == false)
        #expect(gateway.socket.sent.count == 1)
        #expect(thread.state.items.map(\.content) == [.notice("Couldn't attach huge.png: It's over the 25 MB limit.")])
    }
}
