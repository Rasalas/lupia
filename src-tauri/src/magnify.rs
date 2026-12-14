use block2::RcBlock;
use objc2::{MainThreadMarker, Message};
use objc2_app_kit::{
    NSEvent, NSEventMask, NSEventModifierFlags, NSEventPhase, NSEventType, NSWindow, NSWorkspace,
};
use std::ptr::{self, NonNull};
use tauri::WebviewWindow;

// Some WKWebView versions consume the beginning of a pinch before sending
// gesturechange. Forward AppKit's incremental scale directly for our window.
// Local and Finder-routed events are disjoint. Never forward a local pinch twice.
pub fn install(view: WebviewWindow) {
    let (Some(mtm), Ok(raw)) = (MainThreadMarker::new(), view.ns_window()) else {
        return;
    };
    let finder = crate::finder_preview::standby();
    let handler = RcBlock::new(move |ptr: NonNull<NSEvent>| {
        // SAFETY: AppKit hands the monitor a live event on the main thread.
        let event = unsafe { ptr.as_ref() };
        let Some(window) = event.window(mtm) else {
            return ptr.as_ptr();
        };
        if !ptr::eq(&*window as *const _ as *const std::ffi::c_void, raw) {
            return ptr.as_ptr();
        }
        // WebKit exposes the deltas but not the moment fingers leave the pad.
        // Leave scrolling to the view and forward just the gesture boundaries.
        let wheel = event.r#type() == NSEventType::ScrollWheel;
        if wheel
            && !(finder
                && event
                    .modifierFlags()
                    .intersects(NSEventModifierFlags::Control | NSEventModifierFlags::Command))
        {
            let phase = event.phase();
            let momentum = event.momentumPhase();
            let ended = NSEventPhase::Ended | NSEventPhase::Cancelled;
            if phase.contains(NSEventPhase::Began) {
                let _ = view.eval("window.dispatchEvent(new Event('lupia-scroll-start'))");
            } else if phase.intersects(ended) || momentum.contains(NSEventPhase::Began) {
                let _ = view.eval("window.dispatchEvent(new Event('lupia-scroll-end'))");
            }
            return ptr.as_ptr();
        }
        if apply(&view, &window, event.locationInWindow(), event, finder) {
            ptr::null_mut()
        } else {
            ptr.as_ptr()
        }
    });
    // SAFETY: The handler only returns the original event pointer or null.
    unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::Magnify | NSEventMask::ScrollWheel,
            &handler,
        )
    };
}

// AppKit routes some pinches to the key application, even over our floating
// preview. Install only in the active preview process, never the idle standby.
// This observes magnification only and cannot suppress another app's input.
pub fn watch_finder(view: WebviewWindow, window: &NSWindow) {
    let win = window.retain();
    let handler = RcBlock::new(move |ptr: NonNull<NSEvent>| {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        if !win.isVisible() || win.isMiniaturized() || win.isKeyWindow() {
            return;
        }
        let point = NSEvent::mouseLocation();
        if NSWindow::windowNumberAtPoint_belowWindowWithWindowNumber(point, 0, mtm)
            != win.windowNumber()
            || !NSWorkspace::sharedWorkspace()
                .frontmostApplication()
                .and_then(|app| app.bundleIdentifier())
                .is_some_and(|id| id.to_string() == "com.apple.finder")
        {
            return;
        }
        // SAFETY: AppKit retains the event during the monitor callback.
        apply(
            &view,
            &win,
            win.convertPointFromScreen(point),
            unsafe { ptr.as_ref() },
            true,
        );
    });
    NSEvent::addGlobalMonitorForEventsMatchingMask_handler(NSEventMask::Magnify, &handler);
}

fn apply(
    view: &WebviewWindow,
    window: &NSWindow,
    location: objc2_foundation::NSPoint,
    event: &NSEvent,
    finder: bool,
) -> bool {
    let wheel = event.r#type() == NSEventType::ScrollWheel;
    let Some(content) = window.contentView() else {
        return false;
    };
    let point = content.convertPoint_fromView(location, None);
    let bounds = content.bounds();
    let x = (point.x - bounds.origin.x) / bounds.size.width;
    let y = (point.y - bounds.origin.y) / bounds.size.height;
    let y = if content.isFlipped() { y } else { 1.0 - y };
    let k = if wheel {
        let delta = event.scrollingDeltaY()
            * if event.hasPreciseScrollingDeltas() {
                1.
            } else {
                18.
            };
        (delta * if delta.abs() < 12. { 0.009 } else { 0.0025 })
            .clamp(-0.45, 0.45)
            .exp()
    } else {
        1.0 + event.magnification()
    };
    if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) || !k.is_finite() {
        return false;
    }
    if finder && k > 0. && crate::finder_preview::resize_for_zoom(window, k, [x, 1. - y]) {
        return true;
    }
    if wheel {
        return false;
    }
    if k > 0.0 && k != 1.0 {
        let _ = view.eval(format!(
            "window.dispatchEvent(new CustomEvent('preview-magnify',{{detail:[{k},{x},{y}]}}))"
        ));
    }
    // Avoid processing the same gesture again as a WebKit event.
    true
}
