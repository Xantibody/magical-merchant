//! An S3-compatible bucket, reached with a key of its own. It reads, lists and writes
//! objects, nothing else; what they mean is the caller's.
//!
//! The `reqwest::Client` is received, not built here: Android alone has to build it with a
//! TLS setup of its own, and that decision can only live on the app side.

use std::time::Duration;

use reqwest::StatusCode;
use rusty_s3::actions::ListObjectsV2;
use rusty_s3::{Credentials, S3Action, UrlStyle};
use url::Url;

use crate::utils::error::{SyncError, describe};

/// How long a signature holds. It carries the device's clock, and a clock that runs slow
/// has used up some of this before the request is even sent.
const SIGNATURE_LIFE: Duration = Duration::from_hours(1);

/// For one request as a whole. Long enough for the first upload of every note over a slow
/// line, short enough that a dead one is not a sync that never ends.
const REQUEST_TIMEOUT: Duration = Duration::from_mins(2);

/// Where a bucket is. The key is passed beside it: this one may be printed.
#[derive(Debug, Clone, Copy)]
pub struct Address<'a> {
    /// The one Cloudflare shows on the bucket's settings page: it ends with the bucket's name.
    pub url: &'a str,
    pub region: &'a str,
}

#[derive(Debug, Clone)]
pub struct Bucket {
    http: reqwest::Client,
    address: rusty_s3::Bucket,
    key: Credentials,
}

impl Bucket {
    pub fn new(
        http: reqwest::Client,
        address: Address<'_>,
        key_id: &str,
        secret: &str,
    ) -> Result<Self, SyncError> {
        let (endpoint, name) = split(address.url).ok_or_else(|| {
            SyncError::new(
                "badBucketUrl",
                "Not a bucket's URL. It starts with https:// and ends with the bucket's name, \
                 like https://<account>.r2.cloudflarestorage.com/<bucket>.",
            )
        })?;
        let region = address.region.to_string();
        let address = rusty_s3::Bucket::new(endpoint, UrlStyle::Path, name, region)
            .map_err(|e| SyncError::other(format!("Not a bucket's address: {e}")))?;
        Ok(Self {
            http,
            address,
            key: Credentials::new(key_id, secret),
        })
    }

    /// The bucket's own URL: the same for every device, whichever key it holds.
    #[must_use]
    pub fn url(&self) -> &str {
        self.address.base_url().as_str()
    }

    /// The object, or `None` when there is none under that name.
    pub async fn get(&self, name: &str) -> Result<Option<Vec<u8>>, SyncError> {
        let url = self
            .address
            .get_object(Some(&self.key), name)
            .sign(SIGNATURE_LIFE);
        let answer = self.send(self.http.get(url)).await?;
        if answer.status().is_success() {
            let content = answer.bytes().await.map_err(network_error)?;
            return Ok(Some(content.into()));
        }
        let status = answer.status();
        let body = answer.text().await.unwrap_or_default();
        if status == StatusCode::NOT_FOUND && error_code(&body) == Some("NoSuchKey") {
            return Ok(None);
        }
        Err(refusal(status, &body))
    }

    /// Every name under `prefix` that sorts after `after`, in order.
    pub async fn list(&self, prefix: &str, after: &str) -> Result<Vec<String>, SyncError> {
        let mut names = Vec::new();
        let mut rest: Option<String> = None;
        loop {
            let mut action = self.address.list_objects_v2(Some(&self.key));
            action.with_prefix(prefix);
            action.with_start_after(after);
            if let Some(token) = &rest {
                action.with_continuation_token(token);
            }
            let request = self.http.get(action.sign(SIGNATURE_LIFE));
            let answer = self.send(request).await?;
            let status = answer.status();
            let body = answer.text().await.map_err(network_error)?;
            if !status.is_success() {
                return Err(refusal(status, &body));
            }
            let page = ListObjectsV2::parse_response(&body)
                .map_err(|e| SyncError::other(format!("Not a list of objects: {e}")))?;
            names.extend(page.contents.into_iter().map(|object| object.key));
            rest = page.next_continuation_token;
            if rest.is_none() {
                return Ok(names);
            }
        }
    }

