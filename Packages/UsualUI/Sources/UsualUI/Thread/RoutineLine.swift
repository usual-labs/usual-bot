import HermesKit
import SwiftUI

/// A routine's output, posted in its Bot's chat: a message from the Bot with the routine's name
/// over it. It used to be a folded line like a background command's, and a morning brief or a
/// list to act on went unread for days behind it. A long one shows its start with Show All; one
/// with nothing in it is only its line. Settings › General can fold them back
/// (`AppPreferences.showRoutineResultsKey`) for a Bot whose routines are noise.
struct RoutineLine: View {
    let item: TranscriptItem
    let name: String
    let output: String
    let agentName: String
    @AppStorage(AppPreferences.showRoutineResultsKey) private var showsInFull = true
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.tablesMatchBubbles) private var matchesBubbles
    #if DEBUG
        /// Tests: where the opened output's bubble lands. The app never sets it.
        @Environment(\.routineOutputFrame) private var recordOutput
    #endif

    private var label: String { TranscriptItem.Content.routineLabel(name) }

    var body: some View {
        if !showsInFull {
            FoldedRow(symbol: "clock", opens: !output.isEmpty, railsRows: false) {
                Text(label).lineLimit(1)
            } rows: {
                // Same bubble as any other reply, so the output takes a reply's width.
                AgentBubble {
                    ReportPeek(
                        text: output, style: .markdown, inset: 0,
                        fillsWidth: !ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles))
                }
                #if DEBUG
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named("chat"))
                    } action: {
                        recordOutput?($0)
                    }
                    .onDisappear { recordOutput?(.zero) }
                #endif
            }
        } else if output.isEmpty {
            FoldedRow(symbol: "clock", opens: false) {
                Text(label).lineLimit(1)
            } rows: {
                EmptyView()
            }
        } else {
            MessageRow(item: item, text: output, author: label, agentName: agentName, isMine: false, readsAloud: true) {
                VStack(alignment: .leading, spacing: 6) {
                    Label {
                        Text(label).lineLimit(2)
                    } icon: {
                        Image(systemName: "clock")
                    }
                    .scaledFont(size: 12.5, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    AgentBubble { ReportPeek(text: output, style: .markdown, inset: 0) }
                }
            }
        }
    }
}

#if DEBUG
    extension EnvironmentValues {
        /// Tests only: where a folded routine's opened output lands. The app never sets it.
        @Entry var routineOutputFrame: (@MainActor (CGRect) -> Void)? = nil
    }
#endif
