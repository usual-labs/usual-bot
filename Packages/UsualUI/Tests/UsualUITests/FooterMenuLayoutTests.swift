#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The capsule's menu: its rows' room, and the first row's rule that the gateway's state sits
    /// beside its name only when both fit whole, and goes under it otherwise.
    @MainActor struct FooterMenuLayoutTests {
        /// The menu's width in a 280 pt sidebar: the capsule's.
        private static let width: CGFloat = 215

        private func height(name: String, link: AppModel.Link = .online(.canonical)) throws -> CGFloat {
            let model = AppModel.demo()
            // In memory only: the menu then names `gateway`, as it does before a gateway is saved.
            model.gateways = []
            try #require(model.activeGateway == nil)
            model.link = link
            let menu = FooterMenu(
                model: model, gateway: try GatewayAddress(parsing: "https://\(name)"),
                rows: [.gateways, .routines, .settings], highlighted: nil, hover: { _, _ in }, run: { _ in })
            // At actual size whatever the Mac's zoom: the window's zoom and the type size it rides on.
            let host = NSHostingView(
                rootView: menu.frame(width: Self.width).fixedSize(horizontal: false, vertical: true)
                    .environment(\.windowZoom, .large).environment(\.dynamicTypeSize, .large))
            return host.fittingSize.height
        }

        /// 6 + four 34 pt rows + two 13 pt bands + 6.
        @Test func aNameThatFitsBesideItsStateKeepsOneRow() throws {
            let expected: CGFloat = 6 + 4 * 34 + 2 * 13 + 6
            #expect(try height(name: "home.lan") == expected)
        }

        /// The capsule shows "100.101.102.103:9119" whole at this width; beside "Connected" it was
        /// cut 3 pt short, as a character count let it sit there.
        @Test func aNameThatDoesntFitBesideItsStateGetsItUnder() throws {
            let one = try height(name: "home.lan")
            let long = try height(name: "100.101.102.103:9119")
            #expect(long > one + 10)
        }

        /// A long reason goes under even beside a short name, as it did.
        @Test func aLongOfflineReasonGoesUnder() throws {
            let one = try height(name: "home.lan")
            let offline = try height(
                name: "home.lan", link: .offline("Can't reach your gateway. Check your connection or Tailscale."))
            #expect(offline > one + 10)
        }
    }
#endif
