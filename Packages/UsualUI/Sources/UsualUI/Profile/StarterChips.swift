import SwiftUI

/// The six "What should it help with?" chips, wrapping onto as many rows as they need. VoiceOver
/// reads each as a button, selected or not.
struct StarterChips: View {
    let selected: BotStarter?
    let pick: (BotStarter) -> Void
    var centered = false

    var body: some View {
        ChipFlow(spacing: 8, centered: centered) {
            ForEach(BotStarter.allCases) { starter in
                let isOn = starter == selected
                Button(starter.title) { pick(starter) }
                    .buttonStyle(StarterChipStyle(isOn: isOn))
                    .accessibilityAddTraits(isOn ? .isSelected : [])
            }
        }
    }
}

/// A chip: ink when it's the one picked, else the pane's colour with a hairline.
struct StarterChipStyle: ButtonStyle {
    let isOn: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaledFont(size: 15)
            .lineLimit(1)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .foregroundStyle(isOn ? Theme.primaryInk : Theme.ink)
            .background(isOn ? Theme.primary : Theme.pane, in: Capsule())
            .overlay(Capsule().strokeBorder(isOn ? Theme.primary : Theme.border))
            .opacity(configuration.isPressed ? 0.7 : 1)
            .contentShape(Capsule())
            .clickable()
    }
}

/// Lays its children out in rows, left to right, starting a row when the next one doesn't fit.
struct ChipFlow: Layout {
    var spacing: CGFloat = 8
    var centered = false

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(for: subviews, width: proposal.width ?? .infinity)
        let width = rows.map(\.width).max() ?? 0
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(for: subviews, width: bounds.width) {
            var x = centered ? bounds.minX + (bounds.width - row.width) / 2 : bounds.minX
            for index in row.items {
                let size = subviews[index].sizeThatFits(.unspecified)
                let fitted = ProposedViewSize(width: min(size.width, bounds.width), height: nil)
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: fitted)
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var items: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func rows(for subviews: Subviews, width: CGFloat) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(.unspecified)
            let needed = row.items.isEmpty ? size.width : row.width + spacing + size.width
            if !row.items.isEmpty, needed > width {
                rows.append(row)
                row = Row()
            }
            row.width = row.items.isEmpty ? size.width : row.width + spacing + size.width
            row.height = max(row.height, size.height)
            row.items.append(index)
        }
        if !row.items.isEmpty { rows.append(row) }
        return rows
    }
}
