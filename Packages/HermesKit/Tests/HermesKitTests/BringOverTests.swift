import Foundation
import Testing

@testable import HermesKit

@MainActor
struct BringOverTests {
    private typealias Reading = Result<[GrokBotExport.Bot], GrokBotExport.Problem>

    private func bots(_ text: String, file: String = "export.json") -> Reading {
        GrokBotExport.read(Data(text.utf8), file: file)
    }

    @Test func aGrokBotExportIsCountedForThePreview() throws {
        let scout = try bots(DemoBringOver.scout, file: "Scout.json").get()
        #expect(scout.count == 1)
        #expect(scout[0].name == "Scout")
        #expect(scout[0].file == "Scout.json")
        #expect(scout[0].notes == 9)
        #expect(scout[0].skills == 5)
        #expect(scout[0].routines == 3)
        #expect(scout[0].eventTriggers == ["Slack"])
        // Web search has a remote MCP address, so it comes over.
        #expect(scout[0].signIns.isEmpty)
    }

    @Test func thePreviewAddsUpEveryFile() throws {
        let preview = GrokBotPreview(
            try bots(DemoBringOver.scout, file: "Scout.json").get()
                + bots(DemoBringOver.penny, file: "Penny.json").get())
        #expect(preview.names == ["Scout", "Penny"])
        #expect(preview.notes == 18)
        #expect(preview.skills == 9)
        #expect(preview.routines == 6)
        #expect(preview.missingLine == "Slack and GitHub triggers")
        #expect(preview.leftBehindSummary == "Slack and GitHub triggers, keys")
        #expect(preview.leftBehind.count == 2)
    }

    @Test func aPastedReplyWithCurlyQuotesAndTrailingCommasIsRead() throws {
        let reply = """
            Here's my setup:

            ```json
            {“format”: “grok-bot-export”, “version”: 1, “bots”: [{“name”: “Kite”, “memories”: [“a”, “b”,],},]}
            ```
            """
        let kite = try bots(reply).get()
        #expect(kite.map(\.name) == ["Kite"])
        #expect(kite[0].notes == 2)
    }

    @Test func aSplitExportCountsEachThingOnce() throws {
        let split = """
            ```json
            {"format": "grok-bot-export", "bots": [{"name": "Kite", "memories": ["a", "b"]}]}
            ```
            ```json
            {"format": "grok-bot-export", "bots": [{"name": "kite", "memories": ["b", "c"], "skills": [{"name": "s"}]}]}
            ```
            """
        let kite = try bots(split).get()
        #expect(kite.count == 1)
        #expect(kite[0].notes == 3)
        #expect(kite[0].skills == 1)
    }

    @Test func anExportWithKeysIsRefusedAsTheImporterWould() {
        let export = """
            {"format": "grok-bot-export", "bots": [{"name": "Kite", "apps": [{"name": "Mail", "api_key": "x"}]}]}
            """
        #expect(bots(export) == .failure(.credentials(["bots[0].apps[0].api_key"])))
        #expect(GrokBotExport.isSecret("SLACK_TOKEN"))
        #expect(GrokBotExport.isSecret("password_hint"))
        #expect(!GrokBotExport.isSecret("schedule_cron"))
        #expect(!GrokBotExport.isSecret("mcp_url"))
    }

    @Test func otherFilesSayWhatsWrong() {
        #expect(bots("Hello there") == .failure(.notAnExport))
        #expect(bots(#"{"format": "grok-bot-export", "bots": [{"name": "Kite""#) == .failure(.cutOff))
        #expect(bots(#"{"format": "grok-bot-export", "version": 2, "bots": []}"#) == .failure(.unsupportedVersion))
    }

    @Test func profilesAreNamedAsTheImporterNamesThem() {
        #expect(BringOverNames.profile(for: "Account Health") == "account-health")
        #expect(BringOverNames.profile(for: "Default") == "default-bot")
        #expect(BringOverNames.profile(for: "!!!") == "grok-bot")
    }

    @Test func theImportMessageNamesEachCommandAndKeepsRoutinesPaused() throws {
        let scout = try bots(DemoBringOver.scout, file: "Scout.json").get()
        let message = BringOverMessage.grokBotImport(scout)
        #expect(message.contains("hermes profile create scout --clone --no-alias"))
        // The clone's SOUL.md would turn Scout's role into a memory.
        #expect(message.contains("delete the SOUL.md it copied (only if you just made it)"))
        #expect(message.contains(#"hermes -p scout migrate grok-bot --source <Scout.json> --bot "Scout" --yes"#))
        #expect(message.contains("don't pass --activate-routines"))
        #expect(BringOverMessage.localImport(.openClaw).contains("--migrate-secrets"))
        #expect(!BringOverMessage.localImport(.codex).contains("--migrate-secrets"))
        #expect(BringOverMessage.localImport(.claudeCode).contains("hermes migrate claude-code --dry-run"))
    }

    @Test func theDemoBringsScoutAndPennyOverOnHome() async throws {
        let model = AppModel.demo()
        // Work has no main Bot.
        #expect(model.mainBotState == .missing)
        model.switchTo("demo-home")
        guard case .ready(let main) = model.mainBotState else {
            Issue.record("Home's main Bot isn't ready")
            return
        }
        let preview = GrokBotPreview(
            model.demoBringOverFiles.flatMap { (try? GrokBotExport.read($0.data, file: $0.name).get()) ?? [] })
        let opened = try await model.bringOverGrokBots(preview, files: model.demoBringOverFiles)
        #expect(opened.id == main.id)
        #expect(model.bringingOver?.bots == ["Scout", "Penny"])

        model.addDemoArrivals()
        // Not while the main Bot is still at it.
        #expect(model.bringOverArrival == nil)
        model.thread(for: main).apply(
            GatewayEvent(type: "message.complete", sessionID: "sample", seq: nil, payload: [:]))
        let arrival = try #require(model.bringOverArrival)
        #expect(arrival.names == "Scout and Penny")
        #expect(model.pausedRoutines(of: arrival.bots).count == 6)

        #expect(model.turnOnRoutines(of: arrival.bots) == 6)
        #expect(model.pausedRoutines(of: arrival.bots).isEmpty)
        model.finishBringOver()
        #expect(model.bringOverArrival == nil)
    }

    @Test func aHiddenMainBotIsSaidWithAWayBack() async throws {
        let model = AppModel.demo()
        model.switchTo("demo-home")
        let main = try #require(model.mainBot)
        try await model.hideBot(main)
        #expect(model.mainBotState == .hidden(main))
        await #expect(throws: BringOverFailure.self) { try await model.sendToMainBot("Hello") }
    }
}
