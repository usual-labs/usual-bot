#if DEBUG
    import Foundation

    extension AppModel {
        /// What the demo shows as notifications (`--demo-notifications`), to answer without opening
        /// the app: Forge's approval, Scribe's question, a message from Atlas, and an approval of
        /// Forge's already settled, which says so instead of answering.
        public func demoNotifications() -> [(contact: Contact, alert: AgentAlert)] {
            guard isDemo else { return [] }
            func contact(_ id: Contact.ID) -> Contact? { contacts.first { $0.id == id } }
            var shown: [(contact: Contact, alert: AgentAlert)] = []
            if let forge = contact("forge"), let approval = threads["forge"]?.approvals.first {
                shown.append(
                    (
                        forge,
                        AgentAlert(
                            id: approval.id, kind: .needsYou, subtitle: nil,
                            preview: String(localized: "Wants to run “\(approval.shortCommand)”"),
                            ask: NotificationAsk(approval))
                    ))
                shown.append(
                    (
                        forge,
                        AgentAlert(
                            id: "demo-settled", kind: .needsYou, subtitle: nil,
                            preview: String(localized: "Wants to run “git push --force”"),
                            ask: .approval(prompt: "demo-settled", allowsOnce: true))
                    ))
            }
            if let scribe = contact("scribe"), let question = threads["scribe"]?.questions.first,
                let ask = NotificationAsk(question)
            {
                shown.append(
                    (
                        scribe,
                        AgentAlert(
                            id: question.id, kind: .needsYou, subtitle: nil,
                            preview: question.questions.first.map { AgentAlert.plain($0.text) } ?? "", ask: ask)
                    ))
            }
            if let atlas = contact("atlas") {
                shown.append(
                    (
                        atlas,
                        AgentAlert(
                            id: "demo-message", kind: .message, subtitle: nil,
                            preview: String(
                                localized: "The staging deploy is green. Want me to start on the release notes?"))
                    ))
            }
            return shown
        }
    }
#endif
