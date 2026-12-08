import HermesKit
import SwiftUI

/// "I'm new", signed in: their first Bot (`FirstBotView`), with Not Now for those who'd rather
/// look around first. Making it opens its chat.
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
            FirstBotView(model: model) { id in
                model.requestedFirstBot = false
                model.requestedContactID = id
            }
        }
        .background(Theme.window)
        .environment(\.botPictures, model.pictures)
        #if os(macOS)
            .zoomedFrame(width: 480, height: 640)
        #endif
    }
}
