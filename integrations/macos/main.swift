import AppKit
import ApplicationServices

// A session-only Finder integration. Never install a session-wide keyboard tap.
private let finderID = "com.apple.finder"
let parentApp = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
  .deletingLastPathComponent().deletingLastPathComponent()
let embedded = Bundle(url: parentApp)?.bundleIdentifier == "de.tbuck.pdfpreview"
private let lupiaURL = embedded ? parentApp : URL(fileURLWithPath: "/Applications/Lupia.app")
private let german = Locale.preferredLanguages.first?.hasPrefix("de") == true
private func tr(_ de: String, _ en: String) -> String { german ? de : en }

private func supports(_ url: URL) -> Bool {
  guard url.isFileURL,
    let values = try? url.resourceValues(forKeys: [
      .isRegularFileKey, .isSymbolicLinkKey, .isAliasFileKey, .isDirectoryKey, .isPackageKey, .isHiddenKey,
    ]), values.isAliasFile != true, values.isSymbolicLink != true
  else { return false }
  if values.isDirectory == true {
    return (values.isPackage != true || url.pathExtension.lowercased() == "rtfd") && values.isHidden != true && !url.lastPathComponent.hasPrefix(".")
  }
  return values.isRegularFile == true && values.isHidden != true
}

private func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
  AXUIElementSetMessagingTimeout(element, 0.035)
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else {
    return nil
  }
  return value
}

// nil means Finder is editing text or the query failed. In either case
// do not intercept a keystroke or replace the current document.
private enum FinderSelection {
  case empty, multiple, missingURL, unsupported, quickLook
  case selected(URL, AXUIElement)
  var file: URL? {
    if case .selected(let url, _) = self { return url }
    return nil
  }
  var reason: String {
    switch self {
    case .empty: return tr("Keine Auswahl", "No selection")
    case .multiple: return tr("Mehrfachauswahl", "Multiple selection")
    case .missingURL: return tr("Dateipfad fehlt", "File path unavailable")
    case .unsupported: return tr("Nicht unterstütztes Format", "Unsupported format")
    case .quickLook: return tr("Quick Look ist geöffnet", "Quick Look is open")
    case .selected: return ""
    }
  }
}

private struct SelectionReader {
  let attribute: (AXUIElement, String) -> CFTypeRef?

  func lostWindow(in finder: AXUIElement, previous: AXUIElement) -> Bool {
    // Only repair a stale, unlisted Finder window. A different live window,
    // a sheet, the desktop, or a rename field is a legitimate focus change.
    guard let current = element(finder, kAXFocusedWindowAttribute),
      !CFEqual(current, previous),
      attribute(current, kAXSubroleAttribute) as? String == kAXStandardWindowSubrole,
      attribute(current, kAXIdentifierAttribute) as? String == "FinderWindow",
      let windows = attribute(finder, kAXWindowsAttribute) as? [AXUIElement],
      let front = windows.first, CFEqual(front, previous),
      !windows.contains(where: { CFEqual($0, current) }),
      attribute(previous, kAXIdentifierAttribute) as? String == "FinderWindow",
      attribute(previous, kAXMinimizedAttribute) as? Bool == false
    else { return false }
    return selection(in: finder, focusOnly: true) != nil
  }

  func restoreWindow(in finder: AXUIElement, previous: AXUIElement) {
    guard lostWindow(in: finder, previous: previous),
      NSWorkspace.shared.frontmostApplication?.bundleIdentifier == finderID
    else { return }
    AXUIElementSetMessagingTimeout(previous, 0.035)
    AXUIElementSetAttributeValue(previous, kAXMainAttribute as CFString, kCFBooleanTrue)
  }

  func element(_ parent: AXUIElement, _ key: String) -> AXUIElement? {
    guard let value = attribute(parent, key), CFGetTypeID(value) == AXUIElementGetTypeID() else {
      return nil
    }
    return (value as! AXUIElement)
  }

