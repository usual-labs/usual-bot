import HermesKit
import SwiftUI

/// A newer build is in TestFlight: below the chat list, until you update or say Later. Settings ›
/// About keeps offering it after Later. Once ever, after an update, the same place offers
/// TestFlight's Automatic Updates instead.
struct UpdateBanner: View {
    let update: AppUpdate
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let build = update.available {
            VStack(alignment: .leading, spacing: 8) {
                Text(title(build))
                    .fontWeight(.semibold)
                    .foregroundStyle(Theme.ink)
                HStack(spacing: 8) {
                    Button("Update") { openURL(build.testFlight) }
                        .buttonStyle(.inkProminent)
                    Button("Later", action: update.putOff)
                        .buttonStyle(.clickable(.bordered))
                }
                .controlSize(.small)
            }
            .modifier(BannerGlass())
            .accessibilityElement(children: .contain)
        } else if update.showsUpdatedTip {
            UpdatedTip(update: update)
        }
    }

    private func title(_ build: AppUpdate.Build) -> String {
        if build.version.isEmpty { return String(localized: "A new Usual Bot is out.") }
        if build.isSameVersion { return String(localized: "A newer build of Usual Bot \(build.version) is out.") }
        return String(localized: "Usual Bot \(build.version) is out.")
    }
}

/// After an update, once: TestFlight's Automatic Updates would have made it no taps at all.
private struct UpdatedTip: View {
    let update: AppUpdate
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(title)
                    .fontWeight(.semibold)
                    .foregroundStyle(Theme.ink)
                Spacer(minLength: 8)
                Button("Close", systemImage: "xmark", action: update.dismissTip)
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(Theme.secondaryInk)
                    .macTip("Close", hint: false)
            }
            Text("Want the next one without tapping? Turn on Automatic Updates.")
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
            Button("Show Me", action: showMe)
                .buttonStyle(.inkProminent)
                .controlSize(.small)
        }
        .modifier(BannerGlass())
        // One element for VoiceOver, its two buttons as actions.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(title) Want the next one without tapping? Turn on Automatic Updates."))
        .accessibilityAction(named: "Show Me", showMe)
        .accessibilityAction(named: "Close", update.dismissTip)
    }

    private var title: String {
        let version = update.installedVersionName
        return version.isEmpty ? String(localized: "Updated Usual Bot.") : String(localized: "Updated to \(version).")
    }

    /// You've seen what it was for, so it goes.
    private func showMe() {
        openURL(update.testFlightPage)
        update.dismissTip()
    }
}

private struct BannerGlass: ViewModifier {
    func body(content: Content) -> some View {
        content
            .scaledFont(size: 13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 16))
    }
}
