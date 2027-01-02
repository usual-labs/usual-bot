import ExpoModulesCore
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// The photo library's own picker as a part of a page (`PhotoGrid` in `index.ts`). It runs outside the app,
/// so it needs no permission: the app gets the photos you tick, and never sees the others.
public final class PhotoGridModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PhotoGrid")
    View(PhotoGridView.self) {
      Events("onChoose")
      Prop("limit") { (view: PhotoGridView, limit: Int) in view.limit = limit }
      // What's ticked as it opens; after that the picker keeps count itself.
      Prop("chosen") { (view: PhotoGridView, chosen: [String]) in view.chosen = chosen }
      Prop("gone") { (view: PhotoGridView, gone: [String]) in view.untick(gone) }
    }
  }
}

final class PhotoGridView: ExpoView, PHPickerViewControllerDelegate {
  var limit = 10
  var chosen: [String] = []
  private let onChoose = EventDispatcher()
  private var picker: PHPickerViewController?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil, picker == nil, let page = sequence(first: self as UIResponder, next: \.next).lazy.compactMap({ $0 as? UIViewController }).first else { return }
    // With the library named, each photo has an ID to tick it by next time. Naming it asks for nothing.
    var ask = PHPickerConfiguration(photoLibrary: .shared())
    ask.selection = .continuousAndOrdered
    ask.selectionLimit = limit
    ask.preselectedAssetIdentifiers = chosen
    ask.filter = .any(of: [.images, .videos])
    // As stored: a video is made smaller here anyway, and Photos converting it first would only add a wait.
    ask.preferredAssetRepresentationMode = .current
    ask.disabledCapabilities = [.selectionActions, .stagingArea]
    ask.edgesWithoutContentMargins = .all
    let picker = PHPickerViewController(configuration: ask)
    picker.delegate = self
    page.addChild(picker)
    picker.view.frame = bounds
    picker.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(picker.view)
    picker.didMove(toParent: page)
    self.picker = picker
  }

  func untick(_ gone: [String]) {
    if !gone.isEmpty { picker?.deselectAssets(withIdentifiers: gone) }
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    onChoose(["photos": results.compactMap(PhotoPick.remember)])
  }
}

/// The photos and videos you ticked. Each is fetched after: a long video can take a while to come from iCloud.
@MainActor enum PhotoPick {
  private static var chosen: [String: NSItemProvider] = [:]

  static func remember(_ result: PHPickerResult) -> [String: Any]? {
    guard let id = result.assetIdentifier else { return nil }
    let provider = result.itemProvider
    // One ticked before the picker opened has nothing to give; the app has it already.
    if !provider.registeredTypeIdentifiers.isEmpty { chosen[id] = provider }
    // A Live Photo is a photo.
    let isVideo = provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.image.identifier)
    return ["id": id, "isVideo": isVideo]
  }

  /// A copy of its file. HEIC and TIFF photos come as JPEG, which every model reads.
  static func take(_ id: String) async throws -> [String: Any] {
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
