import Foundation
import HermesKit
import Testing

@testable import UsualUI

struct BotStarterTests {
    @Test func picksTheFirstFreeCharacter() {
        #expect(BotStarter.research.pick(avoiding: []).name == "Pip")
        let next = BotStarter.research.pick(avoiding: ["pip"])
        #expect(next.name == "Sift" && next.character == "sift")
    }

    @Test func numbersTheNameWhenEveryCharacterIsTaken() {
        let taken: Set<String> = ["pip", "sift", "lumen", "pip-2"]
        let numbered = BotStarter.research.pick(avoiding: taken)
        #expect(numbered.name == "Pip 3" && numbered.character == "pip")
    }

    @Test func everyCharacterHasArt() {
        let characters = Set(AvatarStyle.characters)
        for starter in BotStarter.allCases {
            #expect(starter.characters.allSatisfy(characters.contains))
            #expect(starter.suggestions.count == 3)
        }
    }

    @Test func aBotIsMatchedToItsStarterByItsRole() {
        #expect(BotStarter.matching(description: " Finds things out and sums them up. ") == .research)
        #expect(BotStarter.matching(description: "Watches my servers") == nil)
        #expect(BotStarter.matching(description: nil) == nil)
    }

    @Test func aBotMadeElsewhereGetsJustChatsSuggestions() {
        #expect(BotStarter.suggestions(for: "Watches my servers") == BotStarter.chat.suggestions)
        #expect(BotStarter.suggestions(for: nil) == BotStarter.chat.suggestions)
        #expect(BotStarter.suggestions(for: BotStarter.coding.role) == BotStarter.coding.suggestions)
    }

    @Test func thePictureIsASquarePNGCreateCanUse() throws {
        let png = try #require(BotStarter.picture(of: "pip"))
        #expect(BotPictureFile.prepare(png) != nil)
    }
}
