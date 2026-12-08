import Foundation

/// A short, stable name for an error the app shows, such as `UB-CONN-401`, for the user to copy
/// into a report or a search. Every code is listed, with what it means and what to do, in
/// `docs/guides/error-codes.md`: a code, once shipped, keeps its meaning.
///
/// A code carries no words from the gateway, no address and no name: only which kind of thing
/// went wrong, and an HTTP status where there is one.
public struct ErrorCode: Hashable, Sendable, CustomStringConvertible {
    public let rawValue: String

    init(_ area: String, _ detail: String) {
        rawValue = "UB-\(area)-\(detail)"
    }

    public var description: String { rawValue }

    /// The link to the gateway dropped, or couldn't be made.
    public static func connection(_ error: any Error) -> ErrorCode {
        ErrorCode("CONN", gatewayDetail(error))
    }

    /// Signing in to a gateway didn't finish, or a saved sign-in ended.
    public static func signIn(_ error: any Error) -> ErrorCode {
        switch error {
        case let error as GatewayAddress.ParseError:
            switch error {
            case .empty, .invalid: return ErrorCode("SIGNIN", "ADDRESS")
            case .insecureHTTP: return ErrorCode("SIGNIN", "INSECURE")
            }
        case let error as GatewayListError:
            switch error {
            case .alreadyConnected: return ErrorCode("SIGNIN", "ALREADY")
            case .full: return ErrorCode("SIGNIN", "LIMIT")
            }
        case let error as GatewayError:
            switch error {
            case .signInUnsupported: return ErrorCode("SIGNIN", "UNSUPPORTED")
            case .signInRequired: return ErrorCode("SIGNIN", "ENDED")
            case .signInFailed: return ErrorCode("SIGNIN", "FAILED")
            default: return ErrorCode("SIGNIN", gatewayDetail(error))
            }
        default:
            return ErrorCode("SIGNIN", gatewayDetail(error))
        }
    }

    /// The part after the area for an error on the way to the gateway: an HTTP status, or a word.
    private static func gatewayDetail(_ error: any Error) -> String {
        switch error {
        case let error as GatewayError:
            switch error {
            case .unreachable: "UNREACHABLE"
            case .http(let status, _): (100...599).contains(status) ? String(status) : "HTTP"
            case .invalidResponse: "RESPONSE"
            case .signInUnsupported, .signInRequired, .signInFailed: "SIGNIN"
            case .cancelled: "CANCELLED"
            case .timedOut: "TIMEOUT"
            case .disconnected: "CLOSED"
            case .rpc: "RPC"
            }
        case is CanonicalRefusal: "REFUSED"
        case let error as URLError:
            switch error.code {
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed: "NETWORK"
            case .timedOut: "TIMEOUT"
            case .cannotFindHost, .dnsLookupFailed: "DNS"
            case .cannotConnectToHost: "UNREACHABLE"
            case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
                .serverCertificateNotYetValid, .serverCertificateHasUnknownRoot, .clientCertificateRejected:
                "TLS"
            case .cancelled: "CANCELLED"
            default: "URL"
            }
        case is CancellationError: "CANCELLED"
        default: "OTHER"
        }
    }

    /// The fixed codes, for the guide and its test. `UB-CONN-<status>` and `UB-SIGNIN-<status>`
    /// add an HTTP status from 100 to 599.
    static let fixed: [ErrorCode] = {
        let link: [String] = [
            "UNREACHABLE", "RESPONSE", "CANCELLED", "TIMEOUT", "CLOSED", "RPC", "REFUSED", "NETWORK", "DNS", "TLS",
            "URL", "OTHER", "HTTP",
        ]
        let connection: [String] = link + ["SIGNIN"]
        let signIn: [String] = link + ["ADDRESS", "INSECURE", "ALREADY", "LIMIT", "UNSUPPORTED", "ENDED", "FAILED"]
        let reply: [String] = ["SIGNIN", "KEY", "CREDIT", "LIMIT", "MODEL", "CUTOFF", "OTHER"]
        var codes: [ErrorCode] = connection.map { ErrorCode("CONN", $0) }
        codes += signIn.map { ErrorCode("SIGNIN", $0) }
        codes += reply.map { ErrorCode("REPLY", $0) }
        return codes
    }()
}

extension TurnFailure {
    /// The card's code. A reply you stopped shows no card, so it has none.
    public var errorCode: ErrorCode? {
        switch reason {
        case .signIn(let apiKey, _): ErrorCode("REPLY", apiKey ? "KEY" : "SIGNIN")
        case .billing: ErrorCode("REPLY", "CREDIT")
        case .limit: ErrorCode("REPLY", "LIMIT")
        case .model: ErrorCode("REPLY", "MODEL")
        case .noModel: ErrorCode("REPLY", "NOMODEL")
        case .cutOff: ErrorCode("REPLY", "CUTOFF")
        case .stopped: nil
        case .other: ErrorCode("REPLY", "OTHER")
        }
    }
}