  func bounds(_ item: AXUIElement) -> CGRect? {
    guard let position = attribute(item, kAXPositionAttribute),
      CFGetTypeID(position) == AXValueGetTypeID(),
      let size = attribute(item, kAXSizeAttribute), CFGetTypeID(size) == AXValueGetTypeID()
    else { return nil }
    var rect = CGRect.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &rect.origin),
      AXValueGetValue(size as! AXValue, .cgSize, &rect.size), !rect.isEmpty
    else { return nil }
    return rect
  }

  func anchor(_ item: AXUIElement, in finder: AXUIElement) -> CGRect? {
    bounds(item) ?? element(finder, kAXFocusedWindowAttribute).flatMap(bounds)
  }

  // Finder exposes icons directly, but a list row may carry its URL on a child.
  func fileURL(_ item: AXUIElement, depth: Int = 0) -> URL? {
    let value = attribute(item, kAXURLAttribute)
    if let url = (value as? URL) ?? (value as? String).flatMap({ URL(string: $0) }), url.isFileURL {
      // Finder can expose a file reference (/.file/id=…) without its extension.
      return (url as NSURL).isFileReferenceURL() ? (url as NSURL).filePathURL : url
    }
    guard depth < 3, let children = attribute(item, kAXChildrenAttribute) as? [AXUIElement] else {
      return nil
    }
    for child in children.prefix(8) {
      if let url = fileURL(child, depth: depth + 1) { return url }
    }
    return nil
  }

  func selection(in finder: AXUIElement, focusOnly: Bool = false) -> FinderSelection? {
    if let window = element(finder, kAXFocusedWindowAttribute),
      attribute(window, kAXSubroleAttribute) as? String == "Quick Look" {
      return .quickLook
    }
    guard let focus = element(finder, kAXFocusedUIElementAttribute) else { return nil }
    let allowed: Set<String> = [
      "AXList", "AXOutline", "AXTable", "AXBrowser", "AXGrid", "AXGroup",
      "AXRow", "AXCell", "AXImage", "AXScrollArea", "AXStaticText", "AXLayoutArea",
    ]
    // Closing a preview only requires a file-list focus. A network volume
    // or an in-flight selection change must not send Space to Quick Look.
    if focusOnly {
      guard let role = attribute(focus, kAXRoleAttribute) as? String, allowed.contains(role) else {return nil}
      return .empty
    }
    var current = focus
    var empty: FinderSelection?
    var focusedRow: AXUIElement?
    for _ in 0..<7 {
      guard let role = attribute(current, kAXRoleAttribute) as? String, allowed.contains(role)
      else {
        break
      }
      if ["AXRow", "AXCell", "AXImage"].contains(role), focusedRow == nil {
        focusedRow = current
      }
      // A group inside a Finder column can expose an empty selection even
      // though its enclosing list has a selected child. Rows and children
      // can also coexist, with only one populated.
      var missingURL = false
      for key in [kAXSelectedRowsAttribute, kAXSelectedChildrenAttribute] {
        guard let items = attribute(current, key) as? [AXUIElement] else { continue }
        if items.isEmpty {
          empty = .empty
          continue
        }
        // Never replace a real multiple selection with one of its ancestors.
        guard items.count == 1 else { return .multiple }
        // A selected row may still be loading while the list already exposes
        // the selected file as a child. Only try the other view of this list.
        guard let url = fileURL(items[0]) else { missingURL = true; continue }
        return supports(url) ? .selected(url, items[0]) : .unsupported
      }
      if missingURL { return .missingURL }
      guard let next = element(current, kAXParentAttribute) else { break }
      current = next
    }
    // After navigating, Finder sometimes moves focus to the selected row
    // before repopulating AXSelectedRows. Never reuse a previous path.
    if let row = focusedRow, attribute(row, kAXSelectedAttribute) as? Bool == true,
      let url = fileURL(row) {
      return supports(url) ? .selected(url, row) : .unsupported
    }
    return empty
  }
}

private let reader = SelectionReader(attribute: attribute)

// AX coordinates start at the upper left of the primary screen. AppKit
// uses its lower left, even for screens above or to the left of it.
private func screenIndex(anchor: CGRect?, pointer: CGPoint, screens: [CGRect]) -> Int? {
  guard let primary = screens.first else { return nil }
  if var rect = anchor {
    rect.origin.y = primary.maxY - rect.maxY
    var best: Int?
    var area: CGFloat = 0
    for (index, screen) in screens.enumerated() {
      let overlap = screen.intersection(rect)
      if !overlap.isEmpty && overlap.width * overlap.height > area {
        area = overlap.width * overlap.height
        best = index
      }
    }
    if let best { return best }
  }
  return screens.firstIndex(where: { $0.contains(pointer) }) ?? 0
}

