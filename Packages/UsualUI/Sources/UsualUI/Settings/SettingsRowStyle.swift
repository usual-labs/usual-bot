import SwiftUI

#if os(macOS)
    /// Settings' rows on the Mac. One with a grey line under its name keeps its switch, menu or
    /// button on the middle of both lines, as System Settings does: the Mac's own form puts it on the
    /// name's line, about 10 pt above the middle. The line sits as close under the name as in the
    /// View rows (`ViewChoice`). A row with only a name is left to the form.
    ///
    /// Switches and menus come through here too: a form lays out a `Toggle` or `Picker` with a
    /// label as labeled content. iPhone centres them already.
    struct SettingsRowStyle: LabeledContentStyle {
        func makeBody(configuration: Configuration) -> some View {
            Group(subviews: configuration.label) { lines in
                if lines.count > 1 {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: Self.lineSpacing) {
                            lines[0]
                            ForEach(lines.dropFirst()) { line in
                                line.font(.subheadline).foregroundStyle(Theme.secondaryInk)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        configuration.content
                            .fixedSize()
                    }
                } else {
                    LabeledContent(configuration).labeledContentStyle(.automatic)
                }
            }
        }

        /// Leaves 7 pt between the name's baseline and the top of the line, as the View rows do. The
        /// form's own leaves 10.
        static let lineSpacing: CGFloat = 1
    }
#endif
