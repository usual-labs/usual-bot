import Foundation
import SwiftUI
import UniformTypeIdentifiers

#if os(macOS)
    import AppKit
#else
    import Photos
    import UIKit
#endif

/// Copy, and Open in Preview on the Mac or Save to Photos on iPhone, for the picture viewer.
enum PictureActions {
    /// The picture's type, from its name; `nil` when the name doesn't say.
    static func type(of name: String) -> UTType? {
        UTType(filenameExtension: (name as NSString).pathExtension)
    }

    /// Puts the picture on the clipboard as itself, so it pastes as a picture.
    @MainActor static func copy(_ data: Data, name: String) {
        #if os(macOS)
            let pasteboard = NSPasteboard.general
            pasteboard.clearContents()
            if let image = NSImage(data: data) {
                pasteboard.writeObjects([image])
            } else if let type = type(of: name) {
                pasteboard.setData(data, forType: NSPasteboard.PasteboardType(type.identifier))
            }
        #else
            if let type = type(of: name), type.conforms(to: .image) {
                UIPasteboard.general.setData(data, forPasteboardType: type.identifier)
            } else {
                UIPasteboard.general.image = UIImage(data: data)
            }
        #endif
    }

    #if os(macOS)
        /// Opens the picture's file in Preview, or in what opens pictures here when Preview is gone.
        @MainActor static func openInPreview(_ file: URL) {
            let workspace = NSWorkspace.shared
            guard let preview = workspace.urlForApplication(withBundleIdentifier: "com.apple.Preview") else {
                workspace.open(file)
                return
            }
            workspace.open([file], withApplicationAt: preview, configuration: NSWorkspace.OpenConfiguration())
        }
    #endif

    #if os(iOS)
        struct PhotosDenied: LocalizedError {
            var errorDescription: String? {
                String(localized: "Usual Bot can't add to Photos. Allow it in Settings › Privacy & Security › Photos.")
            }
        }

        /// Adds the picture to Photos as it is, without decoding it again. Asks once for leave to
        /// add (not to read the library).
        static func saveToPhotos(_ data: Data) async throws {
            let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard status == .authorized || status == .limited else { throw PhotosDenied() }
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: nil)
            }
        }
    #endif
}