private func visibleScreen(_ anchor: CGRect?) -> CGRect? {
  let screens = NSScreen.screens
  let index = screenIndex(
    anchor: anchor, pointer: NSEvent.mouseLocation, screens: screens.map(\.frame))
  return index.map { screens[$0].visibleFrame }
}

// Only the selected item is a valid animation source, never the whole Finder window.
private func animationOrigin(_ item: CGRect?, primaryTop: CGFloat) -> CGPoint? {
  guard let item, !item.isEmpty else { return nil }
  let x = item.width > item.height * 3 ? item.minX + min(32, item.height) : item.midX
  return CGPoint(x: x, y: primaryTop - item.midY)
}

// Consume a handled key through release. Otherwise closing on key-down
// can pass a repeat or the matching key-up straight through to Quick Look.
private struct KeyPresses {
  private var held = Set<Int64>()
  mutating func consume(_ key: Int64, up: Bool, repeating: Bool, handle: () -> Bool) -> Bool {
    if up { return held.remove(key) != nil }
    if repeating { return held.contains(key) }
    held.remove(key)
    guard handle() else { return false }
    held.insert(key)
    return true
  }
}

private func unmodified(_ flags: CGEventFlags) -> Bool {
  flags.intersection([
    .maskShift, .maskControl, .maskAlternate, .maskCommand, .maskSecondaryFn,
  ]).isEmpty
}

// Finder and file providers may block on network I/O. Never hold up keyboard
// delivery beyond the budget. A late result cannot launch a preview.
private final class SelectionLookup {
  static let queue = DispatchQueue(label: "finder-selection", qos: .userInteractive)
  // Closing must not wait behind image metadata or a slow file provider.
  private static let shortcutQueue = DispatchQueue(label: "finder-shortcut", qos: .userInteractive)
  private var result: FinderSelection?
  private(set) var window: AXUIElement?
  private(set) var timedOut = false

  func resolve(_ finder: AXUIElement, closing: Bool, previous: AXUIElement?) -> FinderSelection? {
    let task = DispatchWorkItem {
      if !closing, let previous {
        reader.restoreWindow(in: finder, previous: previous)
      }
      self.window = reader.element(finder, kAXFocusedWindowAttribute)
      self.result = reader.selection(in: finder, focusOnly: closing)
      if closing && self.result != nil { return }
      // Retry transient AX snapshots within the original time budget. Do not
      // guess a selection while editing text or when a folder is selected.
      switch self.result {
      case .empty, .missingURL, nil:
        Thread.sleep(forTimeInterval: 0.008)
        self.result = reader.selection(in: finder, focusOnly: closing)
      default: break
      }
    }
    Self.shortcutQueue.async(execute: task)
    guard task.wait(timeout: .now() + .milliseconds(90)) == .success else {
      task.cancel()
      timedOut = true
      return nil
    }
    return result
  }
}

// Observe only the foreground Finder for the lifetime of an open preview.
// Some Finder views omit selection notifications. A low-rate reconciliation
// handles those views without blocking the keyboard event tap.
private final class SelectionWatch {
  private let finder: AXUIElement
  private let change: (FinderSelection, Double, [CGFloat]?) -> Void
  private var lastFile: URL?
  private var observer: AXObserver?
  private var fallback: Timer?
  private var pending: Timer?
  private var busy = false
  private var again = false

  init(finder: AXUIElement, pid: pid_t, initial: URL?, change: @escaping (FinderSelection, Double, [CGFloat]?) -> Void) {
    self.finder = finder
    self.change = change
    lastFile = initial
    var source: AXObserver?
    let callback: AXObserverCallback = { _, _, _, context in
      guard let context else { return }
      Unmanaged<SelectionWatch>.fromOpaque(context).takeUnretainedValue().schedule()
    }
    if AXObserverCreate(pid, callback, &source) == .success, let source {
      observer = source
      let context = Unmanaged.passUnretained(self).toOpaque()
      for name in [
        kAXSelectedChildrenChangedNotification, kAXSelectedRowsChangedNotification,
        kAXFocusedUIElementChangedNotification, kAXFocusedWindowChangedNotification,
        kAXWindowCreatedNotification,
      ] {
        AXObserverAddNotification(source, finder, name as CFString, context)
      }
      CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(source), .commonModes)
    }
    fallback = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
      self?.refresh()
    }
    schedule()
  }

  private func schedule() {
    guard pending == nil else { return }
    pending = Timer.scheduledTimer(withTimeInterval: 0.025, repeats: false) { [weak self] _ in
      self?.pending = nil
      self?.refresh()
    }
  }

  private func refresh() {
    guard !busy else {
      again = true
      return
    }
    busy = true
    let start = ProcessInfo.processInfo.systemUptime
    SelectionLookup.queue.async { [weak self, finder, lastFile] in
      let next = reader.selection(in: finder)
      let size = next?.file != lastFile ? imageSize(next?.file) : nil
      DispatchQueue.main.async {
        guard let self else { return }
        self.busy = false
        if let next {
          self.lastFile = next.file
          self.change(next, start, size)
        }
        if self.again {
          self.again = false
          self.schedule()
        }
      }
    }
  }

  deinit {
    fallback?.invalidate()
    pending?.invalidate()
    if let observer {
      CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes)
    }
  }
}

