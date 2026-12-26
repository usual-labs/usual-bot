import HermesKit
import SwiftUI

/// The room's `/` menu: every member's switched-on skills, named with the members that have them.
/// A room message is text to its members, so a picked skill goes into your words as `/name` for
/// them to use; commands, which run on one agent's own chat, aren't offered here.
@MainActor
enum RoomSkills {
    static func commands(_ lists: [(member: Contact, list: SkillList)]) -> [SlashCommand] {
        var owners: [String: [String]] = [:]
        var descriptions: [String: String] = [:]
        var order: [String] = []
        for (member, list) in lists {
            for skill in list.skills where skill.enabled {
                if owners[skill.name] == nil { order.append(skill.name) }
                owners[skill.name, default: []].append(member.name)
                descriptions[skill.name] = descriptions[skill.name] ?? skill.description
            }
        }
        return order.map { name in
            let who = owners[name, default: []].joined(separator: ", ")
            let description = descriptions[name].map { $0.isEmpty ? who : "\(who) · \($0)" } ?? who
            return SlashCommand(name: "/" + name, description: description, kind: .skill)
        }
    }
}

/// Who's in the room and which model each answers with, beside the conversation. Members answer
/// with their agent's default model; it changes from the agent's own chat (Make Default). A grouped
/// form on the Mac and iPhone alike, as a Bot's profile is, so the two panels look the same.
struct RoomPanel: View {
    let room: Contact
    let members: [Contact]
    /// The room itself, for who leads it and who answers.
    let thread: RoomThread
    /// What each member runs on, for a Bot whose profile names no model.
    var planLimits: PlanLimitOverview? = nil
    /// Bots hidden from the sidebar: they answer here, but their chats don't open until shown again.
    var hidden: Set<Contact.ID> = []
    /// Every Bot on this gateway, hidden ones included, for Change Members.
    var everyone: [Contact] = []
    /// The room's Find, for the Mac panel's •••.
    let finder: ChatFinder

    @Environment(\.roomEditing) private var editing
    @Environment(\.botDirectory) private var directory
    @State private var edit: RoomEdit?
    @State private var showsSettings = false
    @State private var changesMembers = false
    #if os(macOS)
        /// Closed, the Mac's panel stays built (`sidePanel`'s `keepsBuilt`).
        @Environment(\.sidePanelShown) private var shown
    #endif

    var body: some View {
        ProfileForm(top: nil) {
            Section {
            } header: {
                header
                    .textCase(nil)
                    #if os(macOS)
                        // Under the panel's close button, as a Bot's profile starts.
                        .padding(.top, 8)
                        .padding(.bottom, 6)
                    #endif
            }
            Section {
                ForEach(members) { row($0) }
            } footer: {
                Text(
                    "Each Bot uses its default model. To change it, open its chat and choose Make Default."
                )
            }
            whoAnswers
            ChatAlertsSection(contact: room)
            if let editing { actions(editing) }
        }
        #if os(iOS)
            // A page pushed from the room, like a Bot's profile.
            .navigationBarTitleDisplayMode(.inline)
        #endif
        .roomEditor($edit)
        .sheet(isPresented: $showsSettings) {
            if let settings = thread.settings, let editing {
                RoomSettingsSheet(
                    current: settings, modes: thread.routingModes, members: leadChoices,
                    unavailable: editing.unavailable
                ) { try await editing.saveSettings(room, $0) }
            }
        }
        .sheet(isPresented: $changesMembers) {
            if let editing {
                RoomMembersSheet(
                    agents: seatable, current: members.map(\.id),
                    others: max(thread.state.members.count - members.count, 0),
                    lead: thread.leadID.flatMap(contact(of:))?.id, locked: thread.membersLocked
                ) { try await editing.updateMembers(room, $0) }
            }
        }
        #if os(macOS)
            .overlay(alignment: .topTrailing) {
                SidePanelMenu { RoomMoreItems(chat: room.id, finder: finder, isReady: thread.phase == .ready) }
            }
            // Kept built while closed: what was under way goes with the close, or another room.
            .onChange(of: shown) { if !shown { putAway() } }
            .onChange(of: room.id) { putAway() }
        #endif
    }

    #if os(macOS)
        private func putAway() {
            edit = nil
            showsSettings = false
            changesMembers = false
        }
    #endif

