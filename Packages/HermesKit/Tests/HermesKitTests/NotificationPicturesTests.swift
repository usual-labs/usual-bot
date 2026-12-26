import Foundation
import Intents
import Testing
import UserNotifications

@testable import HermesKit

struct NotificationPicturesTests {
    private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    private let sender = NotificationPictures.Sender(id: "forge", name: "Forge", conversationID: "k1/forge")

    private func today(
        title: String, subtitle: String = "", body: String, thread: String = "g/forge",
        category: String = "usualbot.message"
    ) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = title
        content.subtitle = subtitle
        content.body = body
        content.threadIdentifier = thread
        content.userInfo = ["contact": "forge", "gateway": "g", "kind": "message"]
        content.sound = .default
        content.badge = 3
        content.categoryIdentifier = category
        return content
    }

    @Test func aBotChatKeepsItsNameAndShowsThePicture() throws {
        let content = today(title: "Forge", body: "Staging is ready.")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/forge", roomName: nil, picture: png)
        #expect(prepared.content.title == "Forge")
        #expect(prepared.content.subtitle == "")
        #expect(prepared.content.body == "Staging is ready.")
        let intent = try #require(prepared.intent)
        #expect(intent.sender?.displayName == "Forge")
        #expect(intent.conversationIdentifier == "k1/forge")
        #expect(intent.sender?.customIdentifier == "k1/forge")
        #expect(intent.sender?.image != nil)
        #expect(intent.speakableGroupName == nil)
        #expect(intent.recipients == nil)
        #expect(intent.content == nil)
        #expect(prepared.content.userInfo["kind"] as? String == "message")
        #expect(prepared.content.threadIdentifier == "g/forge")
        #expect(prepared.content.sound == .default)
        #expect(prepared.content.badge == 3)
        #expect(prepared.content.categoryIdentifier == "usualbot.message")
    }

    @Test func aRoomPutsTheBotFirstAndDropsThePrefix() throws {
        let content = today(
            title: "Launch crew", subtitle: "", body: "Forge: Staging is ready.", thread: "g/room:launch")
        content.userInfo["contact"] = "room:launch"
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/room:launch", roomName: "Launch crew",
            picture: png)
        #expect(prepared.content.title == "Forge")
        #expect(prepared.content.subtitle == "Launch crew")
        #expect(prepared.content.body == "Staging is ready.")
        let intent = try #require(prepared.intent)
        #expect(intent.sender?.displayName == "Forge")
        #expect(intent.conversationIdentifier == "k1/room:launch")
        #expect(intent.sender?.customIdentifier == "k1/forge")
        #expect(intent.speakableGroupName == nil)
        #expect(intent.recipients == nil)
        #expect(intent.content == nil)
    }

    @Test func twoGatewaysKeepTheNameInFrontOfTheRoom() {
        let content = today(
            title: "Launch crew", subtitle: "Work", body: "Forge: Staging is ready.", thread: "g/room:launch")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/room:launch", roomName: "Launch crew",
            picture: png, gatewayName: "Work")
        #expect(prepared.content.title == "Forge")
        #expect(prepared.content.subtitle == "Work · Launch crew")
        #expect(prepared.content.body == "Staging is ready.")
    }

    @Test func noPictureLeavesTodaysContentAndNoIntent() {
        let content = today(
            title: "Launch crew", subtitle: "Forge", body: "Forge: Staging is ready.", thread: "g/room:launch")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/room:launch", roomName: "Launch crew",
            picture: nil)
        #expect(prepared.intent == nil)
        #expect(prepared.content.title == "Launch crew")
        #expect(prepared.content.subtitle == "Forge")
        #expect(prepared.content.body == "Forge: Staging is ready.")
        #expect(prepared.content.threadIdentifier == "g/room:launch")
        #expect(prepared.content.userInfo["kind"] as? String == "message")
        #expect(prepared.content.sound == .default)
        #expect(prepared.content.badge == 3)
        #expect(prepared.content.categoryIdentifier == "usualbot.message")
    }

    @Test func aPrefixThatIsntTheSpeakersNameStays() {
        let content = today(title: "Launch crew", body: "Atlas: Staging is ready.")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/room:launch", roomName: "Launch crew",
            picture: png)
        #expect(prepared.content.body == "Atlas: Staging is ready.")
    }

    @Test func updatingFromTheIntentKeepsTheFields() throws {
        let content = today(title: "Forge", body: "Hi")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "k1/forge", roomName: nil, picture: png)
        let intent = try #require(prepared.intent)
        let updated = try prepared.content.updating(from: intent)
        #expect(updated.threadIdentifier == "g/forge")
        #expect(updated.userInfo["kind"] as? String == "message")
        #expect(updated.categoryIdentifier == "usualbot.message")
        #expect(updated.badge == 3)
    }

    @Test func thisBuildsPluginIsTheOneThatSealsTheSpeaker() throws {
        #expect(UsualPlugin.version == "0.23.0")
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let yaml = try String(contentsOf: root.appending(path: "Integrations/usual-bot/plugin.yaml"), encoding: .utf8)
        #expect(yaml.contains("version: \"\(UsualPlugin.version)\""))
        #expect(UsualPlugin.isOlder("0.22.0"))
        #expect(!UsualPlugin.isOlder("0.23.0"))
    }

    @Test func signingOutDeletesTheGatewaysNotificationGroup() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let src = try String(contentsOf: root.appending(path: "App/ShareSuggestions.swift"), encoding: .utf8)
        let forget = try #require(src.range(of: "static func forget"))
        let body = String(src[forget.lowerBound...])
        #expect(body.contains("INInteraction.delete(with: key)"))
        #expect(!body.contains("#if os(iOS)"))
    }

    @Test func theTwoCopiesOfTheBuilderMatch() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let kit = try String(
            contentsOf: root.appending(path: "Packages/HermesKit/Sources/HermesKit/Push/NotificationPictures.swift"),
            encoding: .utf8)
        let ext = try String(
            contentsOf: root.appending(path: "NotificationService/NotificationPictures.swift"), encoding: .utf8)
        #expect(kit == ext)
    }
}

