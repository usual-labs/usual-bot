import HermesKit
import SwiftUI

/// Finds a Bot's Always-allow rules, for the chat's What You've Allowed.
struct AllowRules {
    let list: @MainActor (Contact) -> AlwaysAllowList
}

extension EnvironmentValues {
    @Entry var allowRules: AllowRules?
}

/// What a Bot may do without asking: what you allowed for this chat, and its Always-allow rules.
/// A page of the Bot's profile; the chat's menu opens the same in a sheet (`AllowedSheet`).
struct AllowedView: View {
    let list: AlwaysAllowList
    /// The Bot's chat, for what's allowed in it; `nil` shows only the rules.
    var thread: ChatThread? = nil
    let agentName: String
    /// The Mac panel's page title, above the page.
    var top: AnyView? = nil

    var body: some View {
        ProfileForm(top: top) {
            AllowedSections(list: list, thread: thread, agentName: agentName)
        }
        .task(id: list.profile) { await list.refresh() }
    }
}

/// What You've Allowed, from the chat's menu or the line above its message box.
struct AllowedSheet: View {
    let list: AlwaysAllowList
    let thread: ChatThread
    let agentName: String

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm(
            title: Text("What You've Allowed"), action: SheetAction(title: "Done") { dismiss() }
        ) {
            Form { AllowedSections(list: list, thread: thread, agentName: agentName) }
        }
        #if os(macOS)
            .zoomedFrame(width: 460, height: 520)
        #endif
        .task(id: list.profile) { await list.refresh() }
    }
}

/// The two lists, for a profile page or a sheet's form.
private struct AllowedSections: View {
    let list: AlwaysAllowList
    let thread: ChatThread?
    let agentName: String

    @State private var removing: AlwaysAllowList.Rule?
    @State private var isRemoving = false
    @Environment(\.gatewayOnline) private var isOnline

    var body: some View {
        if let thread { inThisChat(thread) }
        Section {
            switch list.phase {
            case .loading:
                ProfileLoading()
            case .failed(let message):
                ProfileFailure(message: message) { await list.refresh() }
                Text(
                    "Hermes keeps them in command_allowlist in \(agentName)'s config.yaml."
                )
                .zoomedFont(.subheadline)
                .foregroundStyle(.secondary)
            case .ready:
                rules
            }
        } header: {
            ProfileSectionHeader("Always Allowed")
        } footer: {
            Text(
                "\(agentName) runs these without asking, in every chat, room and routine. Remove one to make it ask again."
            )
        }
        .confirmationDialog(
            removing.map { Text("Remove “\($0.pattern)”?") } ?? Text("Remove Rule?"),
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            titleVisibility: .visible, presenting: removing
        ) { rule in
            Button("Remove Rule", role: .destructive) { remove(rule) }
            Button("Cancel", role: .cancel) {}
        } message: { rule in
            Text(
                "\(agentName) will ask again before it runs \(rule.isGlob ? Text("commands matching “\(rule.pattern)”") : Text("“\(rule.pattern)”")), in every chat and routine."
            )
        }
    }

    @ViewBuilder private func inThisChat(_ thread: ChatThread) -> some View {
        Section {
            if thread.allowedInChat.isEmpty {
                Text("None yet. Allow in This Chat on a card adds one here.")
                    .foregroundStyle(.secondary)
            }
            ForEach(thread.allowedInChat, id: \.self) { command in
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: command)
                        .scaledFont(size: 13.5, design: .monospaced)
                        .lineLimit(2)
                        .truncationMode(.middle)
                    Text("And commands like it")
                        .zoomedFont(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
            }
            if !thread.allowedInChat.isEmpty, thread.hidesAllowedLine {
                Button("Show Above the Message Box") { thread.showAllowedLine() }
            }
        } header: {
            ProfileSectionHeader("In This Chat")
        } footer: {
            Text(
                "These last until the gateway restarts or the chat is summarised."
            )
        }
    }

    @ViewBuilder private var rules: some View {
        if list.isOldFormat {
            Text(
                "These rules are in an older form. Hermes still uses them: see command_allowlist in config.yaml."
            )
            .foregroundStyle(.secondary)
        } else if list.rules.isEmpty {
            Text("None. Always Allow on a card adds one here.").foregroundStyle(.secondary)
        }
        ForEach(list.rules) { rule in
            #if os(iOS)
                // Remove beside the rule only, so the line under it takes the row's width: kept
                // clear for Remove all the way down, it left one word on a line of its own.
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        pattern(rule)
                        Spacer(minLength: 0)
                        removeButton(rule)
                    }
                    covers(rule)
                }
            #else
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        pattern(rule)
                        covers(rule)
                    }
                    .accessibilityElement(children: .combine)
                    Spacer(minLength: 0)
                    removeButton(rule)
                }
            #endif
        }
        if !isOnline, !list.rules.isEmpty {
            Text("Rules can be removed once the gateway is back.").foregroundStyle(.secondary)
        }
        if let problem = list.problem {
            Text(problem).foregroundStyle(Theme.danger)
        }
    }

    private func pattern(_ rule: AlwaysAllowList.Rule) -> some View {
        Text(verbatim: rule.pattern)
            .scaledFont(size: 13.5, design: .monospaced)
            .lineLimit(3)
    }

    private func covers(_ rule: AlwaysAllowList.Rule) -> some View {
        Text(rule.covers)
            .zoomedFont(.subheadline)
            .foregroundStyle(.secondary)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func removeButton(_ rule: AlwaysAllowList.Rule) -> some View {
        Button("Remove") { removing = rule }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(Theme.danger)
            .disabled(!isOnline || isRemoving)
            .accessibilityLabel(Text("Remove “\(rule.pattern)”"))
            .accessibilityHint(Text("\(agentName) will ask again before running it."))
    }

    private func remove(_ rule: AlwaysAllowList.Rule) {
        removing = nil
        isRemoving = true
        Task {
            _ = await list.remove(rule)
            isRemoving = false
        }
    }
}

#if os(macOS)
    /// View ▸ What You've Allowed… for the chat in front; `nil` where it can't be offered.
    struct ShowAllowedCommand {
        let open: () -> Void
    }

    extension FocusedValues {
        @Entry var showAllowed: ShowAllowedCommand?
    }
#endif