    /// Writes an object that does not exist yet. `false`, with nothing written, when the name
    /// is taken.
    pub async fn create(&self, name: &str, content: Vec<u8>) -> Result<bool, SyncError> {
        // The header is signed as well as sent, so it cannot get lost on the way
        let mut action = self.address.put_object(Some(&self.key), name);
        action.headers_mut().insert("if-none-match", "*");
        let request = self
            .http
            .put(action.sign(SIGNATURE_LIFE))
            .header("if-none-match", "*")
            .body(content);
        let answer = self.send(request).await?;
        match answer.status() {
            status if status.is_success() => Ok(true),
            // 409: AWS while another write of the name is under way, R2 for a name under a
            // bucket lock
            StatusCode::PRECONDITION_FAILED | StatusCode::CONFLICT => Ok(false),
            status => Err(refusal(status, &answer.text().await.unwrap_or_default())),
        }
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Result<reqwest::Response, SyncError> {
        request
            .timeout(REQUEST_TIMEOUT)
            .send()
            .await
            .map_err(network_error)
    }
}

/// The server's URL and the bucket's name, which is the last thing in the path.
fn split(url: &str) -> Option<(Url, String)> {
    let mut endpoint = Url::parse(url).ok()?;
    if !matches!(endpoint.scheme(), "https" | "http") {
        return None;
    }
    endpoint.set_query(None);
    endpoint.set_fragment(None);
    let path = endpoint.path().trim_end_matches('/').to_string();
    let (parent, name) = path.rsplit_once('/')?;
    endpoint.set_path(parent);
    (!name.is_empty()).then(|| (endpoint, name.to_string()))
}

/// The URL is taken out: it carries the signature, and this message is shown and logged.
fn network_error(e: reqwest::Error) -> SyncError {
    SyncError::new(
        "network",
        format!("Network error: {}", describe(&e.without_url())),
    )
}

fn refusal(status: StatusCode, body: &str) -> SyncError {
    let code = error_code(body).unwrap_or("no reason given");
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return SyncError::new(
            "notAuthenticated",
            format!("The bucket refused the access key ({code})."),
        );
    }
    SyncError::other(format!("The bucket answered {status} ({code})."))
}

/// `<Code>` of an S3 error document.
fn error_code(body: &str) -> Option<&str> {
    let (_, rest) = body.split_once("<Code>")?;
    Some(rest.split_once("</Code>")?.0)
}

#[cfg(test)]
mod tests {
    use super::{Address, Bucket, error_code};
    use crate::utils::error::SyncError;
    use magical_merchant_test_bucket::{KEY_ID, REGION, SECRET, TestBucket};

    fn open(url: &str, secret: &str) -> Result<Bucket, SyncError> {
        let address = Address {
            url,
            region: REGION,
        };
        Bucket::new(reqwest::Client::new(), address, KEY_ID, secret)
    }

    #[tokio::test]
    async fn an_object_comes_back_as_it_was_written() {
        let server = TestBucket::start().await;
        let bucket = open(&server.url, SECRET).unwrap();

        assert!(
            bucket
                .create("log/0000000001", b"one\0\xff".to_vec())
                .await
                .unwrap()
        );

        assert_eq!(
            bucket.get("log/0000000001").await.unwrap(),
            Some(b"one\0\xff".to_vec())
        );
    }

    #[tokio::test]
    async fn an_object_that_is_not_there_is_none() {
        let server = TestBucket::start().await;

        let missing = open(&server.url, SECRET)
            .unwrap()
            .get("log/0000000001")
            .await;

        assert_eq!(missing.unwrap(), None);
    }

    /// What the whole log rests on: a name is written once, by one device.
    #[tokio::test]
    async fn a_name_that_is_taken_is_not_written_again() {
        let server = TestBucket::start().await;
        let bucket = open(&server.url, SECRET).unwrap();
        bucket
            .create("log/0000000001", b"one".to_vec())
            .await
            .unwrap();

        assert!(
            !bucket
                .create("log/0000000001", b"two".to_vec())
                .await
                .unwrap()
        );
        assert_eq!(
            bucket.get("log/0000000001").await.unwrap(),
            Some(b"one".to_vec())
        );
    }

