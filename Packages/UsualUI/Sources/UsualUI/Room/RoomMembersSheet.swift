import HermesKit
import SwiftUI

/// Changes which of this gateway's Bots are in a room. The room keeps its name, messages and files;
/// a Bot that joins reads the recent conversation on its first turn. As when making one, a room
/// seats two to six Bots, and members not listed here (`others`) stay and count toward that.
struct RoomMembersSheet: View {
    /// The Bots on this gateway the gateway would seat, hidden ones included, and the members.
    let agents: [Contact]
    /// The room's Bots on this gateway now, by contact ID.
    let current: [Contact.ID]
    /// Members not listed, which this sheet keeps: on other gateways, or Bots gone from this device.
    var others = 0
    /// The lead, which can't leave while it leads.
    var lead: Contact.ID?
    /// Why nothing can change right now, such as a reply running; shown, with Save off.
    var locked: String?
    let save: ([Contact]) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var picked: [Contact.ID] = []
    @State private var isSaving = false
    @State private var problem: String?

    var body: some View {
        SheetForm(
            title: Text("Change Members"), cancel: { dismiss() },
            action: SheetAction(title: "Save", isEnabled: canSave, perform: submit),
            busy: isSaving ? "Saving…" : nil
        ) {
            Form {
                Section {
                    ForEach(agents) { row($0) }
                } header: {
                    Text("Bots")
                } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        if let note = Self.note(seated: picked.count + others) {
                            Text(note).foregroundStyle(Theme.ink)
                        }
                        if others > 0 {
                            Text("^[\(others) member](inflect: true) not listed here stays in the room.")
                        }
                        if lead != nil {
                            Text(
                                "The lead stays while it leads. To remove it, choose another lead in Room Settings first."
                            )
                        }
                        Text("Messages stay. A Bot that joins reads the recent conversation when it first answers.")
                    }
                }
                if let message = problem ?? locked {
                    Section {
                        Text(message).foregroundStyle(problem == nil ? Theme.ink : Theme.danger)
                    }
                }
            }
            .disabled(isSaving)
        }
        #if os(macOS)
            .frame(width: 420, height: 560)
        #endif
        .onAppear { picked = current }
    }

    private func row(_ agent: Contact) -> some View {
        let isPicked = picked.contains(agent.id)
        let isLead = agent.id == lead
        var settled = agent
        settled.activity = .idle
        return Button {
            if isPicked {
                picked.removeAll { $0 == agent.id }
            } else {
                picked.append(agent.id)
            }
        } label: {
            HStack(spacing: 10) {
                AgentAvatar(contact: settled, size: 28)
                Text(agent.name).foregroundStyle(MemberColor.color(for: agent))
                if isLead {
                    Text("Lead")
                        .scaledFont(size: 11, weight: .medium)
                        .foregroundStyle(Theme.secondaryInk)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(.fill.tertiary, in: Capsule())
                }
                Spacer(minLength: 8)
                Image(systemName: isPicked ? "checkmark.circle.fill" : "circle")
                    .scaledFont(size: 17)
                    .foregroundStyle(isPicked ? Theme.ink : Theme.secondaryInk)
            }
            .zoomedFrame(minHeight: 36)
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        .disabled(isPicked ? isLead : picked.count + others >= NewRoomSheet.seats.upperBound)
        .accessibilityAddTraits(isPicked ? .isSelected : [])
    }

    /// Why Save is off for the number of Bots picked.
    static func note(seated: Int) -> String? {
        switch seated {
        case ..<NewRoomSheet.seats.lowerBound: String(localized: "A room needs at least two Bots.")
        case NewRoomSheet.seats.upperBound: String(localized: "A room seats up to six Bots.")
        default: nil
        }
    }

    private var canSave: Bool {
        !isSaving && locked == nil && NewRoomSheet.seats.contains(picked.count + others)
            && Set(picked) != Set(current)
    }

    private func submit() {
        guard canSave else { return }
        let chosen = picked.compactMap { id in agents.first { $0.id == id } }
        isSaving = true
        problem = nil
        Task {
            do {
                try await save(chosen)
                dismiss()
            } catch {
                problem = String(localized: "The members weren't changed. \(AppModel.describe(error))")
                isSaving = false
            }
        }
    }
}

#Preview("Change members") {
    let agents = SampleData.contacts().filter { $0.kind == .agent }
    RoomMembersSheet(
        agents: agents, current: agents.prefix(2).map(\.id), lead: agents.first?.id, save: { _ in })
}
