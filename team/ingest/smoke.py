"""TEAM-FLOW-01. Optional macOS integration test, creates only disposable documents."""

import subprocess
import tempfile
import unittest
from pathlib import Path

from . import audit, ingest_file

FIXTURE = """
import AppKit
import CoreGraphics
import Foundation
let rect = NSRect(x: 0, y: 0, width: 1000, height: 240)
let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: 1000, pixelsHigh: 240, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
    bytesPerRow: 0, bitsPerPixel: 0
)!
func draw(_ text: String) {
    NSColor.white.setFill()
    rect.fill()
    let style: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: 48), .foregroundColor: NSColor.black
    ]
    (text as NSString).draw(at: NSPoint(x: 30,y: 80), withAttributes: style)
}
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
draw("한국어 원장님 Academy Test 2026")
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "test.png"))
var box = rect
let doc = CGContext(URL(fileURLWithPath: "test.pdf") as CFURL, mediaBox: &box, nil)!
doc.beginPDFPage(nil)
NSGraphicsContext.current = NSGraphicsContext(cgContext: doc, flipped: false)
draw("Page one first line")
doc.endPDFPage()
doc.beginPDFPage(nil)
doc.draw(bitmap.cgImage!, in: rect)
doc.endPDFPage()
doc.closePDF()
"""


class Native(unittest.TestCase):
    def test_real_extraction(self):
        """TEAM-FLOW-01 PDFKit text and Korean/English OCR for scanned PDF pages and images."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            subprocess.run(
                ["/usr/bin/swift", "-"], cwd=root, input=FIXTURE, text=True, check=True, timeout=60
            )
            pdf = ingest_file(root, root / "test.pdf")
            image = ingest_file(root, root / "test.png")
            self.assertIn("## 1쪽\nPage one", pdf.text)
            self.assertIn("## 2쪽", pdf.text)
            for row in [pdf, image]:
                self.assertIn("한국어", row.text)
                self.assertIn("Academy", row.text)
            self.assertEqual(audit(root), [])


if __name__ == "__main__":
    unittest.main()
