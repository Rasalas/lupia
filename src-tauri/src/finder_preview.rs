//! One window per Space session. The inherited pipe is the only selection
//! channel. JSON lines preserve newlines in Finder filenames.
use objc2::{MainThreadMarker, Message};
use objc2_app_kit::{NSScreen, NSWindow, NSWindowButton, NSWindowStyleMask, NSWorkspace};
use objc2_foundation::{NSNumber, NSString, NSUserDefaults, ns_string};
use objc2_foundation::{NSRect, NSTimer};
use std::cell::{Cell, RefCell};
use std::io::{BufRead, Read, Write};
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{AppHandle, Context, Emitter, Listener, Manager, Runtime};

pub fn standby() -> bool {
    std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--finder-preview"))
}

// A preview must only hand off the exact file still selected in Finder.
// LaunchServices starts the full editor even if a hidden preview is running.
#[tauri::command]
pub async fn open_in_lupia(window: tauri::WebviewWindow, path: String) -> Result<(), ()> {
    let current = || {
        window
            .state::<super::OpenedFiles>()
            .0
            .lock()
            .unwrap()
            .first()
            == Some(&path)
    };
    if !standby() || !current() || !Path::new(&path).is_file() {
        return Err(());
    }
    let exe = std::env::current_exe().map_err(|_| ())?;
    let bundle = exe.ancestors().nth(3).ok_or(())?;
    let editor = if bundle.file_name().and_then(|n| n.to_str()) == Some("Lupia Preview.app") {
        Path::new("/Applications/Lupia.app")
    } else {
        bundle
    };
    if editor.extension().is_none_or(|ext| ext != "app") {
        return Err(());
    }
    let status = std::process::Command::new("/usr/bin/open")
        .args(["-n", "-a"])
        .arg(editor)
        .arg("--args")
        .arg(&path)
        .status()
        .map_err(|_| ())?;
    if !status.success() {
        return Err(());
    }
    if current() {
        window.close().map_err(|_| ())?;
    }
    Ok(())
}

pub fn prepare<R: Runtime>(mut context: Context<R>) -> Context<R> {
    if standby() {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
            window.focus = false;
            // The window never becomes key, so every click is a first click.
            window.accept_first_mouse = true;
            window.min_width = Some(180.);
            window.min_height = Some(120.);
            if !NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency() {
                window.transparent = true;
                window.window_effects = Some(
                    EffectsBuilder::new()
                        .effect(Effect::Popover)
                        .state(EffectState::Active)
                        .build(),
                );
            }
            if let Some(position) = &mut window.traffic_light_position {
                position.x = 12.0;
                position.y = 14.0;
            }
        }
    }
    context
}

#[derive(Debug, serde::Deserialize, PartialEq)]
struct Selection {
    path: String,
    // AppKit visible frame in global points, supplied only on first open.
    screen: Option<[f64; 4]>,
    origin: Option<[f64; 2]>,
    image: Option<[f64; 2]>,
}

fn read_selection(pipe: &mut impl BufRead) -> Option<Selection> {
    let mut bytes = vec![];
    pipe.take(32 * 1024).read_until(b'\n', &mut bytes).ok()?;
    if bytes.pop()? != b'\n' {
        return None;
    }
    let mut message: Selection = serde_json::from_slice(&bytes).ok()?;
    if !message.path.is_empty() {
        let path = Path::new(&message.path);
        if !path.is_absolute() {
            return None;
        }
        if crate::formats::rtfd(path) {
            message.path = message.path.trim_end_matches('/').to_owned();
        } else if path.is_dir() && !path.is_symlink() {
            // A trailing separator identifies a folder in the selection channel.
            if !message.path.ends_with('/') {
                message.path.push('/');
            }
            message.image = Some([500., 360.]);
        } else if !path.is_file() {
            message.path.clear();
        }
    }
    Some(message)
}

#[derive(serde::Serialize)]
pub struct FolderSummary {
    count: usize,
    limited: bool,
    entries: Vec<(String, bool)>,
}

fn summarize(path: &Path) -> std::io::Result<FolderSummary> {
    // Never descend into children, follow links or read file contents.
    let mut entries = Vec::new();
    let mut limited = false;
    for (index, item) in std::fs::read_dir(path)?.enumerate() {
        if index == 10_000 {
            limited = true;
            break;
        }
        let item = item?;
        let name = item.file_name().to_string_lossy().into_owned();
        if !name.starts_with('.') {
            entries.push((name, item.file_type().is_ok_and(|t| t.is_dir())));
        }
    }
    let count = entries.len();
    entries.sort_by_cached_key(|(name, directory)| (!directory, name.to_lowercase()));
    entries.truncate(6);
    Ok(FolderSummary {
        count,
        limited,
        entries,
    })
}

