import Foundation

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
  }

  func show(_ file: URL?, screen: CGRect?) throws {
    // JSON escapes line breaks in filenames. Only the opening message
    // positions the window so that manual moves survive selection changes.
    let message = Selection(
      path: file?.path ?? "",
      screen: screen.map {
        [$0.minX, $0.minY, $0.width, $0.height]
      })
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