    /// The room's picture, name, size and purpose, centred.
    private var header: some View {
        VStack(spacing: 6) {
            RoomAvatar(members: members, size: 72)
            Text(room.name)
                .scaledFont(size: 20, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text("^[\(members.count) Bot](inflect: true)")
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
            if let purpose = thread.settings?.purpose, !purpose.isEmpty {
                Text(purpose)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
                    .accessibilityLabel(Text("Purpose: \(purpose)"))
            }
        }
        .frame(maxWidth: .infinity)
    }

    /// Who answers a message that names nobody, and what the room keeps in mind.
    @ViewBuilder private var whoAnswers: some View {
        if let settings = thread.settings, !thread.routingModes.isEmpty {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Text(settings.whoAnswers(lead: thread.leadID.map(name)))
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(Theme.ink)
                    Text(settings.routing.explanation)
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                if !settings.notes.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Notes")
                            .scaledFont(size: 12, weight: .medium)
                            .foregroundStyle(Theme.secondaryInk)
                        Text(settings.notes)
                            .scaledFont(size: 13)
                            .foregroundStyle(Theme.ink)
                            .lineLimit(6)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                }
            } header: {
                ProfileSectionHeader("Who answers")
            }
        } else if thread.phase == .ready {
            Section {
            } footer: {
                Text(
                    "Every Bot answers, unless you @mention one. Choosing who answers needs Hermes 0.23 or later."
                )
            }
        }
    }

    /// Room Settings, Rename and Delete, with why they're off while they are.
    private func actions(_ editing: RoomEditing) -> some View {
        Section {
            if thread.settings != nil {
                RoomActionRow(title: "Room Settings") { showsSettings = true }
            }
            // Hermes after 0.23.6; before it, a room's Bots are the ones it was made with.
            if thread.editsMembers, !everyone.isEmpty {
                RoomActionRow(title: "Change Members") { changesMembers = true }
            }
            RoomActionRow(title: "Rename Room") { edit = .rename(room) }
            RoomActionRow(title: "Delete Room", role: .destructive) { edit = .delete(room) }
        } footer: {
            if let reason = editing.unavailable { Text(reason) }
        }
        .disabled(editing.unavailable != nil)
    }

    /// The Bots Change Members lists: those the gateway would seat, and the members, which can be
    /// taken out. A member not listed (its Bot gone from this device, say) stays in the room.
    private var seatable: [Contact] {
        everyone.filter { thread.offers($0.details?.profile ?? $0.id) }
    }

    /// A member's name: its Bot's sidebar name where it's on this gateway.
    private func name(_ memberID: String) -> String {
        contact(of: memberID)?.name ?? thread.state.name(memberID)
    }

    private func contact(of memberID: String) -> Contact? {
        guard let profile = thread.state.member(memberID)?.profile else { return nil }
        return members.first { ($0.details?.profile ?? $0.id) == profile }
    }

    private var leadChoices: [LeadChoice] {
        thread.state.members.map { LeadChoice(id: $0.id, name: name($0.id)) }
    }

    /// A member, opening its chat as the footer says. A hidden Bot's chat has nowhere to open.
    @ViewBuilder private func row(_ member: Contact) -> some View {
        if let directory, !hidden.contains(member.id) {
            Button {
                directory.open(member.id)
            } label: {
                HStack(spacing: 6) {
                    memberLabel(member)
                    Image(systemName: "chevron.right")
                        .imageScale(.small)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .contentShape(Rectangle())
            }
            #if os(macOS)
                // A whole row with the pointing hand, as the profile's rows are.
                .buttonStyle(.clickable)
            #endif
            .accessibilityHint(Text("Opens \(member.name)'s chat"))
        } else {
            memberLabel(member)
        }
    }

    private func memberLabel(_ member: Contact) -> some View {
        HStack(spacing: 12) {
            AgentAvatar(contact: still(member), size: 36)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    // In the colour its messages are headed with.
                    Text(member.name)
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(MemberColor.color(for: member))
                    if isLead(member) {
                        Text("Lead")
                            .scaledFont(size: 11, weight: .medium)
                            .foregroundStyle(Theme.secondaryInk)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(.fill.tertiary, in: Capsule())
                    }
                }
                Text(model(of: member))
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1, accessibility: 3)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    private func isLead(_ member: Contact) -> Bool {
        guard let lead = thread.leadID else { return false }
        return contact(of: lead)?.id == member.id
    }

    private func model(of member: Contact) -> String {
        Self.modelLine(details: member.details, running: planLimits?.plan(for: member))
    }

    /// The model a member answers with: its profile's own, else the gateway's default it runs on,
    /// which the roster leaves out and `model.options` names (`running`, read as the room opens).
    static func modelLine(details: AgentDetails?, running: PlanLimitOverview.BotPlan?) -> String {
        if let model = details?.model {
            return [ModelControls.short(model), details?.provider].compactMap(\.self).joined(separator: " · ")
        }
        guard let running, let model = running.model else { return String(localized: "The gateway's default model") }
        return "\(ModelControls.short(model)) · \(running.provider.slug)"
    }

    private func still(_ contact: Contact) -> Contact {
        var copy = contact
        copy.activity = .idle
        return copy
    }
}

/// One of the room's actions as a whole row. On the Mac a plain button draws its label in one
/// colour whatever its role (Delete came out white), so Delete takes the system's red itself;
/// iPhone's form colours it by its role.
private struct RoomActionRow: View {
    let title: LocalizedStringKey
    var role: ButtonRole? = nil
    let perform: () -> Void

    #if os(macOS)
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            Button(role: role, action: perform) {
                Text(title)
                    .foregroundStyle(isEnabled ? (role == .destructive ? Color.red : Theme.ink) : Theme.secondaryInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
        }
    #else
        var body: some View {
            Button(title, role: role, action: perform)
        }
    #endif
}
