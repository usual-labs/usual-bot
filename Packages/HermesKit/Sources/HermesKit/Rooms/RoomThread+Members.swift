import Foundation

/// Changing who's in a room after it was made (`groups.members.update`, Hermes `main` after
/// 0.23.6). The room keeps its ID, messages and files; a Bot that joins sees the recent
/// conversation on its first turn.
extension RoomThread {
    /// What a demo room takes: everything, as the newest Hermes does.
    static let sampleMethods: Set<String> = [
        "groups.send", "groups.stop", "groups.context", "groups.continue", "groups.members.update",
        "groups.attachment.upload", "groups.attachment.download",
    ]

    /// Whether the gateway changes a room's members.
    public var editsMembers: Bool { methods.contains("groups.members.update") }

    /// Why the members can't be changed now, in the room's words; `nil` when they can. Hermes
    /// takes the change only while the room has nothing running or waiting.
    public var membersLocked: String? {
        if !approvals.isEmpty {
            return String(localized: "Answer what the room is waiting on first, then change its members.")
        }
        if !retries.isEmpty {
            return String(localized: "Try again or dismiss the reply that stopped partway first.")
        }
        if isBusy || !pending.isEmpty {
            return String(localized: "Members can be changed once the Bots finish. Wait, or stop them.")
        }
        return nil
    }

    /// The profiles of the members on this gateway, in room order.
    public var memberProfiles: [String] { state.members.compactMap(\.profile) }

    /// Seats `profiles` as the room's Bots on this gateway. A member on another gateway stays, as
    /// do the members kept, exactly as the gateway listed them. A Bot that was in the room before
    /// comes back under its old member ID and handle, which its old messages are filed under.
    func updateMembers(to profiles: [String], on channel: JSONRPCChannel) async throws {
        guard let revision else { throw GatewayError.invalidResponse }
        let result = try await channel.call(
            "groups.members.update",
            params: [
                "room_id": .string(roomID), "event_id": .string("members-\(UUID().uuidString.lowercased())"),
                "expected_revision": .number(Double(revision)), "members": .array(roster(for: profiles)),
            ])
        if case .array(let raw) = result["room"]?["members"] {
            rosterRows = raw
            let members = raw.compactMap(RoomMember.init)
            if !members.isEmpty { state.replaceMembers(members) }
        }
        self.revision = result["room"]?["revision"]?.intValue ?? revision
        await sync()
    }

    /// The rows `groups.members.update` takes for `profiles`.
    func roster(for profiles: [String]) -> [JSONValue] {
        let kept = rosterRows.isEmpty ? state.members.map(\.row) : rosterRows.map(Self.input)
        var rows = kept.filter { row in
            // Members on other gateways aren't offered here, so they stay.
            guard row["target"]?["kind"]?.stringValue != "peer", let profile = row["profile"]?.stringValue else {
                return true
            }
            return profiles.contains(profile)
        }
        let seated = Set(rows.compactMap { $0["profile"]?.stringValue })
        for profile in profiles where !seated.contains(profile) {
            rows.append(state.formerMember(profile: profile)?.row ?? RoomMember.seat(profile))
        }
        return rows
    }

    /// A row as `groups.state` sent it, with only the fields the gateway takes back.
    static func input(_ row: JSONValue) -> JSONValue {
        guard case .object(let fields) = row else { return row }
        return .object(fields.filter { ["member_id", "profile", "handle", "display_name", "target"].contains($0.key) })
    }

    /// The same for the demo, with no gateway: the change shows as Hermes logs it.
    func updateSampleMembers(to profiles: [String]) {
        let previous = state.members.map(\.row)
        let members = roster(for: profiles)
        let event: JSONValue = [
            "seq": .number(Double(cursor + 1)), "event_id": .string("demo-\(UUID().uuidString.lowercased())"),
            "kind": "room.members_changed", "actor": ["kind": "system", "id": "room-control"],
            "payload": ["previous_members": .array(previous), "members": .array(members)],
            "created_at": .number(Date.now.timeIntervalSince1970),
        ]
        if let event = RoomEvent(event) { state.apply([event]) }
        rosterRows = members
    }
}

extension RoomMember {
    /// How a room seats a Bot of this gateway, as the official app does: under its profile.
    static func seat(_ profile: String) -> JSONValue {
        let name = JSONValue.string(profile)
        return ["member_id": name, "profile": name, "handle": name, "target": ["kind": "local", "profile": name]]
    }

    /// This member as `groups.members.update` takes it, for a member on this gateway.
    var row: JSONValue {
        var fields: [String: JSONValue] = ["member_id": .string(id), "handle": .string(handle)]
        if let profile {
            fields["profile"] = .string(profile)
            fields["target"] = ["kind": "local", "profile": .string(profile)]
        }
        if let displayName { fields["display_name"] = .string(displayName) }
        return .object(fields)
    }
}
