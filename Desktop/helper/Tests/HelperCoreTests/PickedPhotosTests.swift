@testable import HelperCore
import Testing

@Suite struct PickedPhotos {
    @Test func aFileKeepsItsNameAndGetsItsExtension() {
        let file = PhotosLine.File(0, suggested: "IMG_0412", pathExtension: "jpeg")
        #expect(file.file == "0.jpeg")
        #expect(file.name == "IMG_0412.jpeg")
        #expect(PhotosLine.File(1, suggested: "Clip.MOV", pathExtension: "MOV").name == "Clip.MOV")
        #expect(PhotosLine.File(2, suggested: nil, pathExtension: "png").name == "Photo 3.png")
        #expect(PhotosLine.File(3, suggested: "a/b", pathExtension: "png").name == "a-b.png")
    }
}
