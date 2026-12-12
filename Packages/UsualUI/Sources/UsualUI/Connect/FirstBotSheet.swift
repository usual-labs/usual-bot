import HermesKit
import SwiftUI

/// "I'm new", signed in: their first Bot (`FirstBotView`), with Not Now for those who'd rather
/// look around first. Making it opens its chat. When Hermes has no model that works, how it should
/// reply comes first (`PowerHermesView`).
struct FirstBotSheet: View {
    let model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Spacer()
                Button("Not Now") { model.requestedFirstBot = false }
                    .buttonStyle(.clickable)
                    .foregroundStyle(Theme.secondaryInk)
                    .keyboardShortcut(.cancelAction)
            }
            .padding(.horizontal, 18)
            .padding(.top, 14)
            if needsModel {
                PowerHermesView(setup: model.modelSetup, isOnline: model.isOnline)
            } else {
                FirstBotView(model: model) { id in
                    model.requestedFirstBot = false
                    model.requestedContactID = id
                }
            }
        }
        .task(id: model.isOnline) { if model.isOnline { await model.modelSetup.refresh() } }
        .background(Theme.window)
        .environment(\.botPictures, model.pictures)
        #if os(macOS)
            .zoomedFrame(width: 480, height: 640)
        #endif
    }

    /// Hermes said it can't reply. A Hermes without that check never asks here.
    private var needsModel: Bool {
        model.modelSetup.phase == .ready && model.modelSetup.notWorking != nil
    }
}
