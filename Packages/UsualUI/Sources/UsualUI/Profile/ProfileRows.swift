import HermesKit
import SwiftUI

extension Contact.Activity {
    /// What the Bot is doing, or that it's waiting on you, under its name.
    var label: String {
        switch self {
        case .idle: String(localized: "Idle")
        case .working: String(localized: "Working")
        case .needsYou: String(localized: "Needs you")
        }
    }
}

/// The profile's pages as rows, one each, with what's in it at a glance: on iPhone each pushes its
/// page, as in Settings; in the Mac panel each opens it in place, with a way back. Rows replaced the
/// Mac's five tabs (November 2026), which no longer fit the panel's narrowest width.
struct ProfileRows<Destination: View>: View {
    let contact: Contact
    let routines: RoutineList
    let skills: SkillList
    let apps: MCPServerList
    let vault: VaultList
    let allowed: AlwaysAllowList
    /// Phone access; nil, or a Mac, leaves its row out.
    var phone: PhoneAccess? = nil
    /// The Mac opens a page in the panel.
    var open: (ProfilePanel.Tab) -> Void = { _ in }
    /// iPhone pushes the page.
    @ViewBuilder let destination: (ProfilePanel.Tab) -> Destination
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    /// The Simple view's Advanced row, opened.
    @State private var showsAdvanced = false

    /// Pages the Simple view keeps under Advanced. They stay reachable there, so an Always allow
    /// can still be found and taken back.
    static var advancedTabs: Set<ProfilePanel.Tab> { [.skills, .allowed, .machine] }

    var body: some View {
        Section {
            if advanced {
                ForEach(tabs, id: \.self) { row($0) }
            } else {
                ForEach(tabs.filter { !Self.advancedTabs.contains($0) }, id: \.self) { row($0) }
                advancedRow
                if showsAdvanced {
                    ForEach(tabs.filter(Self.advancedTabs.contains), id: \.self) { row($0) }
                }
            }
        } header: {
            ProfileSectionHeader("Bot")
        }
    }

