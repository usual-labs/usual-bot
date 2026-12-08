import Foundation

/// Signing in to providers and saving keys. Hermes runs each sign-in: it hands back the provider's
/// page (and a code to enter there, for most), keeps the token when you're done, and answers a
/// long poll as soon as the sign-in settles (`/api/providers/oauth/{id}/poll/{session}?wait=`).
extension ModelSetup {
    private struct Started: Decodable, Sendable {
        let sessionId: String
        let flow: String?
        let userCode: String?
        let verificationUrl: String?
        let authUrl: String?
        let expiresIn: Int?
    }

    private struct Poll: Decodable, Sendable {
        let status: String
        let errorMessage: String?
    }

    private struct Reply: Decodable, Sendable {}

    /// Starts signing in to `account`, opens the provider's page with `open`, and waits until
    /// Hermes has the sign-in, it fails, or it's cancelled.
    public func signIn(_ account: Account, open: @escaping @MainActor (URL) -> Void) async {
        guard account.flow != .elsewhere, signIns[account.id] == nil || isFailed(account) else { return }
        problem = nil
        notice = nil
        if isDemo { return await demoSignIn(account) }
        guard let auth = auth() else { return }
        signIns[account.id] = .starting
        let started: Started
        do {
            // Hermes waits on the provider before it answers.
            started = try await auth.json(
                Started.self, path: "/api/providers/oauth/\(Self.escape(account.id))/start", method: "POST",
                timeout: 60)
        } catch {
            signIns[account.id] = .failed(AppModel.describe(error))
            return
        }
        // Cancelled while Hermes was starting it: let Hermes know too.
        guard signIns[account.id] == .starting else {
            _ = try? await auth.json(Reply.self, path: sessionPath(started.sessionId), method: "DELETE")
            return
        }
        sessions[account.id] = started.sessionId
        let page = (started.verificationUrl ?? started.authUrl).flatMap(URL.init(string:)).flatMap {
            ["https", "http"].contains($0.scheme?.lowercased() ?? "") ? $0 : nil
        }
        guard let page else {
            sessions[account.id] = nil
            signIns[account.id] = .failed(String(localized: "Hermes didn't start the sign-in. Try again."))
            return
        }
        if let code = started.userCode?.nonBlank {
            signIns[account.id] = .code(code, page: page)
        } else {
            signIns[account.id] = .browser(page: page)
        }
        open(page)
        let limit = Duration.seconds(min(max(started.expiresIn ?? 900, 60), 1800) + 60)
        await wait(for: account, session: started.sessionId, auth: auth, limit: limit)
    }

    /// Hands Hermes the code, or the address, the provider's page showed after signing in.
    public func finishSignIn(_ account: Account, with code: String) async {
        let code = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty, let session = sessions[account.id], let auth = auth() else { return }
        struct Submit: Encodable, Sendable {
            let sessionId: String
            let code: String
        }
        do {
            let result = try await auth.json(
                JSONValue.self, path: "/api/providers/oauth/\(Self.escape(account.id))/submit", method: "POST",
                body: Submit(sessionId: session, code: code), timeout: 60)
            // The waiting poll settles it when it worked.
            if result["ok"]?.boolValue == false, sessions[account.id] == session {
                problem =
                    result["message"]?.stringValue?.nonBlank
                    ?? String(localized: "That code didn't work. Copy it again from the page.")
            }
        } catch {
            problem = String(localized: "That code didn't work: \(AppModel.describe(error))")
        }
    }

    /// Stops a sign-in that's waiting, here and in Hermes.
    public func cancelSignIn(_ account: Account) async {
        signIns[account.id] = nil
        guard let session = sessions.removeValue(forKey: account.id), let auth = auth() else { return }
        _ = try? await auth.json(Reply.self, path: sessionPath(session), method: "DELETE")
    }

    /// Signs Hermes out of `account`. Returns whether it went.
    public func signOut(_ account: Account) async -> Bool {
        problem = nil
        notice = nil
        if isDemo {
            demoSignOut(account)
            return true
        }
        guard let auth = auth() else { return false }
        do {
            _ = try await auth.json(
                Reply.self, path: "/api/providers/oauth/\(Self.escape(account.id))", method: "DELETE")
            notice = String(localized: "Signed out of \(account.name).")
            await refresh()
            return true
        } catch {
            problem = String(localized: "Couldn't sign out of \(account.name): \(AppModel.describe(error))")
            return false
        }
    }

