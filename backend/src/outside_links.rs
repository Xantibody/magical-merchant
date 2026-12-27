//! Entry: a link in a record leads out of the app.
//!
//! The window has no address bar and no back button, and on Android the page that hears the
//! system's back is the one just left. A web page opened in it was the end of the session, so
//! it opens in the browser instead and the window stays where it was.

use tauri::plugin::{self, TauriPlugin};
use tauri::{AppHandle, Manager as _, Wry};
use tauri_plugin_opener::OpenerExt as _;
use url::Url;

/// Asked before any window of the app moves to another page, by whichever link and screen.
pub(crate) fn plugin() -> TauriPlugin<Wry> {
    plugin::Builder::new("outside-links")
        .on_navigation(|webview, url| {
            let app = webview.app_handle();
            let dev = app.config().build.dev_url.as_ref();
            let outside = leads_outside(url, dev.filter(|_| tauri::is_dev()));
            if outside {
                open(app.clone(), url.to_string());
            }
            !outside
        })
        .build()
}

/// On Android the opener waits for an answer from the main thread, which is the one that asks
/// about the page, so it is called from another.
fn open(app: AppHandle, url: String) {
    std::thread::spawn(move || {
        if let Err(e) = app.opener().open_url(url, None::<&str>) {
            eprintln!("could not open a link outside the app: {e}");
        }
    });
}

/// What `WebView`s on Android and Windows call the app's own pages. Elsewhere they have a scheme
/// of their own, `tauri:`.
const OWN_HOST: &str = "tauri.localhost";

/// Whether the browser (or the mail and phone apps) should have it. `dev` is where the pages
/// come from while the app is being worked on.
fn leads_outside(url: &Url, dev: Option<&Url>) -> bool {
    match url.scheme() {
        "mailto" | "tel" => true,
        "http" | "https" => {
            url.host_str() != Some(OWN_HOST) && dev.is_none_or(|dev| dev.origin() != url.origin())
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outside(url: &str, dev: Option<&str>) -> bool {
        let dev = dev.map(|dev| Url::parse(dev).unwrap());
        leads_outside(&Url::parse(url).unwrap(), dev.as_ref())
    }

    #[test]
    fn a_web_page_opens_outside() {
        assert!(outside("https://example.com/a?b=c#d", None));
        assert!(outside("http://example.com", None));
    }

    #[test]
    fn mail_and_phone_open_outside() {
        assert!(outside("mailto:someone@example.com", None));
        assert!(outside("tel:+81300000000", None));
    }

    #[test]
    fn the_apps_own_pages_stay_on_every_platform() {
        assert!(!outside("tauri://localhost/notes", None));
        assert!(!outside("http://tauri.localhost/notes", None));
        assert!(!outside("https://tauri.localhost/notes", None));
    }

    /// `just dev` serves the pages over http, like any web page.
    #[test]
    fn the_dev_server_stays_and_its_neighbours_do_not() {
        let dev = Some("http://localhost:1420/");
        assert!(!outside("http://localhost:1420/notes", dev));
        assert!(outside("http://localhost:3000/", dev));
        assert!(outside("http://localhost:1420/", None));
    }

    /// The page moves to these by itself, and no other app could open them.
    #[test]
    fn what_no_other_app_opens_stays() {
        assert!(!outside("about:blank", None));
        assert!(!outside("blob:tauri://localhost/4f1c", None));
    }
}
