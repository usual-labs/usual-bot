import Foundation
import Testing

@testable import HermesKit

/// Shaped like `methods_vault.py`'s `vault.list`. Secret-looking test values are made up.
private let saved = VaultItem(
    id: "vault_1", kind: "login", label: "Example", origin: "https://example.com", identifier: "me@example.com",
    identifierType: "email", hasOtp: true)

private let listing: JSONValue = [
    "items": [
        [
            "id": "vault_1", "kind": "login", "label": "Example", "origin": "https://example.com",
            "identifier": "me@example.com", "identifier_type": "email", "has_otp": true, "backend": "local",
        ]
    ]
]

/// The edit form for `saved`: as it starts, apart from what's passed.
private func loginEdit(
    label: String = "Example", origin: String = "https://example.com",
    identifierType: VaultDraft.IdentifierType = .email, identifier: String = "me@example.com", password: String = "",
    authenticatorKey: String = ""
) -> VaultEdit {
    VaultEdit(
        item: saved,
        draft: .login(
            label: label, origin: origin, identifierType: identifierType, identifier: identifier, password: password,
            authenticatorKey: authenticatorKey))
}

@MainActor
struct VaultEditTests {
    private func make(unencrypted: Bool = false) async -> (VaultList, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return (VaultList(profile: "scout", channel: { channel }, gatewayIsUnencrypted: { unencrypted }), gateway)
    }

    private func reload(_ list: VaultList, _ gateway: ScriptedGateway, first: Int) async throws {
        _ = try await gateway.answer(first, method: "vault.list", result: listing)
        _ = try await gateway.answer(first + 1, method: "vault.sources", result: ["sources": []])
    }

    @Test func onlyChangedFieldsAreSent() {
        #expect(!loginEdit().isComplete)
        #expect(loginEdit(label: "Renamed").params == ["id": "vault_1", "label": "Renamed"])
        #expect(
            loginEdit(origin: "mail.example.com").params == ["id": "vault_1", "origin": "https://mail.example.com"])
        #expect(
            loginEdit(identifierType: .username, identifier: "me").params == [
                "id": "vault_1", "secret": ["identifier_type": "username", "identifier": "me"],
            ])
        #expect(loginEdit(password: "new-test").params == ["id": "vault_1", "secret": ["password": "new-test"]])
    }

    @Test func anEmptyPasswordIsLeftOut() {
        let edit = loginEdit(label: "Renamed", password: "", authenticatorKey: " ")
        #expect(edit.isComplete)
        #expect(edit.params["secret"] == nil)
        #expect(!edit.carriesSecret)
        #expect(loginEdit(password: "new-test").carriesSecret)
    }

    @Test func aLoginStillNeedsANameSiteAndUsername() {
        #expect(!loginEdit(label: " ").isComplete)
        #expect(!loginEdit(label: "Renamed", origin: "").isComplete)
        #expect(!loginEdit(label: "Renamed", identifier: "").isComplete)
    }

    @Test func aCardSendsOnlyWhatWasTyped() {
        let card = VaultItem(id: "vault_2", kind: "payment", label: "Card")
        let edit = VaultEdit(
            item: card, draft: .payment(label: "Card", cardNumber: "", expMonth: "01", expYear: "2031", cvc: ""))
        #expect(edit.params == ["id": "vault_2", "secret": ["exp_month": "01", "exp_year": "2031"]])
        #expect(edit.carriesSecret)
        let untouched = VaultEdit(
            item: card, draft: .payment(label: "Card", cardNumber: "", expMonth: "", expYear: "", cvc: ""))
        #expect(!untouched.isComplete)
    }

    @Test func anEditDoesntPrintItsValues() {
        let edit = loginEdit(password: "hunter2-test")
        #expect("\(edit)" == "VaultEdit(vault_1)")
        #expect(!String(reflecting: edit).contains("hunter2-test"))
    }

    @Test func updatesTheProfilesItemAndReloads() async throws {
        let (list, gateway) = await make()
        async let done = list.update(loginEdit(label: "Renamed", password: "new-test"))
        let params = try await gateway.answer(0, method: "vault.update", result: ["id": "vault_1"])
        try await reload(list, gateway, first: 1)

        #expect(await done)
        #expect(
            params == [
                "profile": "scout", "id": "vault_1", "label": "Renamed", "secret": ["password": "new-test"],
            ])
        #expect(list.editing == .available)
        #expect(list.problem == nil)
    }

    @Test func anOlderHermesHidesEditAndSaysSo() async throws {
        let (list, gateway) = await make()
        async let done = list.update(loginEdit(label: "Renamed"))
        _ = try await gateway.answer(0, method: "vault.update", error: (-32601, "unknown method: vault.update"))

        #expect(await done == false)
        #expect(list.editing == .needsUpdate)
        #expect(list.problem == "Editing needs Hermes 1.0.")
    }

    @Test func aRefusedEditKeepsSecretsOutOfTheProblem() async throws {
        let (list, gateway) = await make()
        async let done = list.update(loginEdit(password: "hunter2-test"))
        _ = try await gateway.answer(0, method: "vault.update", error: (5095, "rejected hunter2-test"))

        #expect(await done == false)
        #expect(list.problem?.contains("hunter2-test") == false)
        #expect(list.editing == .unknown)
    }

    @Test func checkingAsksWithNoIdAndReadsTheAnswer() async throws {
        let (list, gateway) = await make()
        async let older: Void = list.checkEditing()
        let params = try await gateway.answer(0, method: "vault.update", error: (-32601, "unknown method"))
        await older
        #expect(params == ["profile": "scout", "id": ""])
        #expect(list.editing == .needsUpdate)

        // Hermes was updated: a later visit asks again.
        async let newer: Void = list.checkEditing()
        _ = try await gateway.answer(1, method: "vault.update", error: (5095, "id is required"))
        await newer
        #expect(list.editing == .available)

        await list.checkEditing()
        #expect(gateway.socket.sent.count == 2)
    }

    @Test func anUnencryptedAddressSendsNoNewSecretWithoutYourSaySo() async throws {
        let (list, gateway) = await make(unencrypted: true)
        #expect(await list.update(loginEdit(password: "new-test")) == false)
        #expect(gateway.socket.sent.isEmpty)

        async let renamed = list.update(loginEdit(label: "Renamed"))
        _ = try await gateway.answer(0, method: "vault.update", result: ["id": "vault_1"])
        try await reload(list, gateway, first: 1)
        #expect(await renamed)
    }

    #if DEBUG
        @Test func theDemoEditsInPlace() async {
            let list = VaultList.sample(items: [saved])
            #expect(list.editing == .available)
            #expect(await list.update(loginEdit(label: "Renamed", identifierType: .username, identifier: "me")))
            let item = list.items[0]
            #expect(item.label == "Renamed")
            #expect(item.identifier == "me" && item.identifierType == "username")
            #expect(item.origin == "https://example.com" && item.hasOtp == true)
        }

        @Test func recordedFramesBlankTheSecret() {
            #expect(
                FrameRecorder.redacted([
                    "method": "vault.update", "params": ["id": "vault_1", "secret": ["password": "typed"]],
                ])
                    == ["method": "vault.update", "params": ["id": "vault_1", "secret": ""]])
        }
    #endif
}
