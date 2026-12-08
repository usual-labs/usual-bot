import Foundation

/// Where a Bot's commands run, as `session.info` reports it (`terminal_backend`): `local` on the
/// gateway's own computer, or a sandbox such as `docker`, `ssh` or `modal`.
public struct TerminalBackend: Equatable, Sendable {
    public let name: String

    public init(name: String) {
        self.name = name.lowercased()
    }

    /// From a `session.info` payload, or the `info` a resume or create returns. Older gateways
    /// don't say, and leave it `nil`.
    init?(info: JSONValue?) {
        guard let name = info?["terminal_backend"]?.stringValue?.nonBlank else { return nil }
        self.init(name: name)
    }

    /// As people know it: Docker, SSH, Modal.
    public var displayName: String {
        switch name {
        case "ssh": "SSH"
        case "managed_modal", "modal": "Modal"
        default: name.prefix(1).uppercased() + name.dropFirst()
        }
    }

    /// Only a terminal on the gateway's computer can run `hermes` and change its files.
    public var isLocal: Bool { name == "local" }
}
