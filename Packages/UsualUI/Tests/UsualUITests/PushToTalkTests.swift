import Testing

@testable import HermesKit
@testable import UsualUI

struct PushToTalkTests {
    @Test func theReplyReadAloudIsTheBotsLastWordsSinceYouSpoke() {
        let items = [
            TranscriptItem(id: 1, content: .assistant("Earlier reply")),
            TranscriptItem(id: 2, content: .user("Move standup to ten")),
            TranscriptItem(id: 3, content: .assistant("On it.")),
            TranscriptItem(id: 4, content: .activity([])),
            TranscriptItem(id: 5, content: .assistant("Done: standup is at ten.")),
        ]
        let reply = PushToTalk.reply(in: items, after: 1)
        #expect(reply?.item == 5)
        #expect(reply?.text == "Done: standup is at ten.")
    }

    @Test func nothingSinceYouSpokeReadsNothing() {
        let items = [
            TranscriptItem(id: 1, content: .assistant("Earlier reply")),
            TranscriptItem(id: 2, content: .user("Move standup to ten")),
        ]
        #expect(PushToTalk.reply(in: items, after: 1) == nil)
        #expect(PushToTalk.reply(in: items, after: 5) == nil)
    }
}
