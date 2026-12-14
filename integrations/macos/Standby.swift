import Foundation
import ImageIO
import UniformTypeIdentifiers

// Read only the header, off the event tap and off the main thread.
func imageSize(_ file: URL?) -> [CGFloat]? {
  guard let file, UTType(filenameExtension: file.pathExtension)?.conforms(to: .image) == true,
    let source = CGImageSourceCreateWithURL(file as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
    let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    let width = info[kCGImagePropertyPixelWidth] as? CGFloat,
    let height = info[kCGImagePropertyPixelHeight] as? CGFloat,
    width > 0, height > 0
  else { return nil }
  let orientation = info[kCGImagePropertyOrientation] as? Int ?? 1
  return (5...8).contains(orientation) ? [height, width] : [width, height]
}

/// The child has no file until a selection is sent. No listening
/// socket, clipboard or temporary file is needed to pass the selection.
final class Standby {
  private let child = Process()
  private let input = Pipe()
  private let output = Pipe()
  private(set) var selection: URL?
  var followsFinder = false
  var onExit: (() -> Void)?
  var running: Bool { child.isRunning }
  var onStage: ((String) -> Void)?

  init() throws {
    child.executableURL =
      embedded
      ? Bundle(url: parentApp)?.executableURL
      : Bundle.main.bundleURL
        .appendingPathComponent("Contents/Helpers/Lupia Preview.app/Contents/MacOS/LupiaPreview")
    child.arguments = ["--finder-preview"]
    child.standardInput = input
    child.standardOutput = output
    child.terminationHandler = { [weak self] _ in
      DispatchQueue.main.async { self?.onExit?() }
    }
    try child.run()
    output.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let data = handle.availableData
      if data.isEmpty {
        handle.readabilityHandler = nil
        return
      }
      DispatchQueue.main.async {
        for line in String(decoding: data, as: UTF8.self).split(separator: "\n") {
          self?.onStage?(String(line))
        }
      }
    }
  }

  private struct Selection: Encodable {
    let path: String
    let screen: [CGFloat]?
    let origin: [CGFloat]?
    let image: [CGFloat]?
  }

  func show(_ file: URL?, screen: CGRect?, origin: CGPoint?, image: [CGFloat]?) throws {
    // JSON escapes line breaks in filenames. Only the opening message
    // positions the window so that manual moves survive selection changes.
    let message = Selection(
      path: file?.path ?? "",
      screen: screen.map {
        [$0.minX, $0.minY, $0.width, $0.height]
      }, origin: origin.map { [$0.x, $0.y] }, image: image)
    var frame = try JSONEncoder().encode(message)
    frame.append(10)
    try input.fileHandleForWriting.write(contentsOf: frame)
    selection = file
  }

  deinit {
    output.fileHandleForReading.readabilityHandler = nil
    try? input.fileHandleForWriting.close()
  }
}
