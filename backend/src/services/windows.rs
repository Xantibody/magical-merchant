//! Tauri's webview windows: the floating one-line window, and the word every window hears
//! when a Scrawl line came in from outside the main one.

use tauri::{AppHandle, Emitter as _, Runtime};
// A phone has no one-line window, so nothing there looks one up
#[cfg(desktop)]
use tauri::Manager as _;

/// Told to every window after a line was written from outside the main one.
const SCRAWL_CAPTURED: &str = "scrawl-captured";

/// What wrote the line, as the main window's toast words it.
#[derive(Clone, serde::Serialize)]
struct Captured {
    via: &'static str,
}

/// Tells every window a Scrawl line came in from outside the main one, so a Scrawl on screen
/// rereads and says what came in. `via` is what wrote it: `window` or `link`.
pub(crate) fn tell_scrawl_captured<R: Runtime>(app: &AppHandle<R>, via: &'static str) {
    let _ = app.emit(SCRAWL_CAPTURED, Captured { via });
}

/// The floating window's label, and the capability that lets its page talk to the app.
#[cfg(desktop)]
pub(crate) const CAPTURE_WINDOW_LABEL: &str = "capture";

/// Builds the floating window once, hidden. Showing a window already loaded is what lets the
/// key answer at once, with the caret in the field, instead of waiting for a page to boot.
/// Transparent and without a frame: what shows is the pill itself, not a box around it.
#[cfg(desktop)]
pub(crate) fn create_capture_window(app: &AppHandle) -> tauri::Result<()> {
    tauri::WebviewWindowBuilder::new(
        app,
        CAPTURE_WINDOW_LABEL,
        tauri::WebviewUrl::App("capture.html".into()),
    )
    .title("Scrawl")
    // Tall enough for the rows a `/` or a tag hangs under the line; they are cut off at its edge
    .inner_size(640.0, 288.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .center()
    .build()?;
    Ok(())
}

/// Shows the window over whatever is in front and hands it the keys.
#[cfg(desktop)]
pub(crate) fn show_capture_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(CAPTURE_WINDOW_LABEL) else {
        return;
    };
    let _ = window.center();
    let _ = window.show();
    let _ = window.set_focus();
    let _ = app.emit_to(CAPTURE_WINDOW_LABEL, "capture://open", ());
}

/// Hides the window; its page keeps the half-typed line for the next time.
#[cfg(desktop)]
pub(crate) fn hide_capture_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(CAPTURE_WINDOW_LABEL) {
        let _ = window.hide();
    }
}