    private var advancedRow: some View {
        Button {
            withAnimation(.smooth(duration: 0.2)) { showsAdvanced.toggle() }
        } label: {
            HStack(spacing: 6) {
                LabeledContent {
                    if !showsAdvanced {
                        Text("Skills, Allowed, Machine").foregroundStyle(Theme.secondaryInk).lineLimit(1)
                    }
                } label: {
                    #if os(iOS)
                        ProfileRowLabel(title: "Advanced", systemName: "gearshape.fill", color: .gray)
                    #else
                        Label {
                            Text("Advanced")
                        } icon: {
                            Image(systemName: "gearshape").zoomedFrame(width: 20)
                        }
                    #endif
                }
                Image(systemName: "chevron.right")
                    .imageScale(.small)
                    .foregroundStyle(Theme.secondaryInk)
                    .rotationEffect(.degrees(showsAdvanced ? 90 : 0))
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        .foregroundStyle(Theme.ink)
        .accessibilityValue(Text(showsAdvanced ? "Shown" : "Skills, Allowed and Machine"))
        .accessibilityHint(Text(showsAdvanced ? "Hides Skills, Allowed and Machine" : "Shows them"))
    }

    @ViewBuilder private func row(_ tab: ProfilePanel.Tab) -> some View {
        #if os(iOS)
            // A link to its view, not a value: no destination to register on the chat's stack.
            NavigationLink {
                destination(tab)
            } label: {
                label(tab)
            }
        #else
            Button {
                open(tab)
            } label: {
                HStack(spacing: 6) {
                    label(tab)
                    Image(systemName: "chevron.right")
                        .imageScale(.small)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .foregroundStyle(Theme.ink)
            .accessibilityHint(Text("Opens \(Text(tab.title))"))
        #endif
    }

    /// Phone only where this device answers a Bot's phone tools: the Mac would offer switches for
    /// a phone it isn't.
    private var tabs: [ProfilePanel.Tab] {
        ProfilePanel.Tab.allCases.filter { $0 != .phone || phone?.isAvailable == true }
    }

    private func label(_ tab: ProfilePanel.Tab) -> some View {
        // The list moves the value under the name at accessibility sizes.
        LabeledContent {
            if let value = value(tab) { Text(value).foregroundStyle(Theme.secondaryInk) }
        } label: {
            #if os(iOS)
                ProfileRowLabel(title: tab.title, systemName: phoneIcon(tab).symbol, color: phoneIcon(tab).color)
            #else
                // In a column of one width, so the names line up whatever each symbol's width.
                Label {
                    Text(tab.title)
                } icon: {
                    Image(systemName: icon(tab)).zoomedFrame(width: 20)
                }
            #endif
        }
    }

    #if os(iOS)
        /// Filled symbols on coloured squares, as in Settings.
        private func phoneIcon(_ tab: ProfilePanel.Tab) -> (symbol: String, color: Color) {
            switch tab {
            case .routines: ("clock.fill", .orange)
            case .skills: ("book.closed.fill", .blue)
            case .apps: ("square.grid.2x2.fill", .green)
            case .vault: ("key.fill", .gray)
            case .allowed: ("checkmark.shield.fill", .indigo)
            case .phone: ("iphone", .pink)
            case .machine: ("server.rack", .teal)
            }
        }
    #endif

    private func icon(_ tab: ProfilePanel.Tab) -> String {
        switch tab {
        case .routines: "clock"
        case .skills: "book.closed"
        case .apps: "square.grid.2x2"
        case .vault: "key"
        case .allowed: "checkmark.shield"
        case .phone: "iphone"
        // An outline like the others: the computer symbols draw a filled screen.
        case .machine: "server.rack"
        }
    }

    /// Nothing until the list has loaded, so a count is never a guess.
    private func value(_ tab: ProfilePanel.Tab) -> String? {
        switch tab {
        case .routines:
            guard routines.phase == .ready else { return nil }
            return Self.switchedOn(routines.routines.filter(\.isOn).count, of: routines.routines.count)
        case .skills:
            guard skills.phase == .ready else { return nil }
            return Self.count(skills.skills.filter(\.enabled).count)
        case .apps:
            guard apps.phase == .ready else { return nil }
            return Self.switchedOn(apps.servers.filter(\.enabled).count, of: apps.servers.count)
        case .vault:
            guard vault.phase == .ready else { return nil }
            return Self.count(vault.items.count)
        case .allowed:
            // Always-allow rules: what holds beyond this chat.
            guard allowed.phase == .ready else { return nil }
            return Self.count(allowed.rules.count)
        case .phone:
            guard let phone else { return nil }
            let kinds = phone.choices(for: contact.details?.profile ?? contact.id).kinds.count
            return kinds == 0 ? String(localized: "Off") : String(localized: "\(kinds) on")
        case .machine:
            // What it's doing is already under its name.
            return nil
        }
    }

    /// None rather than 0, as Routines and Apps say it.
    private static func count(_ count: Int) -> String {
        count == 0 ? String(localized: "None") : count.formatted()
    }

    /// "0 on" reads as a fault; say whether there are none at all, or all are off.
    private static func switchedOn(_ on: Int, of total: Int) -> String {
        if total == 0 { return String(localized: "None") }
        if on == 0 { return String(localized: "All off") }
        return String(localized: "\(on) on")
    }
}

/// The routines that run soonest, with their switches, under the profile's rows. The whole list is
/// on the Routines page; on the Mac a row here opens it. On iPhone the rows only switch: a list row
/// that both pushes and holds a switch takes taps meant for the switch.
struct NextRoutines: View {
    let routines: RoutineList
    var open: () -> Void = {}

    nonisolated static var count: Int { 2 }

    /// Switched-on routines with a next run, soonest first.
    nonisolated static func soonest(_ routines: [Routine], count: Int = count) -> [Routine] {
        Array(
            routines.filter { $0.isOn && !$0.isFinished && $0.nextRun != nil }
                .sorted { ($0.nextRun ?? .distantFuture) < ($1.nextRun ?? .distantFuture) }
                .prefix(count))
    }

    var body: some View {
        let next = routines.phase == .ready ? Self.soonest(routines.routines) : []
        if !next.isEmpty {
            Section {
                ForEach(next) { routine in
                    HStack(spacing: 12) {
                        link(routine)
                        Toggle(isOn: Binding(get: { routine.isOn }, set: { routines.setOn($0, for: routine) })) {
                            Text(routine.title(in: routines.profile))
                        }
                        .labelsHidden()
                    }
                }
            } header: {
                ProfileSectionHeader("Next Up")
            }
        }
    }

    @ViewBuilder private func link(_ routine: Routine) -> some View {
        let label = VStack(alignment: .leading, spacing: 2) {
            Text(routine.title(in: routines.profile)).foregroundStyle(Theme.ink).lineLimit(2)
            if let next = routine.nextRun {
                Text(next.formatted(.relative(presentation: .named, unitsStyle: .wide)).capitalizedFirst)
                    .zoomedFont(.subheadline)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        #if os(iOS)
            label
        #else
            // Plain, so a click on the switch doesn't open the page too.
            Button(action: open) { label }
                .buttonStyle(.clickable)
                .accessibilityHint(Text("Opens Routines"))
        #endif
    }
}

extension Routine {
    /// The name without a leading `[bot:<profile>]` tag naming this Bot, which repeats what its own
    /// page already says. A tag naming another Bot, or one that would leave nothing, stays.
    func title(in profile: String) -> String {
        let tag = "[bot:\(profile)]"
        guard let range = name.range(of: tag, options: [.anchored, .caseInsensitive]) else { return name }
        let rest = name[range.upperBound...].trimmingCharacters(in: .whitespaces)
        return rest.isEmpty ? name : rest
    }
}

extension String {
    /// "In 19 hours" from "in 19 hours", for a line that starts with it.
    fileprivate var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