#[tauri::command]
pub async fn finder_folder(app: AppHandle, path: String) -> Result<FolderSummary, ()> {
    if !standby()
        || !path.ends_with('/')
        || app.state::<super::OpenedFiles>().0.lock().unwrap().first() != Some(&path)
    {
        return Err(());
    }
    tauri::async_runtime::spawn_blocking(move || summarize(Path::new(&path)))
        .await
        .map_err(|_| ())?
        .map_err(|_| ())
}

// Save only geometry. Offsets from the visible top left survive rearranging
// displays and moving the Dock. A different monitor has its own preference.
fn display_key(screen: &NSScreen) -> Option<objc2::rc::Retained<NSString>> {
    let number = screen
        .deviceDescription()
        .objectForKey(ns_string!("NSScreenNumber"))?
        .downcast::<NSNumber>()
        .ok()?
        .unsignedIntValue();
    Some(NSString::from_str(&format!("FinderPreviewFrame-{number}")))
}

fn remember(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(raw) = window.ns_window() else { return };
    // SAFETY: called only on the main thread while the window is alive.
    let native = unsafe { &*raw.cast::<NSWindow>() };
    if !native.isVisible()
        || native.isMiniaturized()
        || native.styleMask().contains(NSWindowStyleMask::FullScreen)
    {
        return;
    }
    let Some(screen) = native.screen() else {
        return;
    };
    let Some(key) = display_key(&screen) else {
        return;
    };
    let bounds = screen.visibleFrame();
    let [x, y, w, h] = preferred_frame(native);
    let offsets = [
        x - bounds.origin.x,
        bounds.origin.y + bounds.size.height - y - h,
        w,
        h,
    ];
    if let Ok(value) = serde_json::to_string(&offsets) {
        // SAFETY: NSString is a property-list value accepted by NSUserDefaults.
        unsafe {
            NSUserDefaults::standardUserDefaults()
                .setObject_forKey(Some(&NSString::from_str(&value)), &key)
        };
    }
}

fn placement([x, y, w, h]: [f64; 4], saved: Option<[f64; 4]>) -> [f64; 4] {
    let [left, top, width, height] = saved.unwrap_or_else(|| {
        let width = (w * 0.88).min(1280.).round();
        let height = (h * 0.90).min(860.).round();
        [
            ((w - width) / 2.).round(),
            ((h - height) / 2.).round(),
            width,
            height,
        ]
    });
    let width = width.max(380.).min(w);
    let height = height.max(280.).min(h);
    [
        x + left.clamp(0., w - width),
        y + h - height - top.clamp(0., h - height),
        width,
        height,
    ]
}

fn preferred_on_display(area: [f64; 4]) -> [f64; 4] {
    let Some(mtm) = MainThreadMarker::new() else {
        return placement(area, None);
    };
    // Finder and the accessory app can reserve different amounts of space
    // for the menu bar. Use the center to identify the physical display.
    let center = (area[0] + area[2] / 2., area[1] + area[3] / 2.);
    let screen = NSScreen::screens(mtm).iter().find(|screen| {
        let r = screen.frame();
        (r.origin.x..r.origin.x + r.size.width).contains(&center.0)
            && (r.origin.y..r.origin.y + r.size.height).contains(&center.1)
    });
    // Use this process's work area for both saving and restoring. Otherwise
    // the height of the menu bar is subtracted again on each reopen.
    let area = screen
        .as_ref()
        .map(|screen| {
            let r = screen.visibleFrame();
            [r.origin.x, r.origin.y, r.size.width, r.size.height]
        })
        .unwrap_or(area);
    let saved = screen
        .and_then(|screen| display_key(&screen))
        .and_then(|key| NSUserDefaults::standardUserDefaults().stringForKey(&key))
        .and_then(|value| serde_json::from_str(&value.to_string()).ok());
    placement(area, saved)
}

// A reading column or fitted photo must not shrink the preferred frame
// used by the next selection or saved when the preview closes.
struct AutoFit {
    preferred: [f64; 4],
    target: [f64; 4],
    settling: Instant,
}
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Media {
    Photo,
    Video,
}

