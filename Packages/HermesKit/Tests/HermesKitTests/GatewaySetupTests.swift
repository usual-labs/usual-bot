import Foundation
import Testing

@testable import HermesKit

@MainActor
@Suite("Setup codes")
struct GatewaySetupTests {
    @Test func aCodeReadsBackItsAddressAndName() throws {
        let address = try GatewayAddress(parsing: "https://hermes.example.com/hermes")
        let setup = GatewaySetup(address: address, name: "Work")
        #expect(setup.url.absoluteString.hasPrefix("usualbot://setup?"))
        #expect(try GatewaySetup(scanned: setup.url.absoluteString) == setup)
        #expect(AppLink(setup.url) == .setup(address: "https://hermes.example.com/hermes", name: "Work"))
    }

    @Test func aCodeHoldsNothingButTheAddressAndName() throws {
        let setup = GatewaySetup(address: try GatewayAddress(parsing: "http://100.101.102.103:9119"), name: nil)
        let items = URLComponents(url: setup.url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        #expect(items.map(\.name) == ["address"])
        // Anything else a link carries, say a token someone added, is never read.
        let padded = try GatewaySetup(
            scanned: "usualbot://setup?address=https%3A%2F%2Fhermes.example.com&token=abc&name=%20Home%20")
        #expect(padded.address.baseURL.absoluteString == "https://hermes.example.com")
        #expect(padded.name == "Home")
    }

    @Test func onlyAWellFormedHTTPAddressIsUsed() {
        #expect(throws: GatewaySetup.Problem.notSetupCode) { try GatewaySetup(scanned: "https://hermes.example.com") }
        #expect(throws: GatewaySetup.Problem.notSetupCode) { try GatewaySetup(scanned: "usualbot://setup") }
        #expect(throws: GatewaySetup.Problem.address(.invalid)) {
            try GatewaySetup(scanned: "usualbot://setup?address=hermes.example.com")
        }
        #expect(throws: GatewaySetup.Problem.address(.invalid)) {
            try GatewaySetup(scanned: "usualbot://setup?address=ftp%3A%2F%2Fhermes.example.com")
        }
        #expect(throws: GatewaySetup.Problem.address(.invalid)) {
            try GatewaySetup(scanned: "usualbot://setup?address=https%3A%2F%2Fme%3Asecret%40hermes.example.com")
        }
        // Plain http on the open internet is refused as it is when typed.
        #expect(throws: GatewaySetup.Problem.address(.insecureHTTP(host: "hermes.example.com"))) {
            try GatewaySetup(scanned: "usualbot://setup?address=http%3A%2F%2Fhermes.example.com")
        }
    }

    @Test func aLongNameIsCut() throws {
        let setup = try GatewaySetup(address: "https://hermes.example.com", name: String(repeating: "a", count: 200))
        #expect(setup.name?.count == GatewaySetup.nameLimit)
    }

    @Test func aLinkAsksFirstAndSaysWhatAddingWouldDo() throws {
        let model = AppModel.demo()
        model.open(URL(string: "usualbot://setup?address=https%3A%2F%2Fhermes.example.com")!)
        let inUse = try #require(model.setupOffer)
        #expect(model.setupChoice(for: inUse) == .inUse)
        #expect(model.isSignedIn)

        let home = try GatewaySetup(address: "https://home.example.com", name: nil)
        #expect(model.setupChoice(for: home) == .switchTo("demo-home"))
        let other = try GatewaySetup(address: "https://other.example.com", name: nil)
        #expect(model.setupChoice(for: other) == .full)

        // On the connect screen, a saved gateway that lost its sign-in signs in again, and the one
        // Cancel goes back to is switched to, not added twice.
        model.session = .signedOut
        #expect(model.setupChoice(for: home) == .add)
        #expect(model.setupChoice(for: other) == .full)
        model.returnGatewayID = "demo-home"
        #expect(model.setupChoice(for: home) == .switchTo("demo-home"))
    }

    @Test func aBadLinkSaysWhyAndOffersNothing() {
        let model = AppModel.demo()
        model.open(URL(string: "usualbot://setup?address=http%3A%2F%2Fhermes.example.com")!)
        #expect(model.setupOffer == nil)
        #expect(model.setupProblem?.contains("https://") == true)
        model.dismissSetup()
        #expect(model.setupProblem == nil)
    }

    @Test func theCodesNameGoesOnlyToItsOwnGateway() throws {
        let model = AppModel.demo()
        let address = try GatewayAddress(parsing: "https://other.example.com")
        model.setupName = (address: address, name: "Lab")
        #expect(model.takeSetupName(for: try GatewayAddress(parsing: "https://else.example.com")) == nil)
        model.setupName = (address: address, name: "Lab")
        #expect(model.takeSetupName(for: address) == "Lab")
        #expect(model.takeSetupName(for: address) == nil)
    }

    @Test func aLinksNameNeverPassesForAnAddress() throws {
        let spoof = try GatewaySetup(
            scanned: "usualbot://setup?address=https%3A%2F%2Fevil.example.net&name=hermes.example.com")
        #expect(spoof.host == "evil.example.net")
        #expect(spoof.name == nil)
        let tricky = try GatewaySetup(address: "https://evil.example.net:8443", name: "Wo\u{202E}rk\nHome\u{0007}")
        #expect(tricky.host == "evil.example.net:8443")
        #expect(tricky.name == "Wo rk Home")
        #expect(GatewaySetup.clean("Mac mini") == "Mac mini")
        #expect(GatewaySetup.clean(" \u{200F}\n ") == nil)
    }
}