    /// A bucket answers with a thousand names at a time.
    #[tokio::test]
    async fn a_list_goes_on_past_the_first_page_and_starts_after_a_name() {
        let server = TestBucket::start().await;
        let bucket = open(&server.url, SECRET).unwrap();
        let log = server.objects().as_ref().join("log");
        std::fs::create_dir(&log).unwrap();
        for number in 1..=1_205 {
            std::fs::write(log.join(format!("{number:010}")), "").unwrap();
        }
        bucket.create("other/1", Vec::new()).await.unwrap();

        let names = bucket.list("log/", "log/0000000003").await.unwrap();

        let expected: Vec<String> = (4..=1_205).map(|n| format!("log/{n:010}")).collect();
        assert_eq!(names, expected);
        assert_eq!(
            bucket.list("log/", "log/0000001205").await.unwrap(),
            Vec::<String>::new()
        );
    }

    #[tokio::test]
    async fn a_wrong_key_is_told_apart_from_other_failures() {
        let server = TestBucket::start().await;
        let bucket = open(&server.url, "not the secret").unwrap();

        let read = bucket.get("log/0000000001").await.unwrap_err();
        let written = bucket
            .create("log/0000000001", Vec::new())
            .await
            .unwrap_err();

        for refused in [read, written] {
            assert_eq!(refused.kind, "notAuthenticated");
            assert!(
                refused.message.contains("SignatureDoesNotMatch"),
                "{refused}"
            );
        }
    }

    /// Nobody listens there. The error is shown to the user and written to logs.
    #[tokio::test]
    async fn a_bucket_out_of_reach_is_a_network_error_without_the_signature() {
        let bucket = open("http://127.0.0.1:1/notes", SECRET).unwrap();

        let error = bucket.get("log/0000000001").await.unwrap_err();

        assert_eq!(error.kind, "network");
        assert!(!error.message.contains("X-Amz"), "{error}");
    }

    /// Cloudflare shows two URLs, and the one that comes with a new key has no bucket in it.
    #[test]
    fn a_url_that_does_not_name_a_bucket_is_refused_before_any_request() {
        for url in [
            "",
            "r2.example.com/notes",
            "ftp://r2.example.com/notes",
            "https://r2.example.com",
            "https://r2.example.com/",
        ] {
            let refused = open(url, SECRET).unwrap_err();
            assert_eq!(refused.kind, "badBucketUrl", "url: {url}");
        }
    }

    /// The address of a bucket is also how a device tells one from another, so two ways to
    /// paste the same URL have to come out as one.
    #[test]
    fn a_bucket_is_named_by_the_last_part_of_its_url() {
        for (pasted, url) in [
            (
                "https://r2.example.com/notes",
                "https://r2.example.com/notes/",
            ),
            (
                "https://R2.example.com/notes/?a=b#c",
                "https://r2.example.com/notes/",
            ),
            (
                "http://localhost:9000/storage/notes",
                "http://localhost:9000/storage/notes/",
            ),
        ] {
            assert_eq!(open(pasted, SECRET).unwrap().url(), url, "pasted: {pasted}");
        }
    }

    #[test]
    fn a_printed_bucket_does_not_give_the_secret_away() {
        let printed = format!(
            "{:?}",
            open("https://r2.example.com/notes", SECRET).unwrap()
        );

        assert!(!printed.contains(SECRET), "{printed}");
    }

    /// A 404 says two things: no such object, which is the end of the log, and no such
    /// bucket, which is a setting to correct.
    #[test]
    fn the_reason_is_read_out_of_the_error_document() {
        let document = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
            <Error><Code>NoSuchBucket</Code><Message>gone</Message></Error>";

        assert_eq!(error_code(document), Some("NoSuchBucket"));
        assert_eq!(error_code("<html>Bad Gateway</html>"), None);
    }
}
