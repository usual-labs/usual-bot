import Foundation
import Testing

@testable import HermesKit

/// The Simple view's words: what a command does instead of the command, a model's name instead
/// of its ID, and no helpers or commands in a working Bot's row.
@MainActor
struct SimpleViewTests {
    private func command(_ description: String) -> ApprovalPrompt {
        ApprovalPrompt(id: "a", sessionID: "s", command: "rm -rf build", description: description, choices: [.once])
    }

    @Test func hermesLabelsReadAsWhatTheCommandDoes() {
        #expect(command("recursive delete").plainDescription == "Deletes files")
        #expect(command("SQL DELETE without WHERE").plainDescription == "Deletes data in a database")
        #expect(command("git force push (rewrites remote history)").plainDescription == "Overwrites code others share")
        #expect(command("pipe remote content to shell").plainDescription == "Runs code from the internet")
        #expect(command("delete backups (wbadmin)").plainDescription == "Erases a disk or its backups")
        #expect(
            command("pipe a credential file into a curl/wget upload (possible exfiltration)").plainDescription
                == "Sends a password file to the internet")
        #expect(
            command("stop/restart hermes gateway (kills running agents)").plainDescription
                == "Restarts Hermes, which stops what your Bots are doing")
        #expect(command("docker restart/stop/kill (container lifecycle)").plainDescription == "Controls containers")
    }

    @Test func aSentenceOrAnUnknownLabelStaysAsWritten() {
        // Words like "format" or "service" inside a sentence aren't a label's.
        #expect(
            command("Runs a database migration on staging").plainDescription == "Runs a database migration on staging")
        #expect(command("Changes the date format in the report").plainDescription.hasPrefix("Changes the date format"))
        #expect(command("a label nobody wrote a rule for").plainDescription == "A label nobody wrote a rule for")
    }

    @Test func aFolderCardKeepsItsLine() {
        let folder = ApprovalPrompt(
            id: "a", sessionID: "s", command: "/home/hermes/site", description: "It could change any file here.",
            choices: [.once], kind: .folder(readWrite: true))
        #expect(folder.plainDescription == "It could change any file here.")
        #expect(folder.plainAsk == "Wants to open a folder")
    }

    @Test func notificationsNameTheCommandOnlyInTheAdvancedView() {
        let command = ApprovalPrompt(
            id: "a1", sessionID: "s", command: "rm -rf build", description: "recursive delete", choices: [.once])
        #expect(command.waitingAsk(advanced: true) == "Wants to run “rm -rf build”")
        #expect(command.waitingAsk(advanced: false) == "Wants to run a command")
        #expect(command.waitingAsk(by: "Forge", advanced: true) == "Forge wants to run “rm -rf build”")
        #expect(command.waitingAsk(by: "Forge", advanced: false) == "Forge wants to run a command")
        #expect(command.waitingDetail(advanced: true) == "rm -rf build")
        #expect(command.waitingDetail(advanced: false) == "Deletes files")
    }

    @Test func modelIDsReadAsNames() {
        #expect(ModelName.display("claude-sonnet-5-5") == "Claude Sonnet 5.5")
        #expect(ModelName.display("anthropic/claude-opus-4-1-20250805") == "Claude Opus 4.1")
        #expect(ModelName.display("claude-3-5-sonnet-latest") == "Claude 3.5 Sonnet")
        #expect(ModelName.display("gpt-5.1") == "GPT-5.1")
        #expect(ModelName.display("gpt-5.5-codex") == "GPT-5.5 Codex")
        #expect(ModelName.display("gemini-2.5-pro") == "Gemini 2.5 Pro")
        #expect(ModelName.display("x-ai/grok-5") == "Grok 5")
        // Already a name, or a family without a rule: as it is.
        #expect(ModelName.display("Hermes-4-405B") == "Hermes-4-405B")
        #expect(ModelName.display("deepseek-v3.1") == "deepseek-v3.1")
    }

    @Test func aWorkingRowNamesNoHelpersOrCommandsInTheSimpleView() {
        let watch = BackgroundProcess(id: "p", command: "gh pr checks 214 --watch", startedAt: .now)
        #expect(AppModel.workingLine(helpers: 2, processes: [], replying: true, advanced: true) == "2 helpers working")
        #expect(AppModel.workingLine(helpers: 2, processes: [], replying: true, advanced: false) == nil)
        #expect(
            AppModel.workingLine(helpers: 0, processes: [watch], replying: false, advanced: true)
                == "Running gh pr checks 214 --watch")
        #expect(
            AppModel.workingLine(helpers: 0, processes: [watch], replying: false, advanced: false)
                == "Working in the background")
        #expect(AppModel.workingLine(helpers: 0, processes: [watch], replying: true, advanced: false) == nil)
    }

    @Test func aNewGatewayIsNamedRatherThanShownByItsAddress() throws {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)))
        model.gatewayList.keepsNames = false
        #expect(model.newGatewayName == "Hermes")
        model.gateways = [
            SavedGateway(address: try GatewayAddress(parsing: "http://100.101.102.103:9119"), name: "Hermes")
        ]
        #expect(model.newGatewayName == "Hermes 2")
    }
}
