import HermesKit

extension TranscriptItem {
    /// What a Bot did on the way to a reply rather than said: tool steps, its to-do list and
    /// helpers, helpers finishing, and the approvals you answered. Only the Advanced view shows
    /// these (`AppPreferences.advancedViewKey`); messages, Bot-to-Bot talk and routines' output stay,
    /// and so does a background command ending: it can end hours after the reply that started it,
    /// and the bar above the message box said it was running.
    var isToolActivity: Bool {
        switch content {
        case .activity, .progress, .approvals: true
        case .result(_, let detail): HelperReport.parse(detail) != nil
        default: false
        }
    }
}