thread_local! {
    static POINTER: RefCell<Option<objc2::rc::Retained<PointerTracker>>> = const { RefCell::new(None) };
    static TRANSITION: RefCell<Option<objc2::rc::Retained<NSTimer>>> = const { RefCell::new(None) };
    static MEDIA_RATIO: Cell<Option<(f64,Media)>> = const { Cell::new(None) };
    static LAST_FIT: RefCell<Option<AutoFit>> = const { RefCell::new(None) };
}

pub fn window_zoom() -> bool {
    NSUserDefaults::standardUserDefaults().boolForKey(ns_string!("FinderPreviewZoomWindow"))
}

pub fn set_window_zoom(enabled: bool) {
    NSUserDefaults::standardUserDefaults()
        .setBool_forKey(enabled, ns_string!("FinderPreviewZoomWindow"));
}

// Keep the point underneath the cursor stationary until an edge of this
// display is reached. The screen and window use AppKit's bottom-left origin.
fn scaled_frame(
    [x, y, w, h]: [f64; 4],
    [left, bottom, sw, sh]: [f64; 4],
    (ratio, media): (f64, Media),
    factor: f64,
    [u, v]: [f64; 2],
) -> [f64; 4] {
    let max_w = sw.min(sh * ratio);
    let [mw, mh]: [f64; 2] = match media {
        Media::Video => [320., 190.],
        Media::Photo => [180., 120.],
    };
    let min_w = mw.max(mh * ratio).min(max_w);
    let width = (w.min(h * ratio) * factor).clamp(min_w, max_w);
    // Extremely wide or narrow media can need letterboxing at the minimum window size.
    let height = (width / ratio).max(mh).min(sh);
    let width = width.max(mw).min(sw);
    [
        (x + (w - width) * u).clamp(left, left + (sw - width)),
        (y + (h - height) * v).clamp(bottom, bottom + (sh - height)),
        width,
        height,
    ]
}

pub fn resize_for_zoom(native: &NSWindow, factor: f64, anchor: [f64; 2]) -> bool {
    let Some(media) = MEDIA_RATIO.get() else {
        return false;
    };
    if native.styleMask().contains(NSWindowStyleMask::FullScreen)
        || native.inLiveResize()
        || !native.isVisible()
        || !window_zoom()
    {
        return false;
    }
    let Some(display) = native.screen() else {
        return false;
    };
    if TRANSITION.with_borrow(Option::is_some) || factor == 1. {
        return true;
    }
    let screen = display.visibleFrame();
    let mut frame = native.frame();
    let mut current = [
        frame.origin.x,
        frame.origin.y,
        frame.size.width,
        frame.size.height,
    ];
    // Carry fractional steps across AppKit's pixel-aligned frames.
    let preferred = LAST_FIT.with_borrow(|fit| {
        if let Some(last) = fit
            && current
                .iter()
                .zip(last.target)
                .all(|(a, b)| (a - b).abs() <= 1.)
        {
            current = last.target;
            return Some(last.preferred);
        }
        None
    });
    let target = scaled_frame(
        current,
        [
            screen.origin.x,
            screen.origin.y,
            screen.size.width,
            screen.size.height,
        ],
        media,
        factor,
        anchor,
    );
    let preferred = preferred.unwrap_or_else(|| preferred_frame(native));
    [
        frame.origin.x,
        frame.origin.y,
        frame.size.width,
        frame.size.height,
    ] = target;
    native.setFrame_display(frame, false);
    LAST_FIT.set(Some(AutoFit {
        preferred,
        target,
        settling: Instant::now(),
    }));
    true
}

fn preferred_frame(native: &NSWindow) -> [f64; 4] {
    let frame = native.frame();
    let actual = [
        frame.origin.x,
        frame.origin.y,
        frame.size.width,
        frame.size.height,
    ];
    LAST_FIT.with_borrow(|last| {
        let Some(last) = last else { return actual };
        if Instant::now() < last.settling {
            return last.preferred;
        }
        let [x, y, w, h] = last.target;
        if (w - actual[2]).abs() > 1. || (h - actual[3]).abs() > 1. {
            return actual; // Manual resize.
        }
        let [left, bottom, width, height] = last.preferred;
        [left + actual[0] - x, bottom + actual[1] - y, width, height]
    })
}

