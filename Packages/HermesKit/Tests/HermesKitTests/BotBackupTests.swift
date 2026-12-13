import Foundation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct BotBackupTests {
    private func auth(_ http: ScriptedHTTP) -> AuthSession {
        AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
    }

    private func json(_ request: URLRequest) -> [String: String] {
        (request.httpBody).flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
    }

    @Test func theFileIsNamedForTheBotAndToday() throws {
        let date = try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 9, hour: 12)))
        #expect(BotBackupFile.filename(for: "Scout", on: date) == "Scout backup 2026-12-09.tar.gz")
        #expect(BotBackupFile.filename(for: "Ops/Support", on: date) == "Ops-Support backup 2026-12-09.tar.gz")
        #expect(BotBackupFile.filename(for: "  ", on: date) == "Bot backup 2026-12-09.tar.gz")
    }

    @Test func aRestoredBotTakesItsNameFromTheFileAndNeverOneInUse() {
        #expect(BotBackupName.suggested(fromFile: "Scout backup 2026-12-09.tar.gz", taken: []) == "Scout")
        #expect(BotBackupName.suggested(fromFile: "scout-20261209-101500.tar.gz", taken: []) == "scout")
        #expect(BotBackupName.suggested(fromFile: "job-scout.tgz", taken: []) == "job-scout")
        #expect(BotBackupName.suggested(fromFile: "Scout backup 2026-12-09.tar.gz", taken: ["scout"]) == "Scout 2")
        #expect(
            BotBackupName.suggested(fromFile: "Scout backup 2026-12-09.tar.gz", taken: ["scout", "scout-2"])
                == "Scout 3")
    }

    @Test func eachActionShowsOnlyWhereItsRouteAnswers() async {
        let current = ScriptedHTTP { request in
            #expect(request.httpMethod == "POST")
            return (400, #"{"detail":"reserved"}"#)
        }
        #expect(
            await BotBackupRoutes.support(on: auth(current))
                == BotBackupSupport(canBackUp: true, canRestore: true))

        // 0.23.6: import is there, the download isn't.
        let older = ScriptedHTTP { request in
            request.url?.path == "/api/profiles/import" ? (400, #"{"detail":"archive path is required"}"#) : (404, "{}")
        }
        #expect(
            await BotBackupRoutes.support(on: auth(older))
                == BotBackupSupport(canBackUp: false, canRestore: true))

        let fallback = ScriptedHTTP { _ in (405, #"{"detail":"Method Not Allowed"}"#) }
        #expect(await BotBackupRoutes.support(on: auth(fallback)) == BotBackupSupport())
    }

    @Test func aGatewayThatCantBeAskedIsAskedAgainLater() async {
        let down = ScriptedHTTP { _ in (502, "{}") }
        #expect(await BotBackupRoutes.support(on: auth(down)) == nil)
    }

    @Test func theProbesChangeNothing() async {
        let http = ScriptedHTTP { _ in (400, "{}") }
        _ = await BotBackupRoutes.support(on: auth(http))
        let paths = Set(http.requests.compactMap(\.url?.path))
        // A reserved name Hermes refuses before reading anything, and an empty path.
        #expect(paths == ["/api/profiles/sudo/export/download", "/api/profiles/import"])
        let importBody = http.requests.first { $0.url?.path == "/api/profiles/import" }.map(json)
        #expect(importBody == ["archive": ""])
    }

    @Test func aBackupIsTheDownloadRoutesFile() async throws {
        let http = BinaryHTTP(Data([0x1f, 0x8b, 0x08, 0x00]))
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        let data = try await BotBackupRoutes.backUp(profile: "job-scout", on: auth)
        #expect(data == Data([0x1f, 0x8b, 0x08, 0x00]))
        let request = try #require(http.requests.first)
        #expect(request.httpMethod == "POST")
        #expect(request.url?.path == "/api/profiles/job-scout/export/download")
        #expect(request.value(forHTTPHeaderField: "Accept") == nil)
    }

    @Test func aPageInPlaceOfTheFileIsAnError() async {
        let http = ScriptedHTTP { _ in (200, "<!doctype html>") }
        await #expect(throws: GatewayError.self) {
            _ = try await BotBackupRoutes.backUp(profile: "scout", on: auth(http))
        }
    }

    @Test func restoringUploadsImportsUnderTheNameGivenThenDeletesTheUpload() async throws {
        let http = ScriptedHTTP { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/api/files"): return (200, #"{"path":"/home/me","entries":[]}"#)
            case ("POST", "/api/files/upload-stream"):
                let body = String(decoding: request.httpBody ?? Data(), as: UTF8.self)
                #expect(body.contains("name=\"overwrite\"\r\n\r\nfalse"))
                #expect(body.contains("/home/me/usual-bot-restore-"))
                return (200, #"{"ok":true,"path":"/home/me/usual-bot-restore-1.tar.gz"}"#)
            case ("POST", "/api/profiles/import"): return (200, #"{"ok":true,"name":"scout-2"}"#)
            case ("DELETE", "/api/files"): return (200, #"{"ok":true}"#)
            default: return (404, "{}")
            }
        }
        let auth = auth(http)
        let name = try await BotBackupRoutes.restore(Data([0x1f, 0x8b]), as: "scout-2", on: auth)

        #expect(name == "scout-2")
        let importBody = http.requests.first { $0.url?.path == "/api/profiles/import" }.map(json)
        #expect(importBody == ["archive": "/home/me/usual-bot-restore-1.tar.gz", "name": "scout-2"])
        let deleted = http.requests.last.map(json)
        #expect(http.requests.last?.httpMethod == "DELETE")
        #expect(deleted == ["path": "/home/me/usual-bot-restore-1.tar.gz"])
    }

    @Test func aRefusedRestoreStillDeletesTheUpload() async {
        let http = ScriptedHTTP { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/api/files"): return (200, #"{"path":"/opt/data"}"#)
            case ("POST", "/api/files/upload-stream"): return (200, #"{"path":"/opt/data/x.tar.gz"}"#)
            case ("POST", "/api/profiles/import"): return (400, #"{"detail":"Profile 'scout' already exists"}"#)
            default: return (200, "{}")
            }
        }
        await #expect(throws: GatewayError.self) {
            _ = try await BotBackupRoutes.restore(Data([0x1f, 0x8b]), as: "scout", on: auth(http))
        }
        #expect(http.requests.last?.httpMethod == "DELETE")
    }

    @Test func aNameInUseIsRefusedBeforeAnythingIsSent() async {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.isDemo = true
        model.contacts = [Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "scout"))]
        await #expect(throws: GatewayError.self) {
            _ = try await model.restoreBot(from: Data(), as: BotName("Scout"))
        }
    }

    @Test func theDemoBackupIsARealGzippedTar() {
        let data = DemoBackupArchive.make(profile: "scout", name: "Scout")
        #expect(data.starts(with: [0x1f, 0x8b, 0x08]))
        #expect(DemoBackupArchive.crc32(Array("123456789".utf8)) == 0xCBF4_3926)
        // Stored blocks keep the tar readable as it is: the member names are in the clear.
        #expect(String(decoding: data, as: UTF8.self).contains("scout/SOUL.md"))
        let size = data.suffix(4).enumerated().reduce(0) { $0 | Int($1.element) << (8 * $1.offset) }
        #expect(size % 512 == 0)
    }
}

/// Answers every request with the same bytes, which `ScriptedHTTP`'s text can't carry.
private final class BinaryHTTP: HTTPTransport {
    private let bytes: Data
    private let log = Mutex<[URLRequest]>([])

    init(_ bytes: Data) {
        self.bytes = bytes
    }

    var requests: [URLRequest] { log.withLock { $0 } }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        log.withLock { $0.append(request) }
        let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
        return (bytes, response)
    }
}
