import HermesKit
import Testing

@testable import UsualUI

@MainActor
struct VoiceSettingsTests {
    @Test func aBotsPageHasNoVoiceRows() {
        #expect(
            ProfilePanel.Tab.allCases == [.routines, .skills, .apps, .vault, .allowed, .phone, .machine])
    }

    @Test func differsNamesAtMostThreeThenMore() {
        let bots = (1...6).map { AllBotsVoice.Bot(profile: "b\($0)", name: "Bot \($0)") }
        #expect(AllBotsVoice.named(Array(bots.prefix(2))) == "Bot 1 and Bot 2")
        #expect(AllBotsVoice.named(bots) == "Bot 1, Bot 2 and Bot 3 and 3 more")
        #expect(!AllBotsVoice.named(bots).contains("…"))
    }
}