// Clicking, dragging or resizing the preview must leave Finder active, like
// Quick Look. AppKit only offers this for panels created that way, while tao
// creates a plain window. Without the selector a click activates the preview.
fn stay_inactive(native: &NSWindow) -> bool {
    use objc2::runtime::NSObjectProtocol;
    if !native.respondsToSelector(objc2::sel!(_setPreventsActivation:)) {
        return false;
    }
    // SAFETY: the selector exists and takes a single BOOL.
    let _: () = unsafe { objc2::msg_send![native, _setPreventsActivation: true] };
    true
}

// WebKit ignores pointer movement unless its window is key. The title bar and
// the video controls appear on hover, so report the position to the page.
struct Pointer {
    view: objc2::rc::Weak<objc2_app_kit::NSView>,
    app: AppHandle,
}

objc2::define_class!(
    // SAFETY: NSObject has no subclassing requirements and there is no Drop.
    #[unsafe(super(objc2::runtime::NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    #[ivars = Pointer]
    struct PointerTracker;

    impl PointerTracker {
        #[unsafe(method(mouseEntered:))]
        fn entered(&self, event: &objc2_app_kit::NSEvent) {
            self.report(event);
        }

        #[unsafe(method(mouseMoved:))]
        fn moved(&self, event: &objc2_app_kit::NSEvent) {
            self.report(event);
        }

        #[unsafe(method(mouseExited:))]
        fn exited(&self, _event: &objc2_app_kit::NSEvent) {
            let _ = objc2::DefinedClass::ivars(self).app.emit("finder-pointer", None::<f64>);
        }
    }
);

impl PointerTracker {
    fn report(&self, event: &objc2_app_kit::NSEvent) {
        let pointer = objc2::DefinedClass::ivars(self);
        if let Some(view) = pointer.view.load() {
            let y = view.convertPoint_fromView(event.locationInWindow(), None).y;
            let y = if view.isFlipped() {
                y
            } else {
                view.bounds().size.height - y
            };
            let _ = pointer.app.emit("finder-pointer", Some(y));
        }
    }

    fn attach(view: &objc2_app_kit::NSView, app: AppHandle, mtm: MainThreadMarker) {
        use objc2::{AllocAnyThread, MainThreadOnly};
        use objc2_app_kit::{NSTrackingArea, NSTrackingAreaOptions as Options};
        let view_ref = objc2::rc::Weak::new(view);
        let this = Self::alloc(mtm).set_ivars(Pointer {
            view: view_ref,
            app,
        });
        // SAFETY: plain NSObject initializer. The tracker is kept for the
        // lifetime of the process because the area does not retain its owner.
        unsafe {
            let this: objc2::rc::Retained<Self> = objc2::msg_send![super(this), init];
            let area = NSTrackingArea::initWithRect_options_owner_userInfo(
                NSTrackingArea::alloc(),
                view.bounds(),
                Options::MouseMoved
                    | Options::MouseEnteredAndExited
                    | Options::ActiveAlways
                    | Options::InVisibleRect,
                Some(&this),
                None,
            );
            view.addTrackingArea(&area);
            POINTER.set(Some(this));
        }
    }
}

/// Borrows the keyboard from Finder for typing or copying, or returns it.
/// An arrow key pressed meanwhile is passed on for the helper to replay.
#[tauri::command]
pub fn preview_keyboard(
    window: tauri::WebviewWindow,
    active: bool,
    key: Option<u16>,
) -> tauri::Result<()> {
    if !standby() {
        return Ok(());
    }
    if active {
        window.set_focusable(true)?;
        return window.set_focus();
    }
    let focused = window.is_focused()?;
    window.set_focusable(false)?;
    // The user may already have switched to another app.
    if focused {
        let finder = objc2_app_kit::NSRunningApplication::runningApplicationsWithBundleIdentifier(
            ns_string!("com.apple.finder"),
        );
        if let Some(finder) = finder.firstObject() {
            finder.activateWithOptions(objc2_app_kit::NSApplicationActivationOptions::empty());
        }
        if let Some(key @ 123..=126) = key {
            let _ = writeln!(std::io::stdout(), "key {key}");
        }
    }
    Ok(())
}

