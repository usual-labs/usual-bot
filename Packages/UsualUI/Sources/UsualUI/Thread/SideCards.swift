import HermesKit
import SwiftUI

/// A side question (`/btw`) and its answer, above the message box: the agent keeps working and
/// the answer stays out of the conversation. The ✕ dismisses it.
///
/// At the accessibility sizes (iPhone) it stacks: the label and ✕ on a line, the question and the
/// answer under them, whole. In a row the label and the question each got a word or less a line
/// ("Side / questi / on"). Given `room` it's no taller than that, and what scrolls inside shows
/// whole lines (`viewport`), so the card's edge never cuts one.
struct SideQuestionCard: View {
    let question: SideQuestion
    /// The most the card may take at the accessibility sizes (`Composer`'s cap). Without it, as
    /// before the chat's height is measured, its answer scrolls past 220 pt as in a row.
    var room: CGFloat? = nil
    let dismiss: () -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var heights = Heights()

    /// Measured as laid out: the label's line, the question, and one line of each kind of text.
    struct Heights: Equatable {
        var header: CGFloat = 0
        var question: CGFloat = 0
        var questionLine: CGFloat = 0
        var answerLine: CGFloat = 0
    }

    var body: some View {
        if dynamicTypeSize.isAccessibilitySize { stacked } else { row }
    }

    private var row: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Side question")
                    .scaledFont(size: 12, weight: .semibold)
                    .foregroundStyle(Theme.secondaryInk)
                Text(question.question)
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1, accessibility: 3)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
                Button(action: dismiss) {
                    Image(systemName: "xmark")
                        .zoomedFont(size: 10, weight: .semibold)
                        .zoomedFrame(width: 22, height: 22)
                        .contentShape(Rectangle())
                        .touchTarget(width: 22, height: 22)
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(.secondary)
                .accessibilityLabel(Text("Dismiss the side question"))
                .tip("Dismiss", hint: false)
            }
            switch question.answer {
            case .waiting:
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Thinking on the side…")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                }
            case .answered(let text):
                ScrollView {
                    MarkdownView(text)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .thinScroller()
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 220)
                .fixedSize(horizontal: false, vertical: true)
            case .failed(let message):
                Text("Couldn't answer: \(message)")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        // It floats over the transcript, above the message box.
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private var stacked: some View {
        VStack(alignment: .leading, spacing: Self.gap) {
            HStack(alignment: .top, spacing: 8) {
                Text("Side question")
                    .scaledFont(size: 12, weight: .semibold)
                    .foregroundStyle(Theme.secondaryInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(action: dismiss) {
                    // As big as the label beside it, and never under a finger's width.
                    Image(systemName: "xmark")
                        .scaledFont(size: 12, weight: .semibold)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(.secondary)
                .accessibilityLabel(Text("Dismiss the side question"))
                // Read after the question and its answer, not between the label and the question
                // it names, though it sits on the label's line.
                .accessibilitySortPriority(-1)
            }
            .onGeometryChange(for: CGFloat.self, of: \.size.height) { heights.header = $0 }
            ScrollView {
                VStack(alignment: .leading, spacing: Self.gap) {
                    Text(question.question)
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .onGeometryChange(for: CGFloat.self, of: \.size.height) { heights.question = $0 }
                    answer
                }
            }
            .thinScroller()
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: viewport)
            .fixedSize(horizontal: false, vertical: true)
        }
        // One line of the question's text and of the answer's, which `viewport` counts in.
        .background {
            ZStack {
                Text(verbatim: "X").scaledFont(size: 12)
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { heights.questionLine = $0 }
                answerLine
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { heights.answerLine = $0 }
            }
            .fixedSize()
            .hidden()
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .padding(.vertical, Self.verticalPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private var answer: some View {
        switch question.answer {
        case .waiting:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("Thinking on the side…")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
            }
        case .answered(let text):
            MarkdownView(text)
                .frame(maxWidth: .infinity, alignment: .leading)
        case .failed(let message):
            Text("Couldn't answer: \(message)")
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// A line set as the answer's are: a reply's text, or the card's own.
    @ViewBuilder private var answerLine: some View {
        if case .answered = question.answer {
            Text(verbatim: "X").messageFont()
        } else {
            Text(verbatim: "X").scaledFont(size: 13)
        }
    }

    private static let gap: CGFloat = 8
    private static let verticalPadding: CGFloat = 10

    /// The tallest the scrolling part may be within `room`: the question, then as many of the
    /// answer's lines as fit whole. A part shorter than that is its own height.
    ///
    /// The whole lines assume the answer's lines are one height. They are for plain paragraphs,
    /// whose gaps the count leaves to the last line; a heading, code block, table or picture
    /// throws it off, and then the edge may cut a line, as the row's 220 pt always could. It's
    /// still no taller than `room`, but for the one line it always shows. And it's exact only scrolled to the top: scrolled, the lines
    /// start wherever the scroll stopped.
    ///
    /// Until the card has measured itself it takes the label's line as the ✕'s 44 pt and keeps
    /// to the rest of `room`, so it's never shown uncapped.
    private var viewport: CGFloat {
        guard let room else { return Self.rowCap }
        let rest = room - 2 * Self.verticalPadding - max(heights.header, 44) - Self.gap
        guard heights.questionLine > 0 else { return max(0, rest) }
        let answered = if case .answered = question.answer { true } else { false }
        return Self.viewport(
            room: rest, question: heights.question, questionLine: heights.questionLine,
            answerLine: question.answer == .waiting || heights.answerLine == 0 ? nil : heights.answerLine,
            answerSpacing: answered ? Theme.messageLineSpacing : 0, gap: Self.gap)
    }

    /// The row's cap on the answer.
    private static let rowCap: CGFloat = 220

    /// `room` for the scrolling part, which holds the question (`question` tall, in lines
    /// `questionLine` apart), `gap`, then the answer, in lines `answerLine` tall and
    /// `answerSpacing` apart. At least one line is shown, whatever the room.
    nonisolated static func viewport(
        room: CGFloat, question: CGFloat, questionLine: CGFloat, answerLine: CGFloat?, answerSpacing: CGFloat,
        gap: CGFloat
    ) -> CGFloat {
        guard room < question + gap + (answerLine ?? 0) else {
            guard let answerLine else { return max(room, question) }
            // n lines take n × line + (n − 1) × spacing.
            let lines = ((room - question - gap + answerSpacing) / (answerLine + answerSpacing)).rounded(.down)
            return question + gap + lines * (answerLine + answerSpacing) - answerSpacing
        }
        // Not one of the answer's lines fits under the question: the question's lines that fit.
        let lines = max(1, min((room / questionLine).rounded(.down), (question / questionLine).rounded()))
        return lines * questionLine
    }
}

/// The background tasks (`/bg`) still running, as one bar above the message box: the task when
/// there's one, a count and their names when there are more. Each answer joins the chat.
struct BackgroundTasksBar: View {
    let tasks: [HermesKit.BackgroundTask]

    var body: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(summary)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1, accessibility: 3)
                .truncationMode(.tail)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .zoomedFrame(minHeight: 34)
        .glassEffect(.regular, in: Capsule())
        .tip(tasks.map(\.task).joined(separator: "\n"))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(summary))
    }

    private var summary: String {
        let names = tasks.map(\.task)
        guard names.count > 1 else { return String(localized: "Working in the background: \(names.first ?? "")") }
        return String(localized: "\(names.count) tasks working in the background: \(names.joined(separator: " · "))")
    }
}
