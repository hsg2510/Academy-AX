// Fixed renderer: untrusted text enters via stdin only. No WebView or model-provided paths.
import AppKit
import CoreText

struct Report: Decodable {
    let key, title: String
    let blocks: [[String]]
}

let report = try JSONDecoder().decode(Report.self, from: FileHandle.standardInput.readDataToEndOfFile())
let ink = NSColor(srgbRed: 0.10, green: 0.20, blue: 0.28, alpha: 1)
let teal = NSColor(srgbRed: 0.03, green: 0.43, blue: 0.38, alpha: 1)
let muted = NSColor(srgbRed: 0.29, green: 0.40, blue: 0.47, alpha: 1)
let content = NSMutableAttributedString(string: "")

func span(_ text: String, _ size: CGFloat, _ color: NSColor = ink,
          _ weight: NSFont.Weight = .regular, mono: Bool = false) -> NSAttributedString {
    let style = NSMutableParagraphStyle()
    style.lineSpacing = 3.5
    style.paragraphSpacing = mono ? 2 : 8
    style.paragraphSpacingBefore = size > 12 ? 8 : 0
    style.lineBreakMode = .byWordWrapping
    let font = mono ? NSFont.monospacedSystemFont(ofSize: size, weight: weight)
                    : NSFont.systemFont(ofSize: size, weight: weight)
    return NSAttributedString(string: text, attributes: [
        .font: font, .foregroundColor: color, .paragraphStyle: style
    ])
}

content.append(span(report.title + "\n", 23, ink, .bold))
for block in report.blocks {
    guard block.count == 2 else { exit(1) }
    let text = block[1] + "\n"
    switch block[0] {
    case "h2": content.append(span(text, 16, teal, .bold))
    case "h3": content.append(span(text, 13, ink, .semibold))
    case "pre": content.append(span(text, 10, muted, mono: true))
    case "columns": content.append(span(text, 10.5, teal, .semibold, mono: true))
    case "row": content.append(span(text, 10.5, ink, mono: true))
    case "blockquote": content.append(span("│  " + text, 11.5, teal, .medium))
    default: content.append(span(text, 11.5))
    }
}

var box = CGRect(x: 0, y: 0, width: 595, height: 842)
let output = NSMutableData()
guard let consumer = CGDataConsumer(data: output as CFMutableData),
      let context = CGContext(consumer: consumer, mediaBox: &box, nil) else { exit(1) }
let setter = CTFramesetterCreateWithAttributedString(content as CFAttributedString)
let area = CGPath(rect: CGRect(x: 46, y: 65, width: 503, height: 695), transform: nil)

func label(_ text: String, _ x: CGFloat, _ y: CGFloat, _ color: NSColor) {
    context.textPosition = CGPoint(x: x, y: y)
    CTLineDraw(CTLineCreateWithAttributedString(span(text, 10, color, .semibold)), context)
}

var offset = 0
var page = 0
while offset < content.length {
    page += 1
    guard page <= 250 else { exit(1) }
    context.beginPDFPage(nil)
    context.textMatrix = .identity
    context.setFillColor(teal.cgColor)
    context.fill(CGRect(x: 46, y: 776, width: 503, height: 2))
    label("ACADEMY  /  AX", 46, 791, teal)
    label("검토안   ·   " + report.key, 430, 791, muted)
    label("Academy-AX   /   팀 검토용 문서", 46, 35, muted)
    label(String(format: "%03d", page), 527, 35, muted)

    let frame = CTFramesetterCreateFrame(setter, CFRange(location: offset, length: 0), area, nil)
    let amount = CTFrameGetVisibleStringRange(frame).length
    guard amount > 0 else { exit(1) }
    CTFrameDraw(frame, context)
    context.endPDFPage()
    offset += amount
}
context.closePDF()
FileHandle.standardOutput.write(output as Data)