// Choose a width before showing the window so a text preview never flashes
// at the full size of the preceding image. Tables and diagrams need the space.
fn reading_width(path: &str) -> Option<f64> {
    let name = Path::new(path).file_name()?.to_str()?;
    let (_, ext) = name.rsplit_once('.')?;
    match ext.to_ascii_lowercase().as_str() {
        "eml" | "msg" => Some(576.),
        "xml" => Some(720.),
        "txt" | "md" | "markdown" | "mdown" | "doc" | "docx" | "odt" | "pages" | "epub" => {
            Some(624.)
        }
        "sql" | "html" | "htm" => None,
        "json" => Some(864.),
        lang if env!("PREVIEW_TEXT_EXTENSIONS")
            .split(',')
            .any(|ext| ext == lang) =>
        {
            Some(864.)
        }
        _ => None,
    }
}

fn fit_content(preferred: [f64; 4], image: Option<[f64; 2]>, column: Option<f64>) -> [f64; 4] {
    if let (None, Some(limit)) = (image, column) {
        let [x, y, w, h] = preferred;
        let width = w.min(limit);
        return [x + ((w - width) / 2.).round(), y, width, h];
    }
    fit_photo(preferred, image)
}

fn fit_photo([x, y, w, h]: [f64; 4], image: Option<[f64; 2]>) -> [f64; 4] {
    let Some([iw, ih]) = image.filter(|p| p.iter().all(|v| (1.0..=1_000_000.).contains(v))) else {
        return [x, y, w, h];
    };
    let scale = (w / iw).min(h / ih).min(1.).max((180. / iw).max(120. / ih));
    let width = (iw * scale).round().min(w);
    let height = (ih * scale).round().min(h);
    [
        (x + (w - width) / 2.).round(),
        (y + (h - height) / 2.).round(),
        width,
        height,
    ]
}

// Animate from the current frame. Fast arrow-key navigation can cancel
// an in-flight transition and continue smoothly from that exact position.
fn transition(native: &NSWindow, end: NSRect, duration: f64, closing: Option<AppHandle>) {
    let win = native.retain();
    let start = win.frame();
    let alpha = win.alphaValue();
    let began = Instant::now();
    let tick = block2::RcBlock::new(move |timer: std::ptr::NonNull<NSTimer>| {
        let t = (began.elapsed().as_secs_f64() / duration).min(1.);
        let progress = if closing.is_some() {
            t * t
        } else {
            1. - (1. - t).powi(3)
        };
        let mix = |a: f64, b: f64| a + (b - a) * progress;
        let mut frame = end;
        frame.origin.x = mix(start.origin.x, end.origin.x);
        frame.origin.y = mix(start.origin.y, end.origin.y);
        frame.size.width = mix(start.size.width, end.size.width);
        frame.size.height = mix(start.size.height, end.size.height);
        let interrupted =
            win.inLiveResize() || win.styleMask().contains(NSWindowStyleMask::FullScreen);
        if !interrupted {
            win.setFrame_display(frame, false);
        }
        let opacity = if closing.is_some() { 0. } else { 1. };
        win.setAlphaValue(if interrupted { 1. } else { mix(alpha, opacity) });
        if t >= 1. || interrupted {
            // SAFETY: this is the timer firing on its owning main run loop.
            unsafe { timer.as_ref() }.invalidate();
            TRANSITION.take();
            if let Some(app) = &closing {
                app.exit(0);
            }
        }
    });
    // SAFETY: scheduled on the main thread. The timer owns its callback
    // and is invalidated on completion or before the next selection.
    let timer =
        unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(1. / 120., true, &tick) };
    TRANSITION.set(Some(timer));
}

// Float only above Finder. Switching to another app must release the level
// even if the user never clicked into the preview.
fn sync_level(native: &NSWindow) {
    use objc2_app_kit::{NSFloatingWindowLevel, NSNormalWindowLevel};
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    let above = front.is_some_and(|app| {
        app.processIdentifier() == std::process::id() as i32
            || app
                .bundleIdentifier()
                .is_some_and(|id| id.to_string() == "com.apple.finder")
    });
    let level = if above {
        NSFloatingWindowLevel
    } else {
        NSNormalWindowLevel
    };
    if native.level() != level {
        native.setLevel(level);
    }
}

fn dismiss(app: &AppHandle) {
    remember(app);
    if let Some(timer) = TRANSITION.take() {
        timer.invalidate();
    }
    if let Some(window) = app.get_webview_window("main")
        && let Ok(raw) = window.ns_window()
    {
        // SAFETY: both dismissal paths run on the main thread.
        let native = unsafe { &*raw.cast::<NSWindow>() };
        if native.isVisible()
            && !native.styleMask().contains(NSWindowStyleMask::FullScreen)
            && !NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
        {
            let mut end = native.frame();
            end.origin.x += end.size.width * 0.015;
            end.origin.y += end.size.height * 0.015;
            end.size.width *= 0.97;
            end.size.height *= 0.97;
            transition(native, end, 0.10, Some(app.clone()));
            return;
        }
    }
    app.exit(0);
}