private final class Agent: NSObject, NSApplicationDelegate {
  private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  private var tap: CFMachPort?
  private var target: pid_t?
  private var finder: AXUIElement?
  private var fileWindow: AXUIElement?
  private var keys = KeyPresses()
  private var paused = false
  private var opening = false
  private var request = 0
  private var waiting: Timer?
  private var permissionWasGranted = false
  private var standby: Standby?
  private var active: Standby?
  private var timing = ""
  private var watch: SelectionWatch?
  private var warmingFailed = false
  private var preparingNext = false

  func applicationDidFinishLaunching(_ notification: Notification) {
    signal(SIGPIPE, SIG_IGN)
    item.button?.toolTip = "Lupia · Finder"
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(update),
      name: NSWorkspace.didActivateApplicationNotification, object: nil)
    update()
    if !AXIsProcessTrusted() {
      let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true]
      _ = AXIsProcessTrustedWithOptions(options as CFDictionary)
      waiting = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
        if AXIsProcessTrusted() {
          self?.waiting?.invalidate()
          self?.update()
        }
      }
    }
  }

  private func disconnect() {
    watch = nil
    keys = KeyPresses()
    if let tap { CFMachPortInvalidate(tap) }
    tap = nil
    target = nil
    finder = nil
  }

  private func prepare() {
    guard !paused, !warmingFailed, !preparingNext, AXIsProcessTrusted(), standby?.running != true
    else { return }
    do { standby = try Standby() } catch { warmingFailed = true }
  }

  @objc func update() {
    let trusted = AXIsProcessTrusted()
    if trusted { permissionWasGranted = true }
    if !trusted && permissionWasGranted { paused = true }
    if paused || !trusted {
      standby = nil
      active = nil
    } else {
      prepare()
    }
    let front = NSWorkspace.shared.frontmostApplication
    let isFinder = front?.bundleIdentifier == finderID
    if paused || !trusted || !isFinder || target != front?.processIdentifier { disconnect() }
    if trusted && !paused && isFinder, let front, tap == nil {
      let pid = front.processIdentifier
      let app = AXUIElementCreateApplication(pid)
      AXUIElementSetMessagingTimeout(app, 0.06)
      let callback: CGEventTapCallBack = { _, type, event, context in
        guard let context else { return Unmanaged.passUnretained(event) }
        let agent = Unmanaged<Agent>.fromOpaque(context).takeUnretainedValue()
        if type == .tapDisabledByTimeout {
          if let tap = agent.tap, !agent.paused { CGEvent.tapEnable(tap: tap, enable: true) }
        } else if type == .tapDisabledByUserInput {
          agent.paused = true
          DispatchQueue.main.async { agent.update() }
        } else if type == .keyDown || type == .keyUp {
          let key = event.getIntegerValueField(.keyboardEventKeycode)
          guard key == 49 || key == 53 else { return Unmanaged.passUnretained(event) }
          let repeating = event.getIntegerValueField(.keyboardEventAutorepeat) != 0
          let consumed = agent.keys.consume(key, up: type == .keyUp, repeating: repeating) {
            guard unmodified(event.flags), key == 49 || agent.active?.followsFinder == true
            else { return false }
            return agent.handleShortcut(escape: key == 53)
          }
          if consumed { return nil }
        }
        return Unmanaged.passUnretained(event)
      }
      if let port = CGEvent.tapCreateForPid(
        pid: pid, place: .headInsertEventTap, options: .defaultTap,
        eventsOfInterest: (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue), callback: callback,
        userInfo: Unmanaged.passUnretained(self).toOpaque())
      {
        tap = port
        target = pid
        finder = app
        CFRunLoopAddSource(
          CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, port, 0), .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
      }
    }
    startFollowingIfNeeded()
    let ready = trusted && !paused && (!isFinder || tap != nil)
    let status = !trusted ? "permission" : paused ? "paused" : ready ? "on" : "blocked"
    let value = "\(ProcessInfo.processInfo.processIdentifier):\(status)"
    if UserDefaults.standard.string(forKey: "previewStatus") != value {
      UserDefaults.standard.set(value, forKey: "previewStatus")
    }
    item.button?.image = NSImage(
      systemSymbolName: ready ? "eye" : "eye.slash", accessibilityDescription: "Lupia · Finder")
    let menu = NSMenu()
    func add(_ name: String, _ selector: Selector?) {
      menu.addItem(withTitle: name, action: selector, keyEquivalent: "").target = self
    }
    add("Lupia · Finder", nil)
    if !timing.isEmpty { add(timing, nil) }
    if !trusted {
      add(tr("Bedienungshilfen öffnen …", "Open Accessibility Settings…"), #selector(settings))
    } else {
      if !ready && !paused { add(tr("Leertaste nicht verfügbar", "Space unavailable"), nil) }
      add(
        paused
          ? tr("Lupia aktivieren", "Enable Lupia")
          : tr("Mit Quick Look fortfahren", "Pause and use Quick Look"), #selector(toggle))
    }
    add(tr("Beispiel ansehen", "Preview example"), #selector(example))
    add(tr("Datei zum Testen auswählen …", "Choose a file to preview…"), #selector(choose))
    menu.addItem(.separator())
    add(tr("Helfer beenden", "Quit helper"), #selector(quit))
    item.menu = menu
  }

  private func startFollowingIfNeeded() {
    guard watch == nil, let finder, let target, let viewer = active,
      viewer.followsFinder, viewer.running
    else { return }
    watch = SelectionWatch(finder: finder, pid: target, initial: viewer.selection) { [weak self, weak viewer] next, start, size in
      guard let self, let viewer, viewer === self.active, viewer.running,
        self.target == NSWorkspace.shared.frontmostApplication?.processIdentifier
      else { return }
      // Finder can open Quick Look independently via its toolbar or menu.
      // Yield our window instead of leaving two previews over the same file.
      if case .quickLook = next {
        self.endSession()
        return
      }
      guard next.file != viewer.selection else { return }
      do {
        try self.send(next.file, to: viewer, start: start, image: size)
      } catch {
        self.endSession()
      }
    }
  }

  private func endSession() {
    watch = nil
    let followed = active?.followsFinder == true
    active = nil  // Closing the pipe dismisses the window, including a pending load.
    guard followed, let previous = fileWindow else { return }
    // Finder can switch to a hidden directory asynchronously after the child
    // exits. Check again on an immediate reopen, always reading a fresh URL.
    let session = request
    for delay in [0.08, 0.25, 0.6] {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self, self.request == session, self.active == nil,
          let finder = self.finder, !self.paused else { return }
        SelectionLookup.queue.async {
          reader.restoreWindow(in: finder, previous: previous)
        }
      }
    }
  }

  private func handleShortcut(escape: Bool) -> Bool {
    guard !paused, let finder, target == NSWorkspace.shared.frontmostApplication?.processIdentifier
    else { return false }
    let closing = opening || (active?.followsFinder == true && active?.running == true)
    let start = ProcessInfo.processInfo.systemUptime
    let lookup = SelectionLookup()
    guard let selected = lookup.resolve(finder, closing: closing, previous: fileWindow) else {
      if !escape {
        fallback(
          lookup.timedOut
            ? tr("Finder antwortet zu spät", "Finder timed out")
            : tr("Keine aktive Dateiliste", "No focused file list"))
      }
      return false
    }
    if case .quickLook = selected {
      request += 1
      opening = false
      if closing { endSession() }
      return false
    }
    if closing {
      if let window = lookup.window { fileWindow = window }
      request += 1
      opening = false
      endSession()
      return true
    }
    guard !escape else { return false }
    guard case .selected(let url, let item) = selected else {
      fallback(selected.reason)
      return false
    }
    fileWindow = lookup.window
    opening = true
    request += 1
    let current = request
    // Resolve geometry outside the key tap, once per Space session.
    SelectionLookup.queue.async {
      let rect = reader.bounds(item)
      let anchor = rect ?? reader.anchor(item, in: finder)
      let size = imageSize(url)
      DispatchQueue.main.async {
        guard self.request == current else { return }
        guard !self.paused,
          self.target == NSWorkspace.shared.frontmostApplication?.processIdentifier,
          self.target != nil
        else {
          self.opening = false
          return
        }
        let origin = NSScreen.screens.first.flatMap { animationOrigin(rect, primaryTop: $0.frame.maxY) }
        self.preview(url, start: start, follow: true, anchor: anchor, origin: origin, image: size)
      }
    }
    return true
  }

  // The preview had the keyboard, for example to copy text. It activates Finder
  // first, so replay the arrow key once Finder receives input again.
  private func forward(_ key: CGKeyCode, attempts: Int = 15) {
    guard active?.followsFinder == true, attempts > 0 else { return }
    let front = NSWorkspace.shared.frontmostApplication
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) { [weak self] in
      guard let front, front.bundleIdentifier == finderID else {
        self?.forward(key, attempts: attempts - 1)
        return
      }
      for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)
        event?.flags = [.maskNumericPad, .maskSecondaryFn]
        event?.postToPid(front.processIdentifier)
      }
    }
  }

  // Keep the last routing decision in the menu without retaining a file name.
  private func fallback(_ reason: String) {
    let label = "Quick Look · " + reason
    guard timing != label else { return }
    timing = label
    DispatchQueue.main.async { [weak self] in self?.update() }
  }

  private func send(_ url: URL?, to viewer: Standby, start: Double, screen: CGRect? = nil, origin: CGPoint? = nil, image: [CGFloat]? = nil) throws {
    func ms() -> Int { Int((ProcessInfo.processInfo.systemUptime - start) * 1000) }
    let selected = ms()
    viewer.onStage = { [weak self, weak viewer] stage in
      guard let self, let viewer, self.active === viewer else { return }
      if stage.hasPrefix("key "), let key = CGKeyCode(stage.dropFirst(4)) {
        self.forward(key)
        return
      }
      if stage == "shown" {
        self.timing = "Finder \(selected) · " + tr("Fenster", "Window") + " \(ms()) ms"
      } else if stage == "painted" {
        self.timing += " · " + tr("Seite", "Page") + " \(ms()) ms"
      }
      self.update()
    }
    try viewer.show(url, screen: screen, origin: origin, image: image)
  }

  private func preview(
    _ url: URL, start: Double = ProcessInfo.processInfo.systemUptime, follow: Bool = false,
    anchor: CGRect? = nil, origin: CGPoint? = nil, image: [CGFloat]? = nil
  ) {
    endSession()
    if standby?.running != true && follow { standby = try? Standby() }
    if let viewer = standby, viewer.running {
      standby = nil
      active = viewer
      viewer.followsFinder = follow
      viewer.onExit = { [weak self, weak viewer] in
        if let self, let viewer, self.active === viewer { self.endSession() }
      }
      do {
        try send(url, to: viewer, start: start, screen: visibleScreen(anchor), origin: origin, image: image)
        opening = false
        startFollowingIfNeeded()
        preparingNext = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
          self?.preparingNext = false
          self?.prepare()
        }
        return
      } catch { endSession() }
    }
    timing = ""
    let options = NSWorkspace.OpenConfiguration()
    options.createsNewApplicationInstance = true
    options.arguments = ["--preview", url.path]
    options.activates = true
    NSWorkspace.shared.openApplication(at: lupiaURL, configuration: options) { _, error in
      DispatchQueue.main.async {
        self.opening = false
        if let error {
          self.paused = true
          self.update()
          NSAlert(error: error).runModal()
        }
      }
    }
  }

  @objc func settings() {
    if let url = URL(
      string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
    {
      NSWorkspace.shared.open(url)
    }
  }
  @objc func toggle() {
    paused.toggle()
    update()
  }
  @objc func example() {
    if let file = Bundle.main.url(forResource: "Mondsee", withExtension: "pdf") { preview(file) }
  }
  @objc func choose() {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = false
    NSApp.activate(ignoringOtherApps: true)
    if panel.runModal() == .OK, let url = panel.url {
      if supports(url) {
        preview(url)
      } else {
        NSWorkspace.shared.activateFileViewerSelecting([url])
      }
    }
  }
  @objc func quit() {
    disconnect()
    standby = nil
    NSApp.terminate(nil)
  }
}

