import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
    /// The system camera, returning a photo as JPEG, or a video as a file in
    /// `VideoPreparing.folder`, to be made smaller before it goes.
    struct CameraPicker: UIViewControllerRepresentable {
        enum Taken {
            case photo(Data)
            case video(URL)
        }

        var recordsVideo = false
        /// A recording stops by itself once it couldn't be sent.
        var longestVideo: Double = 0
        let take: (Taken) -> Void
        @Environment(\.dismiss) private var dismiss

        func makeUIViewController(context: Context) -> UIImagePickerController {
            let picker = UIImagePickerController()
            picker.sourceType = .camera
            if recordsVideo {
                picker.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
                // It's made smaller to send; this is what it's made from.
                picker.videoQuality = .typeHigh
                picker.videoMaximumDuration = longestVideo
            }
            picker.delegate = context.coordinator
            return picker
        }

        func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

        func makeCoordinator() -> Coordinator { Coordinator(self) }

        final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
            let parent: CameraPicker
            init(_ parent: CameraPicker) { self.parent = parent }

            func imagePickerController(
                _ picker: UIImagePickerController,
                didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
            ) {
                if let movie = info[.mediaURL] as? URL {
                    // The camera's own file goes when this returns.
                    let copy = VideoPreparing.newFile(extension: movie.pathExtension)
                    if (try? FileManager.default.copyItem(at: movie, to: copy)) != nil { parent.take(.video(copy)) }
                } else if let image = info[.originalImage] as? UIImage,
                    let data = image.jpegData(compressionQuality: 0.85)
                {
                    parent.take(.photo(data))
                }
                parent.dismiss()
            }

            func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
        }
    }
#endif
