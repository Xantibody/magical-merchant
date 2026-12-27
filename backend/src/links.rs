//! Entry: the OS opened the app with a `magical-merchant://` link.
//!
//! A `magical-merchant://scrawl?text=…` link writes the line with no window at all (78): that is
//! what a Shortcut run from Spotlight opens, and an empty one opens the one-line window
//! instead. The widget's own links share the scheme and are left to the page.

use magical_merchant_core::domain::device::{ClientContext, probe_with_client};
use tauri::AppHandle;
use tauri_plugin_deep_link::DeepLinkExt as _;

use crate::services::core_location;
use crate::services::tauri::app_base_dir;
#[cfg(desktop)]
use crate::services::windows::show_capture_window;
use crate::services::windows::tell_scrawl_captured;

/// The line a `magical-merchant://scrawl` link carries, if it is one. `Some("")` is a link with
/// nothing to write, which opens the window instead.
fn link_text(url: &url::Url) -> Option<String> {
    if url.host_str() != Some("scrawl") {
        return None;
    }
    Some(
        url.query_pairs()
            .find(|(key, _)| key == "text")
            .map(|(_, value)| value.trim().to_string())
            .unwrap_or_default(),
    )
}

/// Hears every link from here on, the one the app was started with included.
///
/// A link that starts the app arrives as the launch URL. The `new-url` event only fires when
/// the app was already running, so a line sent from a Shortcut is lost unless both are read.
pub(crate) fn listen(app: &AppHandle) {
    // `get_current` is a synchronous plugin call, so setup does not wait on it
    let launch = app.clone();
    std::thread::spawn(move || {
        if let Ok(Some(urls)) = launch.deep_link().get_current() {
            on_links(&launch, &urls);
        }
    });

    let handle = app.clone();
    app.deep_link()
        .on_open_url(move |event| on_links(&handle, &event.urls()));
}

/// A Scrawl line from Spotlight or a Shortcut (78) is written here, before any page could be
/// asked, so it lands even while the app is still starting. An empty one opens the window.
/// Runs off the main thread: the save probes the device and writes a file, and on Android
/// `app_base_dir` waits for an answer that the thread the links arrive on would carry.
fn on_links(app: &AppHandle, urls: &[url::Url]) {
    for text in urls.iter().filter_map(link_text) {
        if text.is_empty() {
            #[cfg(desktop)]
            show_capture_window(app);
            continue;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            let saved = app_base_dir(&app).and_then(|dir| {
                let context = probe_with_client(ClientContext::default(), core_location::latest);
                magical_merchant_core::save_scrawl_entry(
                    &dir,
                    &text,
                    &context,
                    magical_merchant_core::Source::App,
                )
                .map_err(|e| e.to_string())
            });
            if saved.is_ok() {
                tell_scrawl_captured(&app, "link");
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(raw: &str) -> url::Url {
        url::Url::parse(raw).unwrap()
    }

    #[test]
    fn a_scrawl_link_carries_its_line() {
        assert_eq!(
            link_text(&url("magical-merchant://scrawl?text=%E7%89%9B%E4%B9%B3%20")),
            Some("牛乳".to_string())
        );
    }

    /// A Shortcut with no text asks for the window rather than an empty record
    #[test]
    fn an_empty_scrawl_link_asks_for_the_window() {
        assert_eq!(
            link_text(&url("magical-merchant://scrawl")),
            Some(String::new())
        );
        assert_eq!(
            link_text(&url("magical-merchant://scrawl?text=")),
            Some(String::new())
        );
    }

    /// The widget's links share the scheme and must write nothing
    #[test]
    fn other_links_are_not_lines() {
        assert_eq!(
            link_text(&url("magical-merchant://widget/new-note?text=x")),
            None
        );
    }
}
