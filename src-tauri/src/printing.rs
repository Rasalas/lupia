use objc2::{
    MainThreadMarker, class, msg_send,
    rc::{Allocated, Retained},
    runtime::AnyObject,
};
use objc2_app_kit::{NSPrintInfo, NSPrintOperation};
use objc2_foundation::NSData;

#[link(name = "PDFKit", kind = "framework")]
unsafe extern "C" {}

// PDFKit renders the same in-memory PDF that the user approved. No temporary
// document, file association, or external application is involved.
fn operation(bytes: &[u8], _main: MainThreadMarker) -> Option<Retained<NSPrintOperation>> {
    let data = NSData::with_bytes(bytes);
    let info = NSPrintInfo::sharedPrintInfo();
    // SAFETY: PDFDocument.h declares initWithData: and
    // printOperationForPrintInfo:scalingMode:autoRotate:. The latter takes
    // an NSInteger (kPDFPrintPageScaleDownToFit = 2) and a BOOL.
    unsafe {
        let alloc: Allocated<AnyObject> = msg_send![class!(PDFDocument), alloc];
        let document: Option<Retained<AnyObject>> = msg_send![alloc, initWithData: &*data];
        let document = document?;
        msg_send![&*document, printOperationForPrintInfo: &*info, scalingMode: 2isize, autoRotate: true]
    }
}

#[tauri::command]
pub async fn print_pdf(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Missing PDF".into());
    };
    let bytes = bytes.clone();
    let (send, mut receive) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let main = MainThreadMarker::new().expect("AppKit main thread");
        let result = operation(&bytes, main).ok_or("Invalid PDF").map(|job| {
            job.setShowsPrintPanel(true);
            // Returning false also covers cancellation in the system panel.
            job.runOperation();
        });
        let _ = send.try_send(result);
    })
    .map_err(|e| e.to_string())?;
    receive
        .recv()
        .await
        .ok_or("Print panel unavailable")?
        .map_err(String::from)
}
