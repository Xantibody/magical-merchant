//! Taking this device to a bucket and back. Trying it, keeping it and forgetting it is core's
//! (`magical_merchant_core::domain::sync::connect`); what stays here is the commands, and
//! telling the webview that the connection is another one.

use magical_merchant_core::domain::sync::connect::{completed, connect, disconnect, holds_secret};
use magical_merchant_core::domain::sync::connection::Connection;
use magical_merchant_core::domain::sync::key::DeviceSecrets;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::Mutex;

use super::run::http_client;
use crate::commands::error::CommandError;
use crate::services::tauri::app_base_dir;

/// Held while the connection is being changed, so that what was asked for last is what
/// stays.
static CHANGING: Mutex<()> = Mutex::const_new(());

/// The screen that connects is not the one that syncs, so it is told with an event.
const EVENT_CONNECTION_CHANGED: &str = "sync-connection-changed";

fn tell_connection_changed<R: Runtime>(handle: &AppHandle<R>) {
    // A webview that is gone has nobody left to tell
    let _ = handle.emit(EVENT_CONNECTION_CHANGED, ());
}

/// Tries the connection as it was typed, and keeps it when it works. An empty `secret` means
/// the one this device already holds for that key.
#[tauri::command]
pub(crate) async fn connect_sync<R: Runtime>(
    handle: AppHandle<R>,
    connection: Connection,
) -> Result<(), CommandError> {
    let _changing = CHANGING.lock().await;
    let base_dir = app_base_dir(&handle)?;
    let secrets = DeviceSecrets::new(&base_dir);
    let connection = completed(&base_dir, &connection, &secrets)?;
    connect(&base_dir, http_client()?, &connection, &secrets).await?;
    tell_connection_changed(&handle);
    Ok(())
}

/// The same with the one line copied on another device.
#[tauri::command]
pub(crate) async fn connect_sync_with_code<R: Runtime>(
    handle: AppHandle<R>,
    code: String,
) -> Result<(), CommandError> {
    connect_sync(handle, Connection::from_code(&code)?).await
}

/// That one line, for the connection as it was typed. It holds the secret.
#[tauri::command]
pub(crate) fn sync_connection_code<R: Runtime>(
    handle: AppHandle<R>,
    connection: Connection,
) -> Result<String, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    let connection = completed(&base_dir, &connection, &DeviceSecrets::new(&base_dir))?;
    Ok(connection.code())
}

#[tauri::command]
pub(crate) async fn disconnect_sync<R: Runtime>(handle: AppHandle<R>) -> Result<(), CommandError> {
    let _changing = CHANGING.lock().await;
    let base_dir = app_base_dir(&handle)?;
    disconnect(&base_dir, &DeviceSecrets::new(&base_dir))?;
    tell_connection_changed(&handle);
    Ok(())
}

#[tauri::command]
pub(crate) fn has_sync_key<R: Runtime>(handle: AppHandle<R>) -> Result<bool, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    holds_secret(&base_dir, &DeviceSecrets::new(&base_dir)).map_err(CommandError::from)
}

/// What these commands answer before a bucket or the OS keyring is asked, called through a
/// mock app over a temporary data directory.
#[cfg(test)]
#[allow(
    clippy::significant_drop_tightening,
    reason = "a test app holds the data directory until the test ends"
)]
mod tests {
    use super::*;
    use crate::test_app::test_app;
    use std::future::Future as _;
    use std::task::Poll;
    use tauri::async_runtime::block_on;

    fn typed(bucket_url: &str) -> Connection {
        Connection {
            bucket_url: bucket_url.to_string(),
            region: "auto".to_string(),
            key_id: "key-id".to_string(),
            secret: "secret".to_string(),
        }
    }

    #[test]
    fn a_connection_that_cannot_be_right_is_refused_and_not_kept() {
        let app = test_app();

        let no_bucket =
            block_on(connect_sync(app.handle(), typed("https://r2.example.com"))).unwrap_err();
        let no_code =
            block_on(connect_sync_with_code(app.handle(), "mm1-".to_string())).unwrap_err();

        assert_eq!(no_bucket.kind, "badBucketUrl");
        assert_eq!(no_code.kind, "badConnectionCode");
        assert!(!app.base().join("sync-config.json").exists());
    }

    /// The code of another device's key is made on this one before it is kept anywhere.
    #[test]
    fn a_code_is_made_of_what_was_typed() {
        let app = test_app();
        let typed = typed("https://r2.example.com/notes ");

        let code = sync_connection_code(app.handle(), typed.clone()).unwrap();

        assert_eq!(Connection::from_code(&code).unwrap(), typed.cleaned());
    }

    /// A try lasts as long as the bucket takes to answer. Run beside it, a disconnection
    /// would be over first and the try would then connect the device again.
    #[test]
    fn a_disconnection_waits_for_a_try_that_is_under_way() {
        let app = test_app();

        block_on(async {
            let under_way = CHANGING.lock().await;
            let mut asked = std::pin::pin!(disconnect_sync(app.handle()));
            let early = std::future::poll_fn(|cx| Poll::Ready(asked.as_mut().poll(cx))).await;
            assert!(early.is_pending());

            drop(under_way);
            asked.await.unwrap();
        });
    }

    #[test]
    fn a_device_never_set_up_holds_no_key() {
        assert!(!has_sync_key(test_app().handle()).unwrap());
    }
}
