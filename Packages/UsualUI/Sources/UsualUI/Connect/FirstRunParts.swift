import Foundation
import SwiftUI

/// The addresses the first-run screens send people to.
enum FirstRunLinks {
    /// Hermes's desktop app for the Mac.
    static let hermesDownload = URL(string: "https://hermes-agent.nousresearch.com/desktop")!
    /// Hermes's own installation guide, for a server.
    static let hermesGuide = URL(string: "https://hermes-agent.nousresearch.com/docs/getting-started/installation")!
    /// Nous Portal, where a Hermes Cloud machine's address is.
    static let nousPortal = URL(string: "https://portal.nousresearch.com/")!
    /// Usual Bot for the Mac: the public TestFlight beta, which the README links to.
    static let macApp = URL(string: "https://testflight.apple.com/join/y1wPqfUH")!
    /// Hermes's installer for Terminal.
    static let installCommand = "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash"
}

/// The top of a first-run screen: Back when there's somewhere to go back to, then a title and one line.
struct FirstRunHeading: View {
    let title: Text
    var line: Text?
    var showsMark = false
    var back: (() -> Void)?

    var body: some View {
        VStack(spacing: 6) {
            if let back {
                // In the page, not over it: the Mac's window buttons sit in the top corner.
                Button(action: back) {
                    Label("Back", systemImage: "chevron.left")
                }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.bottom, 12)
            }
            if showsMark {
                HermesMark().zoomedFrame(width: 96, height: 96).padding(.bottom, 18)
            }
            title
                .scaledFont(size: 22, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            if let line {
                line
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.secondaryInk)
                    .multilineTextAlignment(.center)
            }
        }
        .textCase(nil)
        .frame(maxWidth: .infinity)
        .padding(.top, back == nil ? 32 : 12)
        .padding(.bottom, 8)
    }
}

/// A choice on a first-run screen: a title and one line, read by VoiceOver as one button.
struct FirstRunRow: View {
    let title: Text
    let line: Text

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                title
                    .scaledFont(size: 15, weight: .medium)
                    .foregroundStyle(Theme.ink)
                line
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right")
                .scaledFont(size: 12, weight: .semibold)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        // On the label, not the button: wrapping the button made an element VoiceOver couldn't press.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityValue(line)
    }
}

/// A `FirstRunRow` that does something when chosen.
struct FirstRunButton: View {
    let title: Text
    let line: Text
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            FirstRunRow(title: title, line: line)
        }
        .buttonStyle(.clickable)
    }
}

/// "Not made by Nous Research." at the foot of the first-run screens.
struct IndependentLine: View {
    var body: some View {
        Text("Not made by Nous Research.")
            .frame(maxWidth: .infinity)
            .multilineTextAlignment(.center)
    }
}
