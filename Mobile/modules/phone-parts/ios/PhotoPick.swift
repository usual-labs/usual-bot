import ExpoModulesCore
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// The photo library's own picker, which needs no permission. What you chose is said at once and
/// each is fetched after: a long video can take a while to come from iCloud.
@MainActor final class PhotoPick: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  static let shared = PhotoPick()
  private var done: CheckedContinuation<[PHPickerResult], Never>?
  private var chosen: [String: NSItemProvider] = [:]

  func run(limit: Int) async throws -> [[String: Any]] {
    guard done == nil else { return [] }
    var ask = PHPickerConfiguration()
    ask.selectionLimit = limit
    ask.filter = .any(of: [.images, .videos])
    // As stored: a video is made smaller here anyway, and Photos converting it first would only add a wait.
    ask.preferredAssetRepresentationMode = .current
    let picker = PHPickerViewController(configuration: ask)
    picker.delegate = self
    picker.presentationController?.delegate = self
    try await present(picker)
    return await withCheckedContinuation { done = $0 }.map { result in
      let id = UUID().uuidString
      chosen[id] = result.itemProvider
      // A Live Photo is a photo.
      let isVideo = result.itemProvider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) && !result.itemProvider.hasItemConformingToTypeIdentifier(UTType.image.identifier)
      return ["id": id, "isVideo": isVideo]
    }
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    finish(results)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish([]) }

  private func finish(_ results: [PHPickerResult]) {
    done?.resume(returning: results)
    done = nil
  }

  func forget(_ id: String) { chosen[id] = nil }

  /// A copy of its file. HEIC and TIFF photos come as JPEG, which every model reads.
  func take(_ id: String) async throws -> [String: Any] {
    guard let provider = chosen.removeValue(forKey: id) else { throw PhonePartsFailure(words: "That isn’t there any more. Choose it again.") }
    let types = provider.registeredTypeIdentifiers.compactMap(UTType.init)
    let isVideo = !types.contains { $0.conforms(to: .image) }
    guard let type = types.first(where: { $0.conforms(to: isVideo ? .movie : .image) }) else { throw PhonePartsFailure(words: "Usual Bot can’t open that one.") }
    let copy: URL = try await withCheckedThrowingContinuation { continuation in
      _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { file, error in
        // Photos deletes its own once this returns.
        continuation.resume(
          with: Result {
            guard let file else { throw error ?? CocoaError(.fileReadNoSuchFile) }
            let kept = try Videos.newFile(type.preferredFilenameExtension ?? file.pathExtension)
            try FileManager.default.copyItem(at: file, to: kept)
            return kept
          })
      }
    }
    let file = type.conforms(to: .heic) || type.conforms(to: .heif) || type.conforms(to: .tiff) ? await Self.asJPEG(copy) : copy
    return ["uri": file.absoluteString, "name": file.lastPathComponent, "bytes": (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0]
  }

  /// Keeps which way up it is and what the camera wrote in it.
  nonisolated private static func asJPEG(_ file: URL) async -> URL {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let place = try? Videos.newFile("jpg"),
      let made = CGImageDestinationCreateWithURL(place as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
    else { return file }
    CGImageDestinationAddImageFromSource(made, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
    guard CGImageDestinationFinalize(made) else { return file }
    try? FileManager.default.removeItem(at: file)
    return place
  }
}
