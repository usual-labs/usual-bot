import HermesKit
import SwiftUI

/// What can sit above a chat's message box. On iPhone they fold into one strip (`BarStrip`): the
/// first by `rank` shows in full, and "+N" shows the rest. Five stacked bars left a phone a few
/// lines of chat. The Mac's window is taller, so it keeps them stacked in the order they had.
enum ComposerBar: Hashable {
    /// The Bot's reply asks you to its computer (`ComputerAskCard`).
    case computerAsk
    case connection
    case paused
    /// Stop didn't reach Hermes (`StopFailedBar`).
    case stopFailed
    case queue
    /// `/bg` tasks, working on the side.
    case backgroundTasks
    case goal
    /// Commands the Bot left running (`ProcessesBar`).
    case processes
    /// The git branches the chat and its helpers work in (`BranchesBar`).
    case branches
    /// A side question: once it has an answer (or failed) it waits for you to read it.
    case sideQuestion(SideQuestion.ID, answered: Bool)
    case planLimit
    case allowed

    /// Where it goes. iPhone: something waiting on you, then the connection, paused, running work,
    /// and last the notices. Mac: the order the stack has always had.
    func rank(onPhone: Bool) -> Int {
        if onPhone {
            switch self {
            case .computerAsk: 0
            case .stopFailed: 1
            case .sideQuestion(_, answered: true): 2
            case .connection: 3
            case .paused: 4
            case .queue: 5
            case .backgroundTasks: 6
            case .goal: 7
            case .processes: 8
            case .branches: 9
            case .sideQuestion(_, answered: false): 10
            case .planLimit: 11
            case .allowed: 12
            }
        } else {
            switch self {
            case .computerAsk: 0
            case .connection: 1
            case .paused: 2
            case .planLimit: 3
            case .goal: 4
            case .backgroundTasks: 5
            case .processes: 6
            case .branches: 7
            case .sideQuestion: 8
            case .queue: 9
            // Beside the Stop button it's about.
            case .stopFailed: 10
            case .allowed: 11
            }
        }
    }

    /// Commands the Bot left running have a bar only in the Advanced view. The Simple view says so
    /// under the chat's name (`NameLine`), and Stop is on the Bot's profile (`RunningSection`).
    static func showsProcesses(running: Bool, advanced: Bool) -> Bool {
        running && advanced
    }

    /// `bars` in their order, side questions keeping theirs among themselves.
    static func ordered(_ bars: [ComposerBar], onPhone: Bool) -> [ComposerBar] {
        bars.enumerated()
            .sorted { ($0.element.rank(onPhone: onPhone), $0.offset) < ($1.element.rank(onPhone: onPhone), $1.offset) }
            .map(\.element)
    }

    static var onPhone: Bool {
        #if os(iOS)
            true
        #else
            false
        #endif
    }
}

/// iPhone: the bars above the message box as one strip. The first shows as it would alone, each
/// keeping its own actions and ✕; "+N" beside it shows the rest above it, the next most important
/// nearest, and scrolls them past a few. One bar alone looks as it always did.
struct BarStrip<Bar: View>: View {
    let bars: [ComposerBar]
    @Binding var isOpen: Bool
    @ViewBuilder let bar: (ComposerBar) -> Bar
    /// About three bars before the list scrolls.
    @ScaledSize(relativeTo: .body) private var listHeight: CGFloat = 200
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if let first = bars.first {
            VStack(spacing: 6) {
                if isOpen, bars.count > 1 {
                    ScrollView {
                        VStack(spacing: 6) {
                            ForEach(Array(bars.dropFirst().reversed()), id: \.self) { bar($0) }
                        }
                    }
                    .thinScroller()
                    .scrollBounceBehavior(.basedOnSize)
                    .defaultScrollAnchor(.bottom)
                    .frame(maxHeight: listHeight)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                }
                HStack(alignment: .top, spacing: 6) {
                    bar(first)
                    if bars.count > 1 { moreButton(count: bars.count - 1) }
                }
            }
            .padding(.bottom, 6)
        }
    }

    private func moreButton(count: Int) -> some View {
        Button {
            withAnimation(.smooth(duration: 0.25)) { isOpen.toggle() }
        } label: {
            Group {
                if isOpen {
                    Image(systemName: "chevron.down").zoomedFont(size: 12, weight: .semibold)
                } else {
                    Text(verbatim: "+\(count)").scaledFont(size: 13, weight: .semibold).monospacedDigit()
                }
            }
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 10)
            .zoomedFrame(minWidth: 44, minHeight: 34)
            .contentShape(Capsule())
        }
        .buttonStyle(.clickable)
        .glassEffect(.regular.interactive(), in: Capsule())
        .macTip(isOpen ? "Show fewer" : "Show \(count) more", hint: false)
        .accessibilityLabel(isOpen ? Text("Show fewer") : Text("Show \(count) more"))
        .accessibilityHint(Text("Bars above the message box"))
    }
}

extension View {
    /// Mac: a solid card over the message box. iPhone keeps the glass it already draws.
    @ViewBuilder func composerOverBox(cornerRadius: CGFloat = 12) -> some View {
        #if os(macOS)
            background(Theme.surface, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .strokeBorder(Theme.border, lineWidth: 1)
                        .allowsHitTesting(false)
                }
        #else
            self
        #endif
    }
}