// AX handles serve as identities only. All attributes come from the fixture.
private func testSelection() {
  let app = AXUIElementCreateApplication(80001)
  let focus = AXUIElementCreateApplication(80002)
  let list = AXUIElementCreateApplication(80003)
  let row = AXUIElementCreateApplication(80004)
  let url = URL(fileURLWithPath: "examples/01 Mondsee Querformat.pdf")
  var tree: [AXUIElement: [String: AnyObject]] = [
    app: [kAXFocusedUIElementAttribute: focus],
    focus: [kAXRoleAttribute: "AXGroup" as NSString, kAXParentAttribute: list],
    list: [kAXRoleAttribute: "AXList" as NSString, kAXSelectedChildrenAttribute: [row] as NSArray],
    row: [kAXURLAttribute: url as NSURL],
  ]
  let mock = SelectionReader { tree[$0]?[$1] }
  func selected() -> URL? { mock.selection(in: app)?.file }
  precondition(selected() == url)
  precondition(mock.selection(in: app, focusOnly: true) != nil)
  var origin = CGPoint(x: 1300, y: 120)
  var size = CGSize(width: 720, height: 600)
  tree[app]?[kAXFocusedWindowAttribute] = list
  tree[list]?[kAXPositionAttribute] = AXValueCreate(.cgPoint, &origin)
  tree[list]?[kAXSizeAttribute] = AXValueCreate(.cgSize, &size)
  precondition(mock.anchor(row, in: app) == CGRect(origin: origin, size: size))
  origin = CGPoint(x: 24, y: 150)
  size = CGSize(width: 450, height: 24)
  tree[row]?[kAXPositionAttribute] = AXValueCreate(.cgPoint, &origin)
  tree[row]?[kAXSizeAttribute] = AXValueCreate(.cgSize, &size)
  precondition(mock.anchor(row, in: app) == CGRect(origin: origin, size: size))
  tree[focus]?[kAXSelectedChildrenAttribute] = [] as NSArray
  precondition(selected() == url, "Empty child selection hid the list selection")
  tree[list]?[kAXSelectedRowsAttribute] = [] as NSArray
  precondition(selected() == url, "Empty rows hid the selected item")
  let text = URL(fileURLWithPath: "examples/11 Leseposition.txt")
  tree[list]?[kAXSelectedRowsAttribute] = [AXUIElementCreateApplication(80005)] as NSArray
  tree[row]?[kAXURLAttribute] = text.absoluteString as NSString
  precondition(selected()?.path == text.path, "A pending row hid the selected text file")
  tree[list]?[kAXSelectedRowsAttribute] = [] as NSArray
  tree[row]?[kAXURLAttribute] = url as NSURL
  tree[focus]?[kAXRoleAttribute] = "AXTextField" as NSString
  precondition(mock.selection(in: app) == nil)
  precondition(mock.selection(in: app, focusOnly: true) == nil)
  tree[app]?[kAXFocusedUIElementAttribute] = list
  tree[list]?[kAXSelectedChildrenAttribute] = [row, row] as NSArray
  precondition(selected() == nil)
  tree[list]?[kAXSelectedChildrenAttribute] = [] as NSArray
  precondition(mock.selection(in: app) != nil && selected() == nil)
  tree[app]?[kAXFocusedUIElementAttribute] = row
  tree[row]?[kAXRoleAttribute] = "AXRow" as NSString
  tree[row]?[kAXParentAttribute] = list
  tree[row]?[kAXSelectedAttribute] = true as NSNumber
  precondition(selected() == url)
  tree[list]?[kAXSelectedChildrenAttribute] = [row, row] as NSArray
  precondition(selected() == nil)
  tree[list]?[kAXSelectedChildrenAttribute] = [] as NSArray
  tree[row]?[kAXSelectedAttribute] = false as NSNumber
  precondition(selected() == nil)
}

