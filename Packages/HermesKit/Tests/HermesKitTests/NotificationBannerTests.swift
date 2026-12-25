import Foundation
import Testing

@testable import HermesKit

@Suite("A reply notification's first line")
struct NotificationBannerTests {
    @Test func theSharedTable() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let data = try Data(contentsOf: root.appending(path: "scripts/fixtures/notification-banner.json"))
        let cases = try JSONDecoder().decode([Row].self, from: data)
        #expect(!cases.isEmpty)
        for row in cases {
            let kind: AgentAlert.Kind = row.kind == "needsYou" ? .needsYou : .message
            let shown = AgentAlert.notificationText(row.input, kind: kind)
            #expect(shown == row.output, "\(row.name)")
            if row.name == "version" {
                #expect(shown.hasPrefix("v0.12.4 is up."))
                #expect(shown != "v0.")
            }
        }
    }

    private struct Row: Decodable {
        var name: String
        var kind: String
        var input: String
        var output: String
    }
}
