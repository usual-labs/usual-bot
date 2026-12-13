import HermesKit
import SwiftUI

/// Pause and Resume, for one Bot or every Bot (`AppModel+Pause`). What's paused is read from
/// `pauses` as views draw, so they follow it.
///
/// Compared by what it says and not by its closures, for the reason `ReadMarking` is.
struct BotPausing: Equatable {
    let pauses: BotPauses
    /// Why nothing can be paused or resumed right now, such as being offline; `nil` when it can.
    let unavailable: String?
    let pause: (Contact) async -> Void
    let resume: (Contact) async -> Void
    let pauseAll: () async -> Void
    let resumeAll: () async -> Void
    let pausedCount: () -> Int
    let everyBotPaused: () -> Bool

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.unavailable == rhs.unavailable }
}

extension BotPausing {
    @MainActor init(_ model: AppModel) {
        self.init(
            pauses: model.pauses, unavailable: model.pausingUnavailable,
            pause: { await model.pauseBot($0) }, resume: { await model.resumeBot($0) },
            pauseAll: { await model.pauseEveryBot() }, resumeAll: { await model.resumeEveryBot() },
            pausedCount: { model.pausedBotCount }, everyBotPaused: { model.everyBotPaused })
    }

    @MainActor func isPaused(_ contact: Contact) -> Bool {
        contact.kind == .agent && pauses.isPaused(contact.id)
    }

    /// Pauses or resumes, and tells VoiceOver how it went.
    @MainActor func toggle(_ contact: Contact) {
        let resuming = isPaused(contact)
        Task {
            if resuming { await resume(contact) } else { await pause(contact) }
            let done = resuming ? !pauses.isPaused(contact.id) : pauses.isPaused(contact.id)
            let said =
                done
                ? (resuming
                    ? String(localized: "\(contact.name) resumed") : String(localized: "\(contact.name) paused"))
                : pauses.problem(for: contact.id) ?? String(localized: "That didn't work")
            AccessibilityNotification.Announcement(said).post()
        }
    }

    /// Pause Every Bot or Resume All, and tells VoiceOver it's done.
    @MainActor func all(resuming: Bool) {
        Task {
            if resuming { await resumeAll() } else { await pauseAll() }
            AccessibilityNotification.Announcement(
                resuming ? String(localized: "Paused Bots resumed") : String(localized: "Every Bot paused")
            ).post()
        }
    }

    /// Pause or Resume for a Bot's menu: in the sidebar and the profile.
    @MainActor @ViewBuilder func menuItems(for contact: Contact) -> some View {
        if contact.kind == .agent {
            Group {
                if isPaused(contact) {
                    Button("Resume", systemImage: "play.circle") { toggle(contact) }
                } else {
                    Button("Pause", systemImage: "pause.circle") { toggle(contact) }
                }
            }
            .disabled(unavailable != nil || pauses.isBusy(contact.id))
        }
    }

    /// Pause Every Bot while any Bot runs, and Resume All while any is paused, for the menus
    /// that hold them.
    @MainActor @ViewBuilder var allItems: some View {
        let paused = pausedCount()
        Group {
            if !everyBotPaused() {
                Button("Pause Every Bot", systemImage: "pause.circle") { all(resuming: false) }
            }
            if paused > 0 {
                Button("Resume All (\(paused))", systemImage: "play.circle") { all(resuming: true) }
            }
        }
        .disabled(unavailable != nil || !pauses.busy.isEmpty)
    }
}

extension EnvironmentValues {
    /// `nil` where Bots can't be paused.
    @Entry var botPausing: BotPausing?
}

/// How a pause is put in words.
enum PauseWording {
    /// What a pause does and doesn't hold, said wherever you pause: in the Simple view, one line.
    static func explanation(advanced: Bool) -> String {
        guard advanced else {
            return String(
                localized: "Stops what it's doing and its routines until you resume it. Messages still reach it.")
        }
        return String(
            localized:
                "Pausing stops what it's doing (its reply, helpers and background commands) and turns its routines off until you resume it. Messages still reach it, from here and from messaging apps, and it answers them. To hold everything on the gateway, send /pause in any chat."
        )
    }