// Finder can report an unlisted standard window as main after the viewer
// exits. Its selection belongs to a different directory.
private func testWindowRecovery() {
  let app = AXUIElementCreateApplication(81001)
  let original = AXUIElementCreateApplication(81002)
  let other = AXUIElementCreateApplication(81003)
  let focus = AXUIElementCreateApplication(81004)
  var tree: [AXUIElement: [String: AnyObject]] = [
    app: [kAXFocusedWindowAttribute: other, kAXWindowsAttribute: [original] as NSArray,
          kAXFocusedUIElementAttribute: focus],
    original: [kAXIdentifierAttribute: "FinderWindow" as NSString, kAXMinimizedAttribute: false as NSNumber],
    other: [kAXIdentifierAttribute: "FinderWindow" as NSString, kAXSubroleAttribute: "AXStandardWindow" as NSString],
    focus: [kAXRoleAttribute: "AXList" as NSString],
  ]
  let mock = SelectionReader { tree[$0]?[$1] }
  func lost() -> Bool { mock.lostWindow(in: app, previous: original) }
  precondition(lost(), "Unlisted Finder window took over the Space shortcut")
  tree[app]?[kAXWindowsAttribute] = [original, other] as NSArray
  precondition(!lost(), "Never take focus from a real window")
  tree[app]?[kAXWindowsAttribute] = [] as NSArray
  precondition(!lost(), "The original window was closed")
  tree[app]?[kAXWindowsAttribute] = [original] as NSArray
  tree[focus]?[kAXRoleAttribute] = "AXTextField" as NSString
  precondition(!lost(), "Do not interrupt editing")
  tree[focus]?[kAXRoleAttribute] = "AXList" as NSString
  tree[original]?[kAXMinimizedAttribute] = true as NSNumber
  precondition(!lost())
  tree[original]?[kAXMinimizedAttribute] = false as NSNumber
  tree[other]?[kAXSubroleAttribute] = "Quick Look" as NSString
  precondition(!lost())
  guard case .quickLook = mock.selection(in: app) else {
    preconditionFailure("An active Quick Look panel must not be followed by a second preview")
  }
}

