import AVFoundation
import UIKit
import Vision
import VisionKit

/// The system's document camera. The pages come back as one PDF, with the words on them, read on this
/// phone, in a text file beside it, so the Bot needn't read the pictures itself.
@MainActor final class DocumentScan: NSObject {
  static let shared = DocumentScan()
  static var isSupported: Bool { VNDocumentCameraViewController.isSupported }
  private var done: CheckedContinuation<[Data], any Error>?

  func run() async throws -> [[String: Any]] {
    guard Self.isSupported, done == nil else { throw PhonePartsFailure(words: "This iPhone’s camera can’t scan right now.") }
    let camera = VNDocumentCameraViewController()
    camera.delegate = self
    try await present(camera)
    let pages = try await withCheckedThrowingContinuation { done = $0 }
    return pages.isEmpty ? [] : try await Self.files(of: pages)
  }

  fileprivate func finish(_ camera: UIViewController, _ result: Result<[Data], any Error>) {
    let waiting = done
    done = nil
    camera.dismiss(animated: true) { waiting?.resume(with: result) }
  }

  nonisolated private static func files(of pages: [Data]) async throws -> [[String: Any]] {
    let folder = URL.temporaryDirectory.appending(path: "scan-\(UUID().uuidString.prefix(8))", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    guard let pdf = pdf(from: pages) else { throw PhonePartsFailure(words: "The scan couldn’t be saved. Try again.") }
    var words: [String] = []
    for page in pages { words.append(await text(on: page)) }
    var files = [try write(pdf, "Scan.pdf", in: folder)]
    let read = textFile(words)
    if !read.isEmpty { files.append(try write(Data(read.utf8), "Scan text.txt", in: folder)) }
    return files
  }

  nonisolated private static func write(_ data: Data, _ name: String, in folder: URL) throws -> [String: Any] {
    let file = folder.appending(path: name)
    try data.write(to: file)
    return ["uri": file.absoluteString, "name": name, "bytes": data.count]
  }

  nonisolated private static func text(on page: Data) async -> String {
    var request = RecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    guard let lines = try? await request.perform(on: page) else { return "" }
    return lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
  }

  /// Each page's words under its number, so the Bot can tell where one ends.
  nonisolated private static func textFile(_ pages: [String]) -> String {
    let found = pages.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    guard found.contains(where: { !$0.isEmpty }) else { return "" }
    guard found.count > 1 else { return found[0] + "\n" }
    return found.enumerated().map { "Page \($0 + 1)\n\n" + ($1.isEmpty ? "(no text found)" : $1) }.joined(separator: "\n\n") + "\n"
  }

  /// Core Graphics keeps a JPEG's own bytes, so the PDF is about the size of its pictures.
  nonisolated private static func pdf(from pages: [Data]) -> Data? {
    let width: CGFloat = 612
    let output = NSMutableData()
    var first = CGRect(x: 0, y: 0, width: width, height: width * 11 / 8.5)
    guard let consumer = CGDataConsumer(data: output as CFMutableData), let context = CGContext(consumer: consumer, mediaBox: &first, nil) else {
      return nil
    }
    for page in pages {
      guard let source = CGImageSourceCreateWithData(page as CFData, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil), image.width > 0
      else { continue }
      var box = CGRect(x: 0, y: 0, width: width, height: width * CGFloat(image.height) / CGFloat(image.width))
      context.beginPDFPage([kCGPDFContextMediaBox as String: NSData(bytes: &box, length: MemoryLayout<CGRect>.size)] as CFDictionary)
      context.draw(image, in: box)
      context.endPDFPage()
    }
    context.closePDF()
    return output as Data
  }
}

extension DocumentScan: @preconcurrency VNDocumentCameraViewControllerDelegate {
  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
    // 0.7 keeps a page's text sharp at about half a megabyte.
    finish(controller, .success((0..<scan.pageCount).compactMap { scan.imageOfPage(at: $0).jpegData(compressionQuality: 0.7) }))
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) { finish(controller, .success([])) }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: any Error) {
    finish(controller, .failure(error))
  }
}

/// The camera for a QR code, full screen, with a line saying what it sees. The app's code decides
/// whether a code is the right one, and closes it.
@MainActor final class CodeScan: NSObject {
  static let shared = CodeScan()
  static var isSupported: Bool { DataScannerViewController.isSupported }
  var found: ((String) -> Void)?
  private var done: CheckedContinuation<Void, Never>?
  private var shown: UINavigationController?
  private let caption = Caption()

  func run(hint: String) async throws {
    guard shown == nil else { return }
    if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined { _ = await AVCaptureDevice.requestAccess(for: .video) }
    guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      throw PhonePartsFailure(words: "Allow the camera in Settings to scan a code, or type the address instead.")
    }
    guard DataScannerViewController.isAvailable else {
      throw PhonePartsFailure(words: "Usual Bot can’t use the camera right now. Type the address instead.")
    }
    let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced, isHighlightingEnabled: true)
    scanner.delegate = self
    scanner.title = "Scan Code"
    scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.close() })
    caption.text = hint
    caption.translatesAutoresizingMaskIntoConstraints = false
    scanner.view.addSubview(caption)
    NSLayoutConstraint.activate([
      caption.centerXAnchor.constraint(equalTo: scanner.view.centerXAnchor),
      caption.bottomAnchor.constraint(equalTo: scanner.view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
      caption.widthAnchor.constraint(lessThanOrEqualTo: scanner.view.widthAnchor, constant: -48),
    ])
    let screen = UINavigationController(rootViewController: scanner)
    screen.modalPresentationStyle = .fullScreen
    shown = screen
    try await present(screen)
    // It can't start before it's on screen.
    try? await Task.sleep(for: .milliseconds(350))
    try? scanner.startScanning()
    await withCheckedContinuation { done = $0 }
  }

  func say(_ words: String) {
    guard caption.text != words else { return }
    caption.text = words
    UIAccessibility.post(notification: .announcement, argument: words)
  }

  func close() {
    guard let screen = shown else { return }
    shown = nil
    (screen.viewControllers.first as? DataScannerViewController)?.stopScanning()
    let waiting = done
    done = nil
    screen.dismiss(animated: true) { waiting?.resume() }
  }
}

extension CodeScan: DataScannerViewControllerDelegate {
  func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
    for case .barcode(let code) in addedItems {
      if let text = code.payloadStringValue { found?(text) }
    }
  }
}

private final class Caption: UILabel {
  private let room = UIEdgeInsets(top: 12, left: 16, bottom: 12, right: 16)

  override init(frame: CGRect) {
    super.init(frame: frame)
    numberOfLines = 0
    textAlignment = .center
    font = .preferredFont(forTextStyle: .subheadline)
    backgroundColor = .secondarySystemBackground
    layer.cornerRadius = 14
    clipsToBounds = true
  }

  required init?(coder: NSCoder) { nil }

  override func drawText(in rect: CGRect) { super.drawText(in: rect.inset(by: room)) }

  override var intrinsicContentSize: CGSize {
    let size = super.intrinsicContentSize
    return CGSize(width: size.width + room.left + room.right, height: size.height + room.top + room.bottom)
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let inner = super.sizeThatFits(CGSize(width: size.width - room.left - room.right, height: size.height))
    return CGSize(width: inner.width + room.left + room.right, height: inner.height + room.top + room.bottom)
  }
}