fn show(
    native: &NSWindow,
    screen: Option<[f64; 4]>,
    image: Option<[f64; 2]>,
    origin: Option<[f64; 2]>,
    column: Option<f64>,
) {
    if native.styleMask().contains(NSWindowStyleMask::FullScreen) || native.inLiveResize() {
        return;
    }
    let first = !native.isVisible();
    sync_level(native);
    let preferred = if let Some(area) = screen.filter(|a| a[2] > 0. && a[3] > 0.) {
        preferred_on_display(area)
    } else {
        let mut frame = preferred_frame(native);
        if let Some(display) = native.screen() {
            let r = display.visibleFrame();
            for (i, min, extent) in [
                (0, r.origin.x, r.size.width),
                (1, r.origin.y, r.size.height),
            ] {
                frame[i + 2] = frame[i + 2].min(extent);
                frame[i] = frame[i].clamp(min, (min + extent - frame[i + 2]).max(min));
            }
        }
        frame
    };
    let target = fit_content(preferred, image, column);
    let mut end = native.frame();
    [end.origin.x, end.origin.y, end.size.width, end.size.height] = target;
    if let Some(timer) = TRANSITION.take() {
        timer.invalidate();
    }
    let motion = !NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion();
    let start = origin.filter(|_| first && motion);
    if first {
        // The default AppKit open transition would compete with our zoom.
        native.setAnimationBehavior(objc2_app_kit::NSWindowAnimationBehavior::None);
        for kind in [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ] {
            if let Some(button) = native.standardWindowButton(kind) {
                button.setHidden(true);
            }
        }
    }
    if let Some([x, y]) = start {
        let mut frame = end;
        frame.size.width = (end.size.width * 0.28).max(180.);
        frame.size.height = (end.size.height * 0.28).max(120.);
        frame.origin.x = x - frame.size.width / 2.;
        frame.origin.y = y - frame.size.height / 2.;
        native.setAlphaValue(0.04);
        native.setFrame_display(frame, false);
        native.orderFrontRegardless();
    }
    let animate = start.is_some() || (!first && motion && end != native.frame());
    let duration = if first { 0.18 } else { 0.12 };
    if animate {
        transition(native, end, duration, None);
    } else {
        native.setFrame_display(end, false);
        native.setAlphaValue(1.);
        if first {
            native.orderFrontRegardless();
        }
    }
    LAST_FIT.set(Some(AutoFit {
        preferred,
        target,
        settling: Instant::now() + Duration::from_secs_f64(if animate { duration } else { 0. }),
    }));
}