private func testPlacement() {
  let screens = [
    CGRect(x: 0, y: 0, width: 2560, height: 1440),
    CGRect(x: 2560, y: 0, width: 2560, height: 1440),
    CGRect(x: -1600, y: -300, width: 1600, height: 900),
    CGRect(x: 0, y: 1440, width: 1800, height: 1200),
  ]
  func target(_ x: CGFloat, _ y: CGFloat) -> Int? {
    screenIndex(
      anchor: CGRect(x: x, y: y, width: 200, height: 30),
      pointer: CGPoint(x: 3000, y: 120), screens: screens)
  }
  precondition(target(30, 80) == 0)
  precondition(target(2520, 80) == 1)
  precondition(target(-1500, 1500) == 2)
  precondition(target(150, -600) == 3)
  precondition(target(8000, 80) == 1)
  precondition(screenIndex(anchor: nil, pointer: .zero, screens: []) == nil)
}

if CommandLine.arguments.contains("--self-test") {
  precondition(unmodified([]))
  precondition(!unmodified(.maskCommand) && !unmodified(.maskShift))
  precondition(!unmodified(.maskAlternate))
  precondition(supports(URL(fileURLWithPath: "examples/01 Mondsee Querformat.pdf")))
  precondition(supports(URL(fileURLWithPath: "examples", isDirectory: true)))
  precondition(supports(URL(fileURLWithPath: "examples/11 Leseposition.txt")))
  precondition(!supports(URL(fileURLWithPath: "examples/missing.pdf")))
  var keys = KeyPresses()
  for _ in 0..<3 {
    precondition(keys.consume(49, up: false, repeating: false) { true })
    precondition(keys.consume(49, up: false, repeating: true) { fatalError() })
    precondition(keys.consume(49, up: true, repeating: false) { fatalError() })
  }
  precondition(!keys.consume(49, up: false, repeating: false) { false })
  precondition(!keys.consume(49, up: true, repeating: false) { fatalError() })
  precondition(animationOrigin(CGRect(x: 35, y: 30, width: 400, height: 20), primaryTop: 900)
    == CGPoint(x: 55, y: 860))
  precondition(imageSize(URL(fileURLWithPath: "examples/04 QR-Code.png")) != nil)
  testSelection()
  testWindowRecovery()
  testPlacement()
  print("Shortcut, Finder selection, screen placement and document checks passed")
  exit(0)
}
// Registering a login item can launch it while a manual session is running.
if let id = Bundle.main.bundleIdentifier,
  NSRunningApplication.runningApplications(withBundleIdentifier: id).contains(where: {
    $0.processIdentifier != ProcessInfo.processInfo.processIdentifier
      && $0.bundleURL == Bundle.main.bundleURL && !$0.isTerminated
  })
{
  exit(0)
}
let app = NSApplication.shared
private let agent = Agent()
app.delegate = agent
app.run()
