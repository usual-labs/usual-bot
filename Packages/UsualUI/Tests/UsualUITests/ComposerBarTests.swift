import Testing

@testable import UsualUI

struct ComposerBarTests {
    /// iPhone: what waits on you first, then the connection, paused, running work, and notices.
    @Test func thePhoneShowsWhatWaitsOnYouFirst() {
        let bars: [ComposerBar] = [
            .allowed, .planLimit, .sideQuestion("a", answered: false), .goal, .queue, .backgroundTasks,
            .paused, .connection, .sideQuestion("b", answered: true), .branches, .processes, .computerAsk,
            .stopFailed,
        ]
        #expect(
            ComposerBar.ordered(bars, onPhone: true) == [
                .computerAsk, .stopFailed, .sideQuestion("b", answered: true), .connection, .paused, .queue,
                .backgroundTasks, .goal, .processes, .branches, .sideQuestion("a", answered: false), .planLimit,
                .allowed,
            ])
    }

    /// The demo's Ops: the queue leads, and four more wait behind "+4".
    @Test func opsLeadsWithItsQueue() {
        let ops: [ComposerBar] = [.planLimit, .goal, .backgroundTasks, .queue, .allowed]
        let ordered = ComposerBar.ordered(ops, onPhone: true)
        #expect(ordered.first == .queue)
        #expect(ordered.count - 1 == 4)
    }

    /// The Mac keeps the stack in the order it always had, side questions in theirs.
    @Test func theMacKeepsItsOrder() {
        let bars: [ComposerBar] = [
            .allowed, .queue, .sideQuestion("b", answered: true), .sideQuestion("a", answered: false), .processes,
            .backgroundTasks, .goal, .planLimit, .paused, .connection, .branches, .stopFailed,
        ]
        #expect(
            ComposerBar.ordered(bars, onPhone: false) == [
                .connection, .paused, .planLimit, .goal, .backgroundTasks, .processes, .branches,
                .sideQuestion("b", answered: true), .sideQuestion("a", answered: false), .queue, .stopFailed,
                .allowed,
            ])
    }
}
