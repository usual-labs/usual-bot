import HermesKit
import SwiftUI

/// Simple or Advanced (`AppView`), as two rows with a check: in Settings › General, and once
/// you're in (`YoureInSheet`).
struct ViewChoice: View {
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    var body: some View {
        row(
            advanced: false, title: "Simple",
            detail: "What your Bots say, and what they need from you.")
        row(
            advanced: true, title: "Advanced",
            detail: "Also commands, tool steps, branches, models and tokens.")
    }

    private func row(advanced value: Bool, title: LocalizedStringKey, detail: LocalizedStringKey) -> some View {
        Button {
            advanced = value
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(Theme.ink)
                    Text(detail)
                        .zoomedFont(.caption)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                Image(systemName: "checkmark")
                    .fontWeight(.semibold)
                    .foregroundStyle(Theme.ink)
                    .opacity(advanced == value ? 1 : 0)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(advanced == value ? .isSelected : [])
    }
}