    /// Checks `value` with the provider, through Hermes, and saves it only if the provider takes
    /// it. Returns whether it was saved. The key goes nowhere else and isn't kept here.
    public func save(_ value: String, for key: Key) async -> Bool {
        let value = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !checking.contains(key.id) else { return false }
        problem = nil
        notice = nil
        checking.insert(key.id)
        defer { checking.remove(key.id) }
        if isDemo { return await demoSave(value, for: key) }
        guard let auth = auth() else { return false }
        struct Update: Encodable, Sendable {
            let key: String
            let value: String
            let providerSetup = true
        }
        let body = Update(key: key.name, value: value)
        do {
            let check = try await auth.json(
                JSONValue.self, path: "/api/providers/validate", method: "POST", body: body, timeout: 30)
            guard check["ok"]?.boolValue == true else {
                problem =
                    check["reachable"]?.boolValue == false
                    ? String(localized: "Hermes couldn't reach \(key.providerName) to check the key. Try again.")
                    : check["message"]?.stringValue?.nonBlank
                        ?? String(localized: "\(key.providerName) turned down that key. Check it and try again.")
                return false
            }
        } catch GatewayError.http(status: 404, _) {
            problem = String(localized: "This Hermes can't check keys. Update Hermes to add one here.")
            return false
        } catch {
            problem = String(localized: "Couldn't check the key: \(AppModel.describe(error))")
            return false
        }
        do {
            _ = try await auth.json(JSONValue.self, path: "/api/env", method: "PUT", body: body)
        } catch {
            problem = String(localized: "Couldn't save the key: \(AppModel.describe(error))")
            return false
        }
        notice = String(localized: "Saved the \(key.providerName) key.")
        await refresh()
        return true
    }

    /// Deletes `key` from Hermes. Returns whether it went.
    public func remove(_ key: Key) async -> Bool {
        problem = nil
        notice = nil
        if isDemo {
            demoRemove(key)
            return true
        }
        guard let auth = auth() else { return false }
        struct Delete: Encodable, Sendable { let key: String }
        do {
            _ = try await auth.json(JSONValue.self, path: "/api/env", method: "DELETE", body: Delete(key: key.name))
        } catch GatewayError.http(status: 404, _) {
            // Already gone.
        } catch {
            problem = String(localized: "Couldn't remove the \(key.providerName) key: \(AppModel.describe(error))")
            return false
        }
        notice = String(localized: "Removed the \(key.providerName) key.")
        await refresh()
        return true
    }

    // MARK: - Internals

    private func isFailed(_ account: Account) -> Bool {
        if case .failed = signIns[account.id] { return true }
        return false
    }

    private func sessionPath(_ session: String) -> String {
        "/api/providers/oauth/sessions/\(Self.escape(session))"
    }

    private func wait(for account: Account, session: String, auth: AuthSession, limit: Duration) async {
        let deadline = ContinuousClock.now + limit
        let path = "/api/providers/oauth/\(Self.escape(account.id))/poll/\(Self.escape(session))?wait=20"
        while sessions[account.id] == session, ContinuousClock.now < deadline {
            let poll: Poll
            do {
                poll = try await auth.json(Poll.self, path: path, timeout: 40)
            } catch GatewayError.http(status: 404, _) {
                break
            } catch {
                // A dropped connection isn't the end of the sign-in; ask again shortly.
                try? await Task.sleep(for: .seconds(2))
                continue
            }
            guard sessions[account.id] == session else { return }
            switch poll.status {
            case "pending": continue
            case "approved":
                sessions[account.id] = nil
                signIns[account.id] = nil
                notice = String(localized: "Signed in to \(account.name).")
                await refresh()
                return
            case "cancelled":
                sessions[account.id] = nil
                signIns[account.id] = nil
                return
            default:
                sessions[account.id] = nil
                signIns[account.id] = .failed(
                    poll.errorMessage?.nonBlank ?? String(localized: "The sign-in didn't finish. Try again."))
                return
            }
        }
        if sessions[account.id] == session {
            sessions[account.id] = nil
            signIns[account.id] = .failed(String(localized: "The sign-in expired. Try again."))
        }
    }
}