    /// "Paused since 9:12 AM", "Paused since yesterday, 9:12 AM" or a date further off.
    static func since(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        let time = date.formatted(date: .omitted, time: .shortened)
        if calendar.isDate(date, inSameDayAs: now) { return String(localized: "Paused since \(time)") }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
            calendar.isDate(date, inSameDayAs: yesterday)
        {
            return String(localized: "Paused since yesterday, \(time)")
        }
        return String(localized: "Paused since \(date.formatted(.dateTime.day().month(.abbreviated))), \(time)")
    }

    /// What Resume puts back.
    static func held(_ count: Int) -> String {
        switch count {
        case 0: String(localized: "None of its routines were on, so Resume turns none on.")
        case 1: String(localized: "Resume turns back on the routine the pause turned off. Ones that were off stay off.")
        default:
            String(
                localized:
                    "Resume turns back on the \(count) routines the pause turned off. Ones that were off stay off.")
        }
    }
}

/// The profile's Pause: Pause, or what's paused and Resume, with what it holds.
struct PauseSection: View {
    let contact: Contact

    @Environment(\.botPausing) private var pausing
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    var body: some View {
        if let pausing, contact.kind == .agent {
            let pause = pausing.pauses.pause(for: contact.id)
            let busy = pausing.pauses.isBusy(contact.id)
            Section {
                if let pause {
                    LabeledContent {
                        resumeButton(pausing, busy: busy)
                    } label: {
                        Label(PauseWording.since(pause.since), systemImage: "pause.circle.fill")
                            .foregroundStyle(Theme.ink)
                    }
                } else if busy {
                    LabeledContent("Pausing…") { ProgressView().controlSize(.small) }
                } else {
                    Button("Pause \(contact.name)", systemImage: "pause.circle") { pausing.toggle(contact) }
                        .clickable()
                }
                if let problem = pausing.pauses.problem(for: contact.id) {
                    Text(problem).foregroundStyle(Theme.danger)
                }
            } header: {
                ProfileSectionHeader("Pause")
            } footer: {
                Text(footer(pausing, pause: pause))
            }
            .disabled(pausing.unavailable != nil)
        }
    }

    @ViewBuilder private func resumeButton(_ pausing: BotPausing, busy: Bool) -> some View {
        if busy {
            ProgressView().controlSize(.small)
        } else {
            Button("Resume") { pausing.toggle(contact) }
                .buttonStyle(.clickable(.borderless))
                .accessibilityLabel(Text("Resume \(contact.name)"))
        }
    }

    private func footer(_ pausing: BotPausing, pause: BotPause?) -> String {
        var lines = [
            pause.map { PauseWording.held($0.heldRoutines.count) } ?? PauseWording.explanation(advanced: advanced)
        ]
        if let reason = pausing.unavailable { lines.append(reason) }
        return lines.joined(separator: " ")
    }
}

/// Above a paused Bot's message box: that it's paused, what that means for a message, and Resume.
struct PausedBar: View {
    let chatID: Contact.ID
    let agentName: String

    @Environment(\.botPausing) private var pausing

    var body: some View {
        if let pausing, pausing.pauses.isPaused(chatID) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "pause.circle.fill")
                    .zoomedFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                Text("\(agentName) is paused. Its routines are off; what you send still reaches it.")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                Spacer(minLength: 0)
                if pausing.pauses.isBusy(chatID) {
                    ProgressView().controlSize(.small)
                } else {
                    Button("Resume") {
                        pausing.toggle(Contact(id: chatID, name: agentName))
                    }
                    .buttonStyle(.clickable(.borderless))
                    .scaledFont(size: 12.5, weight: .semibold)
                    .disabled(pausing.unavailable != nil)
                    .accessibilityLabel(Text("Resume \(agentName)"))
                }
            }
            .padding(.leading, 14)
            .padding(.trailing, 10)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .accessibilityElement(children: .contain)
        }
    }
}
