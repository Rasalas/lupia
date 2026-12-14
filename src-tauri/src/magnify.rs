use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSEventPhase, NSEventType};
use std::ptr::{self, NonNull};
use tauri::WebviewWindow;

// Some WKWebView versions consume the beginning of a pinch before sending
// gesturechange. Forward AppKit's incremental scale directly for our window.
// The monitor is application-local and lives as long as the single main window.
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
        let Some(content) = window.contentView() else {
            return ptr.as_ptr();
        };
        let point = content.convertPoint_fromView(event.locationInWindow(), None);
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
            return ptr.as_ptr();
        }
        if finder && k > 0. && crate::finder_preview::resize_for_zoom(&window, k, [x, 1. - y]) {
            return ptr::null_mut();
        }
        if wheel {
            return ptr.as_ptr();
        }
        if k > 0.0 && k != 1.0 {
            let _ = view.eval(format!(
                "window.dispatchEvent(new CustomEvent('preview-magnify',{{detail:[{k},{x},{y}]}}))"
            ));
        }
        // Avoid processing the same gesture again as a WebKit event.
        ptr::null_mut()
    });
    // SAFETY: The handler only returns the original event pointer or null.
    unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::Magnify | NSEventMask::ScrollWheel,
            &handler,
        )
    };
}