struct NotificationPictureLookupTests {
    @Test func theFileNameMatchesTheGlanceStore() {
        let root = FileManager.default.temporaryDirectory.appending(path: "usualbot-pic-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = GlanceStore(directory: root)
        #expect(
            store.pictureFile(for: "job-scout", dark: false).lastPathComponent
                == NotificationPictureLookup.fileName(for: "job-scout", dark: false))
        #expect(
            store.pictureFile(for: "room:r1", dark: true).lastPathComponent
                == NotificationPictureLookup.fileName(for: "room:r1", dark: true))
    }

    @Test func aWrongGatewayTagGivesNoPicture() throws {
        let pictures = try folder()
        try "other".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        try png.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "group.usual", signatureHasGroup: true, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == nil)
    }

    @Test func noShareGroupGivesNoPicture() throws {
        let pictures = try folder()
        try "home".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        try png.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: nil, signatureHasGroup: true, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == nil)
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "  ", signatureHasGroup: true, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == nil)
    }

    @Test func aMatchingTagReadsThePicture() throws {
        let pictures = try folder()
        try "home".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        try png.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "group.usual", signatureHasGroup: true, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == png)
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "group.usual", signatureHasGroup: false, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == nil)
    }

    /// Theme Dark written beside the pictures: a push takes the dark picture even when the
    /// phone, the fallback, is light.
    @Test func aSavedDarkAnswerChoosesTheDarkPictureWhenThePhoneIsLight() throws {
        let pictures = try folder()
        try "home".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        let light = Data([0x4C])
        let dark = Data([0x44])
        try light.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        try dark.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: true)))
        try "dark".write(to: pictures.appending(path: "appearance"), atomically: true, encoding: .utf8)
        let chosen = NotificationPictureLookup.isDark(pictures: pictures, fallback: false)
        #expect(chosen)
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: chosen, group: "group.usual", signatureHasGroup: true, pictures: pictures,
                pushGateway: "home", savedGatewayIDs: ["home"]) == dark)
    }

    /// An install that hasn't run the app since the update has no saved word: the push still
    /// follows the system's appearance, as it did.
    @Test func aMissingSavedAnswerFallsBackToThePhone() throws {
        let pictures = try folder()
        #expect(!NotificationPictureLookup.isDark(pictures: pictures, fallback: false))
        #expect(NotificationPictureLookup.isDark(pictures: pictures, fallback: true))
        try "nope".write(to: pictures.appending(path: "appearance"), atomically: true, encoding: .utf8)
        #expect(!NotificationPictureLookup.isDark(pictures: pictures, fallback: false))
    }

    @Test func aPushWithNoGatewayUsesPicturesOnlyWhenOneGatewayIsSaved() throws {
        let pictures = try folder()
        try "home".write(to: pictures.appending(path: "gateway"), atomically: true, encoding: .utf8)
        try png.write(to: pictures.appending(path: NotificationPictureLookup.fileName(for: "forge", dark: false)))
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "group.usual", signatureHasGroup: true, pictures: pictures,
                pushGateway: nil, savedGatewayIDs: ["home"]) == png)
        #expect(
            NotificationPictureLookup.picture(
                speaker: "forge", dark: false, group: "group.usual", signatureHasGroup: true, pictures: pictures,
                pushGateway: nil, savedGatewayIDs: ["home", "work"]) == nil)
    }

    private let png = Data([0x89, 0x50, 0x4E, 0x47])

    private func folder() throws -> URL {
        let root = FileManager.default.temporaryDirectory.appending(path: "usualbot-lookup-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }
}

struct GlanceGatewayTagTests {
    @Test func keepingPicturesLeavesTheGatewayTag() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: "usualbot-glance-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = GlanceStore(directory: root)
        try store.writePicture(Data([1]), for: "forge", dark: false)
        try store.writeGateway("home")
        try store.writeShareKey("k1")
        try store.writePictureAppearance(dark: true)
        store.keepPictures(of: ["forge"])
        #expect(store.gatewayTag() == "home")
        #expect(store.shareKey() == "k1")
        #expect(store.pictureAppearanceIsDark() == true)
        #expect(store.picture(for: "forge", dark: false) == Data([1]))
    }

    /// Settings › Theme changed: the word beside the pictures is rewritten, so the next push
    /// matches.
    @Test func theSavedAnswerIsRewrittenWhenTheSettingChanges() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: "usualbot-appear-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = GlanceStore(directory: root)
        try store.writePictureAppearance(dark: true)
        #expect(store.pictureAppearanceIsDark() == true)
        #expect(
            NotificationPictureLookup.isDark(
                pictures: root.appending(path: "Pictures", directoryHint: .isDirectory), fallback: false))
        try store.writePictureAppearance(dark: false)
        #expect(store.pictureAppearanceIsDark() == false)
        #expect(
            !NotificationPictureLookup.isDark(
                pictures: root.appending(path: "Pictures", directoryHint: .isDirectory), fallback: true))
    }
}