pub fn wait_for_file(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(raw) = window.ns_window() {
            use objc2_app_kit::{NSAccessibility, NSAccessibilityFloatingWindowSubrole};
            // SAFETY: setup runs on AppKit's main thread with a live window.
            // Assistive tools and tiling managers should treat the transient
            // viewer as a floating window, not a second document editor.
            unsafe {
                let native = &*raw.cast::<NSWindow>();
                native.setAccessibilitySubrole(Some(NSAccessibilityFloatingWindowSubrole));
                if stay_inactive(native) {
                    let _ = window.set_focusable(false);
                    if let (Some(view), Some(mtm)) = (native.contentView(), MainThreadMarker::new())
                    {
                        PointerTracker::attach(&view, app.clone(), mtm);
                    }
                }
            }
        }
        let view = window.clone();
        let activated = block2::RcBlock::new(
            move |_: std::ptr::NonNull<objc2_foundation::NSNotification>| {
                if let Ok(raw) = view.ns_window() {
                    // SAFETY: the observer is pinned to the AppKit main queue.
                    let native = unsafe { &*raw.cast::<NSWindow>() };
                    if native.isVisible() {
                        sync_level(native);
                    }
                }
            },
        );
        // SAFETY: the workspace retains this observer for the lifetime of the
        // single-use preview process. The block captures a sendable window handle.
        unsafe {
            let _ = NSWorkspace::sharedWorkspace()
                .notificationCenter()
                .addObserverForName_object_queue_usingBlock(
                    Some(objc2_app_kit::NSWorkspaceDidActivateApplicationNotification),
                    None,
                    Some(&objc2_foundation::NSOperationQueue::mainQueue()),
                    &activated,
                );
        }
        let handle = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                dismiss(&handle);
            }
        });
    }
    let handle = app.clone();
    app.listen("finder-aspect", move |event| {
        let Ok((path, ratio, media)) =
            serde_json::from_str::<(String, f64, Option<Media>)>(event.payload())
        else {
            return;
        };
        if !(0.01..=100.).contains(&ratio) {
            return;
        }
        let current = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            // A late decode must never resize a newer Finder selection.
            if current
                .state::<super::OpenedFiles>()
                .0
                .lock()
                .unwrap()
                .first()
                != Some(&path)
            {
                return;
            }
            MEDIA_RATIO.set(media.map(|kind| (ratio, kind)));
            if LAST_FIT.with_borrow(|fit| {
                fit.as_ref()
                    .is_some_and(|f| (f.target[2] - ratio * f.target[3]).abs() <= ratio.max(1.))
            }) {
                return;
            }
            let Some(window) = current.get_webview_window("main") else {
                return;
            };
            let Ok(raw) = window.ns_window() else { return };
            // SAFETY: this live window is accessed only on AppKit's main thread.
            let native = unsafe { &*raw.cast::<NSWindow>() };
            if native.isVisible() {
                show(native, None, Some([ratio * 10_000., 10_000.]), None, None);
            }
        });
    });
    app.listen("preview-painted", |_| {
        let _ = writeln!(std::io::stdout(), "painted");
    });
    std::thread::spawn(move || {
        let mut input = std::io::stdin().lock();
        let mut first = true;
        while let Some(Selection {
            path,
            screen,
            origin,
            image,
        }) = read_selection(&mut input)
        {
            let Some(window) = app.get_webview_window("main") else {
                break;
            };
            let column = reading_width(&path);
            let start_gestures = std::mem::take(&mut first);
            // Replace pending work during fast keyboard navigation. Multiple
            // selections must never turn into a combined document.
            *app.state::<super::OpenedFiles>().0.lock().unwrap() =
                (!path.is_empty()).then_some(path).into_iter().collect();
            let _ = app.emit("files-opened", ());
            if app
                .run_on_main_thread(move || {
                    let Ok(raw) = window.ns_window() else { return };
                    // SAFETY: the live Tauri window owns this NSWindow, accessed
                    // only on AppKit's main thread. Keep Finder as key application.
                    let native = unsafe { &*raw.cast::<objc2_app_kit::NSWindow>() };
                    if start_gestures {
                        crate::magnify::watch_finder(window.clone(), native);
                    }
                    MEDIA_RATIO.set(None);
                    show(native, screen, image, origin, column);
                    let _ = writeln!(std::io::stdout(), "shown");
                })
                .is_err()
            {
                break;
            }
        }
        // Closing via Space in Finder closes stdin instead of sending CloseRequested.
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            dismiss(&handle);
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compact_folder_preview_lists_only_immediate_visible_items() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("Sub");
        std::fs::create_dir(&sub).unwrap();
        std::fs::write(sub.join("nested.txt"), "").unwrap();
        std::fs::write(dir.path().join(".DS_Store"), "").unwrap();
        for i in 0..8 {
            std::fs::write(dir.path().join(format!("{i}.txt")), "").unwrap();
        }
        let input = format!("{}\n", serde_json::json!({"path":dir.path()}));
        let folder = read_selection(&mut input.as_bytes()).unwrap();
        assert!(folder.path.ends_with('/'));
        assert_eq!(folder.image, Some([500., 360.]));
        let summary = summarize(Path::new(&folder.path)).unwrap();
        assert_eq!(summary.count, 9);
        assert!(!summary.limited);
        assert_eq!(summary.entries.len(), 6);
        assert_eq!(summary.entries[0], ("Sub".to_string(), true));
        assert_eq!(summary.entries[1], ("0.txt".to_string(), false));
    }
    #[test]
    fn zooms_both_ways_about_cursor_on_left_display() {
        let area = [-1920., -180., 1920., 1050.];
        let base = [-1300., 50., 400., 600.];
        let anchor = [0.25, 0.75];
        let larger = scaled_frame(base, area, (2. / 3., Media::Photo), 1.5, anchor);
        assert_eq!(larger, [-1350., -175., 600., 900.]);
        assert_eq!(
            scaled_frame(larger, area, (2. / 3., Media::Photo), 1. / 1.5, anchor),
            base
        );
        assert_eq!(
            scaled_frame(base, area, (2. / 3., Media::Photo), 20., anchor),
            [-1375., -180., 700., 1050.]
        );
        assert_eq!(
            scaled_frame(base, area, (2. / 3., Media::Photo), 0.01, anchor),
            [-1245., 297.5, 180., 270.]
        );
    }

    #[test]
    fn keeps_the_video_controls_on_the_current_screen() {
        let bounds = [80., 10., 900., 640.];
        let media = (1.6, Media::Video);
        let frame = [120., 150., 640., 400.];
        assert_eq!(
            scaled_frame(frame, bounds, media, 0.2, [0.5, 0.5]),
            [280., 250., 320., 200.]
        );
        assert_eq!(
            scaled_frame(frame, bounds, media, 5., [1., 0.]),
            [80., 87.5, 900., 562.5]
        );
    }

    #[test]
    fn keeps_title_visible_on_rearranged_and_smaller_displays() {
        assert_eq!(
            placement([-1920., -180., 1920., 1050.], Some([100., 90., 720., 480.])),
            [-1820., 300., 720., 480.]
        );
        assert_eq!(
            placement([80., 10., 900., 640.], Some([-200., 400., 1800., 500.])),
            [80., 10., 900., 500.]
        );
        assert_eq!(
            placement([0., 0., 1000., 800.], None),
            [60., 40., 880., 720.]
        );
    }

    #[test]
    fn fits_photos_without_changing_the_preferred_document_frame() {
        let base = [-1280., 100., 1200., 900.];
        assert_eq!(
            fit_photo(base, Some([1600., 2400.])),
            [-980., 100., 600., 900.]
        );
        assert_eq!(
            fit_photo(base, Some([2400., 1600.])),
            [-1280., 150., 1200., 800.]
        );
        assert_eq!(
            fit_photo(base, Some([320., 240.])),
            [-840., 430., 320., 240.]
        );
        assert_eq!(fit_photo(base, None), base);
        assert_eq!(fit_photo(base, Some([0., 20.])), base);
    }

    #[test]
    fn reading_windows_keep_the_center_and_respect_small_frames() {
        let frame = [-1280., 80., 1280., 860.];
        for (file, width) in [
            ("invoice.XML", 720.),
            ("invitation.eml", 576.),
            ("mail.msg", 576.),
            ("note.md", 624.),
            ("novel.txt", 624.),
            ("main.rs", 864.),
            (".env", 864.),
            ("info.json", 864.),
            ("data.csv", 1280.),
            ("schema.sql", 1280.),
            ("slides.pdf", 1280.),
            ("page.html", 1280.),
        ] {
            let column = reading_width(file);
            let actual = fit_content(frame, None, column);
            assert_eq!(actual, [-640. - width / 2., 80., width, 860.], "{file}");
            let narrow = [30., 10., 410., 600.];
            assert_eq!(fit_content(narrow, None, column), narrow);
        }
        assert_eq!(
            fit_content(frame, Some([400., 400.]), None),
            [-840., 310., 400., 400.]
        );
    }

    #[test]
    fn streams_paths_and_clears_selection_until_eof() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A\nB – 1.pdf");
        std::fs::write(&file, b"example").unwrap();
        let path = file.to_str().unwrap();
        let first = serde_json::json!({"path": path, "screen": [-1920, -180, 1920, 1050]});
        let clear = serde_json::json!({"path": ""});
        let next = serde_json::json!({"path": path});
        let bytes = format!("{first}\n{clear}\n{next}\n");
        let mut pipe = std::io::BufReader::with_capacity(2, bytes.as_bytes());
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: path.into(),
                screen: Some([-1920., -180., 1920., 1050.]),
                image: None,
                origin: None
            })
        );
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: String::new(),
                screen: None,
                image: None,
                origin: None
            })
        );
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: path.into(),
                screen: None,
                image: None,
                origin: None
            })
        );
        assert_eq!(read_selection(&mut pipe), None);
        assert!(read_selection(&mut first.to_string().as_bytes()).is_none());
        assert!(read_selection(&mut &b"{\"path\":\"Cargo.toml\"}\n"[..]).is_none());
        assert!(read_selection(&mut &[0xff, 10][..]).is_none());
        assert!(read_selection(&mut vec![b'/'; 32769].as_slice()).is_none());
    }
}
