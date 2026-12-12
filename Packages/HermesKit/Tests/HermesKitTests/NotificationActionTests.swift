import Foundation
import Testing

@testable import HermesKit

/// Answering from a notification: what each action means, and that it answers only what the chat
/// shows, as if answered there.
@MainActor
struct NotificationActionTests {
    /// Generous: these check what gets answered, not how fast. The whole suite shares the main
    /// actor, and a 5 s limit ran out while it was busy with other tests.
    private static let limit: Duration = .seconds(60)

    @Test func eachActionNeedsWhatItAnswers() {
        let approval: [AnyHashable: Any] = ["prompt": "p1", "ask": "approval", "allows_once": true]
        #expect(NotificationResponse(action: "allow", text: nil, info: approval) == .approve(prompt: "p1", .once))
        #expect(NotificationResponse(action: "deny", text: nil, info: approval) == .approve(prompt: "p1", .deny))
        let question: [AnyHashable: Any] = ["prompt": "p2", "ask": "question", "choices": ["Red", "Green"]]
        #expect(
            NotificationResponse(action: "choice.1", text: nil, info: question)
                == .pick(prompt: "p2", index: 1, shown: "Green"))
        #expect(
            NotificationResponse(action: "answer", text: " Blue ", info: question) == .answer(prompt: "p2", " Blue "))
        #expect(NotificationResponse(action: "reply", text: "Thanks", info: [:]) == .reply("Thanks"))
        // A push from an older plugin says no `ask`: Allow can't be anything.
        #expect(NotificationResponse(action: "allow", text: nil, info: ["prompt": "p1"]) == nil)
        // Allow on a question, an empty answer, an unknown action.
        #expect(NotificationResponse(action: "allow", text: nil, info: question) == nil)
        #expect(NotificationResponse(action: "answer", text: "  ", info: question) == nil)
        #expect(NotificationResponse(action: "later", text: nil, info: question) == nil)
    }

    @Test func choicesShowAsButtonsOnlyWhenTheyFit() {
        #expect(NotificationActions.buttons(for: ["A", "B"], allowsMultiple: false) == ["A", "B"])
        #expect(NotificationActions.buttons(for: ["A", "B"], allowsMultiple: true).isEmpty)
        #expect(NotificationActions.buttons(for: ["A", "B", "C", "D", "E"], allowsMultiple: false).isEmpty)
        #expect(NotificationActions.title(String(repeating: "a", count: 50)).count == 40)
        #expect(NotificationActions.title("Two\nlines") == "Two lines")
        // The same choices make the same category, and the extension spells it the same way.
        let category = NotificationActions.questionCategory(choices: ["A", "B"])
        #expect(category == NotificationActions.questionCategory(choices: ["A", "B"]))
        #expect(category != NotificationActions.questionCategory(choices: ["B", "A"]))
        #expect(category.hasPrefix("usualbot.question."))
        #expect(NotificationActions.questionCategory(choices: []) == "usualbot.question")
    }

    @Test func aChoiceThatChangedIsntAnswered() {
        #expect(NotificationActions.choice(at: 1, of: ["A", "B"], shown: "B") == "B")
        #expect(NotificationActions.choice(at: 1, of: ["A", "C"], shown: "B") == nil)
        #expect(NotificationActions.choice(at: 2, of: ["A", "B"], shown: nil) == nil)
    }

    @Test func anApprovalAlertCarriesWhatItCanAnswer() throws {
        let model = AppModel.demo()
        let alerts = model.demoNotifications()
        #expect(alerts.map(\.contact.id) == ["forge", "forge", "scribe", "atlas"])
        #expect(alerts[0].alert.ask == .approval(prompt: "demo-approval", allowsOnce: true))
        #expect(
            alerts[2].alert.ask
                == .question(
                    prompt: "demo-question",
                    choices: ["Search that keeps up", "Find anything in your docs", "Something else"]))
        #expect(alerts[3].alert.ask == nil)
    }

    @Test func allowingFromTheNotificationAnswersInTheChat() async throws {
        let model = AppModel.demo()
        let forge = try #require(model.contacts.first { $0.id == "forge" })
        let thread = model.thread(for: forge)
        let approval = try #require(thread.approvals.first { $0.id == "demo-approval" })
        let outcome = await model.answer(
            .approve(prompt: "demo-approval", .once), in: "forge", on: "demo-work", within: Self.limit)
        #expect(outcome == .done)
        // Only that card went; the folder card behind it still waits.
        #expect(!thread.approvals.contains { $0.id == "demo-approval" })
        #expect(thread.approvals.map(\.id) == ["demo-folder"])
        // The chat's approvals line says so, as when allowed there.
        guard case .approvals(let answers) = thread.state.items.last?.content else {
            Issue.record("No approvals line")
            return
        }
        #expect(answers.last == AnsweredApproval(command: approval.shortCommand, choice: .once))
    }

    @Test func aRequestTheChatDoesntShowIsSettled() async {
        let model = AppModel.demo()
        let outcome = await model.answer(
            .approve(prompt: "demo-settled", .once), in: "forge", on: "demo-work", within: Self.limit)
        #expect(outcome == .settled)
        // Forge's own approvals are still waiting.
        #expect(model.threads["forge"]?.approvals.contains { $0.id == "demo-approval" } == true)
        #expect(model.threads["forge"]?.approvals.count == 2)
    }

    @Test func aChoiceAnswersTheQuestion() async throws {
        let model = AppModel.demo()
        let outcome = await model.answer(
            .pick(prompt: "demo-question", index: 1, shown: "Find anything in your docs"), in: "scribe",
            on: "demo-work", within: Self.limit)
        #expect(outcome == .done)
        #expect(model.threads["scribe"]?.questions.isEmpty == true)
    }

    @Test func anotherGatewaysNotificationIsntAnsweredHere() async {
        let model = AppModel.demo()
        let outcome = await model.answer(
            .approve(prompt: "demo-approval", .deny), in: "forge", on: "demo-home", within: Self.limit)
        guard case .failed = outcome else {
            Issue.record("Answered on a gateway that isn't open: \(outcome)")
            return
        }
        #expect(model.threads["forge"]?.approvals.contains { $0.id == "demo-approval" } == true)
        #expect(model.threads["forge"]?.approvals.count == 2)
    }
}
