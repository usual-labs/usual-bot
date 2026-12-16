import HermesKit

extension TranscriptItem {
    /// What a Bot did on the way to a reply rather than said: tool steps, its to-do list and
    /// helpers, the approvals you answered, and Hermes's notices that a background command or
    /// helpers finished. Only the Advanced view shows these (`AppPreferences.advancedViewKey`);
    /// messages, Bot-to-Bot talk and routines' output stay. A command's notice holds the command
    /// and its raw output. Hermes starts a turn with it, so the Bot's reply says what happened.
    var isToolActivity: Bool {
        switch content {
        case .activity, .progress, .approvals: true
        // Every outcome, and a notice in a shape `ProcessReport` doesn't read, too.
        case .result(_, let detail): detail.hasPrefix("Background process ") || HelperReport.parse(detail) != nil
        default: false
        }
    }
}
