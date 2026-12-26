import Foundation
import AppKit
import PDFKit
import Vision
import ImageIO

enum Invalid: Error { case unreadable }

func recognize(_ image: CGImage) throws -> String {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ko-KR", "en-US"]
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    try handler.perform([request])
    return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

func readPage(_ page: PDFPage) throws -> String {
    let text = (page.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if !text.isEmpty { return text }
    let thumbnail = page.thumbnail(of: NSSize(width: 2400, height: 2400), for: .mediaBox)
    guard let image = thumbnail.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        throw Invalid.unreadable
    }
    return try recognize(image)
}

func output(_ data: Data) throws -> String {
    if data.starts(with: Data("%PDF-".utf8)) {
        guard let pdf = PDFDocument(data: data), !pdf.isLocked, pdf.allowsCopying,
              (1...500).contains(pdf.pageCount) else { throw Invalid.unreadable }
        var sections: [String] = []
        var n = 0
        for i in 0..<pdf.pageCount {
            let text = try autoreleasepool { () -> String in
                guard let page = pdf.page(at: i) else { throw Invalid.unreadable }
                return try readPage(page)
            }
            n += text.utf8.count
            guard n < 2_000_000 else { throw Invalid.unreadable }
            sections.append("## \(i + 1)쪽\n" + (text.isEmpty ? "[텍스트 미검출]" : text))
        }
        guard n > 0 else { throw Invalid.unreadable }
        return sections.joined(separator: "\n\n")
    }
    let options = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                   kCGImageSourceCreateThumbnailWithTransform: true,
                   kCGImageSourceThumbnailMaxPixelSize: 3200] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else {
        throw Invalid.unreadable
    }
    return try recognize(image)
}

do {
    print(try output(FileHandle.standardInput.readDataToEndOfFile()))
} catch { exit(1) }
