import HermesKit
import SwiftUI

/// Find your Hermes's machines: on iPhone those on your tailnet, or the switch that turns on
/// built-in Tailscale to look there (`options`); on the Mac, this Mac's, when it answers. The Mac
/// can't read Tailscale's machine list, so it has no tailnet section.
struct HermesList<Options: View>: View {
    let finder: HermesFinder?
    let connect: (FoundHermes) -> Void
    @ViewBuilder let options: () -> Options

    var body: some View {
        #if os(iOS)
            Section {
                if let finder, finder.isAvailable {
                    machines(finder)
                } else {
                    options()
                }
            } header: {
                Text("On your tailnet")
            }
        #else
            if let finder, !finder.found.isEmpty {
                Section {
                    ForEach(finder.found) { found in FoundHermesRow(found: found) { connect(found) } }
                } header: {
                    Text("On this Mac")
                }
            }
        #endif
    }

    @ViewBuilder private func machines(_ finder: HermesFinder) -> some View {
        if !finder.found.isEmpty {
            ForEach(finder.found) { found in FoundHermesRow(found: found) { connect(found) } }
        } else if finder.isSearching || !finder.hasSearched {
            HStack(spacing: 10) {
                ProgressView().controlSize(.small)
                Text("Looking for Hermes…").foregroundStyle(Theme.secondaryInk)
            }
            .accessibilityElement(children: .combine)
        } else {
            HStack {
                Text("No Hermes answered on your tailnet.").foregroundStyle(Theme.secondaryInk)
                Spacer(minLength: 8)
                Button("Look Again", action: finder.look)
                    .buttonStyle(.clickable(.borderless))
            }
        }
    }
}

/// One Hermes the app found: its name, its version and Connect. VoiceOver reads it as one button.
/// One the app can't sign in to says what to change in Hermes instead.
struct FoundHermesRow: View {
    let found: FoundHermes
    let connect: () -> Void

    var body: some View {
        if found.canSignIn {
            Button(action: connect) { label }
                .buttonStyle(.clickable(.plain))
        } else {
            label
        }
    }

    private var label: some View {
        HStack(spacing: 12) {
            Image(systemName: "desktopcomputer")
                .font(.body)
                .foregroundStyle(Theme.ink)
                .frame(width: 32, height: 32)
                .background(Theme.selection, in: RoundedRectangle(cornerRadius: 9))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(found.name)
                    .scaledFont(size: 15, weight: .medium)
                    .foregroundStyle(Theme.ink)
                Text(detail)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if found.canSignIn {
                Text("Connect")
                    .scaledFont(size: 14, weight: .semibold)
                    .foregroundStyle(Theme.primaryInk)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
                    .background(Theme.primary, in: Capsule())
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var detail: String {
        let version = found.version.map { String(localized: "Hermes \($0)") } ?? String(localized: "Hermes")
        guard !found.canSignIn else { return version }
        // No sign-in means Web Access is off; a sign-in without the app's flow is an older Hermes.
        let fix =
            found.answer.signInRequired
            ? String(localized: "Update Hermes to connect") : String(localized: "Turn on Web Access in Hermes")
        return "\(version) · \(fix)"
    }
}
