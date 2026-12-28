//! An S3-compatible bucket inside the test process: `s3s-fs` over a temporary directory,
//! reached over real HTTP and checking real signatures.

use std::path::Path;
use std::sync::Arc;

use hyper::body::Incoming;
use hyper::header::CONTENT_LENGTH;
use hyper::service::{Service, service_fn};
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto::Builder;
use s3s::auth::SimpleAuth;
use s3s::service::S3ServiceBuilder;
use s3s_fs::FileSystem;
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::sync::Mutex;

const NAME: &str = "notes";
pub const REGION: &str = "auto";
pub const KEY_ID: &str = "test-key";
pub const SECRET: &str = "test-secret";

fn length_required() -> Response<s3s::Body> {
    let document = "<Error><Code>MissingContentLength</Code></Error>".to_string();
    let mut answer = Response::new(s3s::Body::from(document));
    *answer.status_mut() = StatusCode::LENGTH_REQUIRED;
    answer
}

/// Runs as long as the test's runtime does.
#[derive(Debug)]
pub struct TestBucket {
    pub url: String,
    root: TempDir,
}

impl TestBucket {
    /// # Panics
    ///
    /// When the temporary directory or the port cannot be had: there is no test then.
    #[allow(clippy::unwrap_used)] // only tests start one, and they have nothing to recover to
    pub async fn start() -> Self {
        let root = TempDir::new().unwrap();
        std::fs::create_dir(root.path().join(NAME)).unwrap();
        let mut builder = S3ServiceBuilder::new(FileSystem::new(root.path()).unwrap());
        builder.set_auth(SimpleAuth::from_single(KEY_ID, SECRET));
        let s3 = builder.build();

        // AIDEV-NOTE: one request at a time. s3s-fs looks for the object and then writes it, so ten writes of one key with `If-None-Match: *` all answer 200; R2 lets exactly one through
        let turn = Arc::new(Mutex::new(()));
        let service = service_fn(move |request: Request<Incoming>| {
            let (s3, turn) = (s3.clone(), Arc::clone(&turn));
            async move {
                // R2 refuses these, and s3s takes them as empty
                if request.method() == Method::PUT
                    && !request.headers().contains_key(CONTENT_LENGTH)
                {
                    return Ok(length_required());
                }
                let _turn = turn.lock().await;
                Service::call(&s3, request).await
            }
        });

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/{NAME}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                // AIDEV-NOTE: without it Linux holds the body back until the client acknowledges the headers, 40 ms on every answer
                let _ = stream.set_nodelay(true);
                let service = service.clone();
                tokio::spawn(async move {
                    let _ = Builder::new(TokioExecutor::new())
                        .serve_connection(TokioIo::new(stream), service)
                        .await;
                });
            }
        });

        Self { url, root }
    }

    /// Where the objects lie as files, for a test that looks at or tampers with one behind
    /// the back of everyone using the bucket.
    #[must_use]
    pub fn objects(&self) -> impl AsRef<Path> + use<> {
        self.root.path().join(NAME)
    }
}
