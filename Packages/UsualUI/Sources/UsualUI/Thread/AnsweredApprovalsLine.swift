import HermesKit
import SwiftUI

/// The approvals you answered in a turn, folded into one quiet line ("Allowed 3 commands ·
/// Denied 1") that opens to show each command with its answer. The cards themselves go once
/// answered; this keeps what you decided without a line for each.
struct AnsweredApprovalsLine: View {
    let answers: [AnsweredApproval]

    var body: some View {
        FoldedRow(symbol: symbol) {
            Text(AnsweredApproval.summary(of: answers))
        } rows: {
            ForEach(Array(answers.enumerated()), id: \.offset) { _, answer in
                AnsweredApprovalRow(answer: answer)
            }
        }
    }

    /// A shield, crossed out when every answer was no.
    private var symbol: String {
        answers.allSatisfy { $0.choice == .deny } ? "xmark.shield" : "checkmark.shield"
    }
}

private struct AnsweredApprovalRow: View {
    let answer: AnsweredApproval

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(answer.answer)
                .foregroundStyle(answer.choice == .deny ? Theme.danger : Theme.secondaryInk)
                .lineLimit(1)
                .zoomedFrame(width: 118, alignment: .leading)
            VStack(alignment: .leading, spacing: 1) {
                if let asker = answer.asker {
                    Text(asker).foregroundStyle(Theme.secondaryInk).lineLimit(1)
                }
                if let label = answer.subjectLabel {
                    Text(label).foregroundStyle(Theme.secondaryInk).lineLimit(1)
                }
                Text(verbatim: answer.command)
                    .scaledFont(size: 12.5, design: .monospaced)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                    .truncationMode(.middle)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scaledFont(size: 12.5)
        .accessibilityElement(children: .combine)
    }
}
