import HermesKit
import SwiftUI

/// The git branches a chat and its helpers work in, above the message box once there's more than
/// one (Hermes 1.0). A tap lists each branch, its repo and who works there. The folders are on the
/// Hermes machine, so a branch's name can be copied but its folder can't be opened.
struct BranchesBar: View {
    let branches: [ChatBranch]
    @State private var isOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: toggle) { line }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, toggle)
                .accessibilityLabel(Text(Self.summary(branches.count)))
                .accessibilityValue(Text(isOpen ? "Details shown" : "Details hidden"))
                .accessibilityHint(Text("Shows each branch and who works on it"))
                .zoomedFrame(minHeight: 34)
            if isOpen {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(branches) { branch in
                        Divider().padding(.trailing, 6)
                        BranchRow(branch: branch)
                    }
                }
                .padding(.bottom, 8)
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        #if os(macOS)
            .composerOverBox()
        #else
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 17, style: .continuous))
        #endif
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Branches"))
    }

    nonisolated static func summary(_ count: Int) -> String {
        String(localized: "\(count) branches")
    }

    /// Who works in it: the chat itself, or each helper by what it was asked.
    nonisolated static func workers(_ branch: ChatBranch) -> String {
        let names = branch.workers.map { worker in
            worker.isChat ? String(localized: "This chat") : worker.goal ?? String(localized: "A helper")
        }
        return names.isEmpty ? String(localized: "This chat") : names.joined(separator: ", ")
    }

    private func toggle() {
        withAnimation(.smooth(duration: 0.2)) { isOpen.toggle() }
    }

    private var line: some View {
        HStack(spacing: 8) {
            Image(systemName: "arrow.triangle.branch")
                .zoomedFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(width: 16)
                .accessibilityHidden(true)
            Text(Self.summary(branches.count))
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
            Spacer(minLength: 0)
            Image(systemName: "chevron.up")
                .zoomedFont(size: 9, weight: .bold)
                .foregroundStyle(.tertiary)
                .rotationEffect(.degrees(isOpen ? 180 : 0))
        }
        .contentShape(Rectangle())
    }
}

/// One checkout: its branch, its repo and who works there, and Copy Branch Name.
private struct BranchRow: View {
    let branch: ChatBranch
    @State private var copied = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(branch.branch ?? String(localized: "Detached"))
                    .scaledFont(size: 12.5, design: branch.branch == nil ? .default : .monospaced)
                    .foregroundStyle(branch.branch == nil ? Theme.secondaryInk : Theme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(verbatim: "\(branch.repoName) · \(BranchesBar.workers(branch))")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(2)
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 0)
            if let name = branch.branch {
                Button(copied ? LocalizedStringKey("Copied") : "Copy Branch Name") {
                    Clipboard.copy(name)
                    copied = true
                }
                .buttonStyle(.clickable(.borderless))
                .scaledFont(size: 12, weight: .semibold)
                .fixedSize()
                .accessibilityHint(Text("Copies the branch name, to check it out on another computer."))
                .accessibilityLabel(Text("Copy \(name)"))
            }
        }
        .padding(.vertical, 8)
        .padding(.trailing, 6)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}
