import Foundation

/// One Bot's routines, as the Routines view groups them.
public struct RoutineGroup: Identifiable {
    public let contact: Contact
    public let list: RoutineList

    public var id: Contact.ID { contact.id }

    public init(contact: Contact, list: RoutineList) {
        self.contact = contact
        self.list = list
    }
}

extension AppModel {
    /// Every Bot's routines, hidden Bots' too: a hidden Bot's routines still run.
    public var routineGroups: [RoutineGroup] {
        var seen: Set<Contact.ID> = []
        return (contacts + hiddenBots).filter { $0.kind == .agent && seen.insert($0.id).inserted }
            .map { RoutineGroup(contact: $0, list: routines(for: $0)) }
    }

    /// What the gateway's cron routes take, from the Hermes version it names. Read once per
    /// gateway; `nil` when it couldn't be read, so the list asks again next time.
    func routineFeatures() async -> RoutineFeatures? {
        if let read = routineFeatureRead, let features = await read.value { return features }
        guard let auth else { return nil }
        let http = http
        let read = Task<RoutineFeatures?, Never> {
            guard let status = try? await GatewayStatus.fetch(auth.gateway, http: http) else { return nil }
            return RoutineFeatures(version: status.version)
        }
        routineFeatureRead = read
        guard let features = await read.value else {
            if routineFeatureRead == read { routineFeatureRead = nil }
            return nil
        }
        return features
    }
}

extension RoutineGroup {
    /// The Bot's routines, the next to run first; paused and finished ones after.
    @MainActor public var ordered: [Routine] { Self.ordered(list.routines) }

    /// When its next routine runs, for putting the Bot with the soonest first.
    @MainActor public var soonest: Date? { Self.ordered(list.routines).first?.nextRun }

    static func ordered(_ routines: [Routine]) -> [Routine] {
        routines.enumerated().sorted { a, b in
            let (x, y) = (a.element, b.element)
            if x.isRunningNow != y.isRunningNow { return x.isRunningNow }
            let xNext = x.isOn && !x.isFinished ? x.nextRun : nil
            let yNext = y.isOn && !y.isFinished ? y.nextRun : nil
            switch (xNext, yNext) {
            case (let p?, let q?) where p != q: return p < q
            case (.some, nil): return true
            case (nil, .some): return false
            default: return a.offset < b.offset
            }
        }.map(\.element)
    }

    /// Bots with a routine running or due soonest first; Bots with none to run after, by name.
    @MainActor public static func ordered(_ groups: [RoutineGroup]) -> [RoutineGroup] {
        groups.sorted { a, b in
            let (x, y) = (a.ordered.first, b.ordered.first)
            if (x?.isRunningNow ?? false) != (y?.isRunningNow ?? false) { return x?.isRunningNow ?? false }
            switch (a.soonest, b.soonest) {
            case (let p?, let q?) where p != q: return p < q
            case (.some, nil): return true
            case (nil, .some): return false
            default: return a.contact.name.localizedStandardCompare(b.contact.name) == .orderedAscending
            }
        }
    }
}
