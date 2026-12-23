import Testing

@testable import UsualUI

struct RestartWordsTests {
    /// Failing reports are said to finish an update only when one waits for the restart.
    @Test func failingReportsBlameAnUpdateOnlyWhenOneWaits() {
        #expect(
            RestartWords.owed(away: true, updateWaits: true, fresh: false, canRestart: true)
                == "Notifications think you're away. Restart Hermes to finish the plugin update.")
        let failing = RestartWords.owed(away: true, updateWaits: false, fresh: false, canRestart: true)
        #expect(failing == "Notifications think you're away: the plugin keeps failing. Restarting Hermes may fix it.")
        #expect(!failing.contains("update"))
        #expect(
            RestartWords.owed(away: false, updateWaits: true, fresh: true, canRestart: false)
                == "Installed. Restart Hermes where it runs to finish.")
    }

    /// The link route didn't answer, so each Bot got a copy: said once, after the install's line.
    @Test func botsGivenCopiesAreToldSo() {
        #expect(
            RestartWords.owed(away: false, updateWaits: true, fresh: false, copies: true, canRestart: true)
                == "Updated. Restart Hermes to finish. Each Bot has its own copy, not a link to the main Bot's.")
        #expect(
            !RestartWords.owed(away: false, updateWaits: true, fresh: true, copies: false, canRestart: true)
                .contains("copy"))
    }

    @Test func theConfirmSaysHowManyRepliesStop() {
        #expect(RestartWords.confirm(running: 0) == "Bots stop answering for a moment while Hermes restarts.")
        #expect(
            RestartWords.confirm(running: 2)
                == "This stops 2 replies still running. Bots stop answering for a moment while Hermes restarts.")
        #expect(RestartWords.confirm(running: 1).hasPrefix("This stops 1 reply still running."))
        #expect(RestartWords.confirm(running: nil).hasPrefix("Replies still running stop"))
    }
}
