//! What a device needs to reach the bucket, and the one line it travels to another device
//! as.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Deserialize;

use crate::utils::error::SyncError;

/// Says what the line is, and leaves room for another shape of it.
const CODE_PREFIX: &str = "mm1-";

#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct Connection {
    pub bucket_url: String,
    pub region: String,
    pub key_id: String,
    pub secret: String,
}

/// Without the secret: whatever is printed ends up in a log.
impl std::fmt::Debug for Connection {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Connection")
            .field("bucket_url", &self.bucket_url)
            .field("region", &self.region)
            .field("key_id", &self.key_id)
            .finish_non_exhaustive()
    }
}

impl Connection {
    /// The same without any blanks. None of the four can hold one, and pasting brings them
    /// along at the ends and where a chat app broke the line.
    #[must_use]
    pub fn cleaned(&self) -> Self {
        Self {
            bucket_url: without_blanks(&self.bucket_url),
            region: without_blanks(&self.region),
            key_id: without_blanks(&self.key_id),
            secret: without_blanks(&self.secret),
        }
    }

    /// One line to paste on another device. It is written another way, not made secret:
    /// whoever has it has the key.
    #[must_use]
    pub fn code(&self) -> String {
        // The last line end says that nothing was cut off
        let lines = format!(
            "{}\n{}\n{}\n{}\n",
            self.bucket_url, self.region, self.key_id, self.secret
        );
        format!("{CODE_PREFIX}{}", URL_SAFE_NO_PAD.encode(lines))
    }

    pub fn from_code(code: &str) -> Result<Self, SyncError> {
        read(&without_blanks(code)).ok_or_else(|| {
            SyncError::new(
                "badConnectionCode",
                "Not a connection code, or not all of it. Copy it again on the other device.",
            )
        })
    }
}

fn read(code: &str) -> Option<Connection> {
    let lines = URL_SAFE_NO_PAD
        .decode(code.strip_prefix(CODE_PREFIX)?)
        .ok()?;
    let lines = String::from_utf8(lines).ok()?;
    let mut values = lines.strip_suffix('\n')?.split('\n').map(str::to_string);
    let connection = Connection {
        bucket_url: values.next()?,
        region: values.next()?,
        key_id: values.next()?,
        secret: values.next()?,
    };
    values.next().is_none().then_some(connection)
}

fn without_blanks(text: &str) -> String {
    text.split_whitespace().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connection() -> Connection {
        Connection {
            bucket_url: "https://r2.example.com/notes".to_string(),
            region: "auto".to_string(),
            key_id: "key-id".to_string(),
            secret: "se/cr+et==".to_string(),
        }
    }

    #[test]
    fn a_code_carries_the_whole_connection() {
        assert_eq!(
            Connection::from_code(&connection().code()).unwrap(),
            connection()
        );
    }

    /// Chat apps make a link of what looks like one, and a link opens an app that takes the
    /// secret with it.
    #[test]
    fn a_code_is_one_word_and_no_link() {
        let code = connection().code();

        assert!(code.starts_with("mm1-"), "{code}");
        assert!(
            code.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')),
            "{code}"
        );
    }

    #[test]
    fn a_code_broken_over_lines_is_still_read() {
        let code = connection().code();
        let (start, end) = code.split_at(20);

        let read = Connection::from_code(&format!(" {start}\n  {end}\n")).unwrap();

        assert_eq!(read, connection());
    }

    /// Half a secret is a wrong key to the bucket, and the reader would go and make a new
    /// one. However much is missing, it is the code that has to be copied again.
    #[test]
    fn a_code_cut_short_is_not_taken_for_a_shorter_one() {
        let code = connection().code();

        for end in 0..code.len() {
            let refused = Connection::from_code(&code[..end]).unwrap_err();
            assert_eq!(refused.kind, "badConnectionCode", "{}", &code[..end]);
        }
    }

    #[test]
    fn something_else_is_not_a_code() {
        for text in [
            "",
            "https://r2.example.com/notes",
            "mm2-YQo",
            "mm1-!!!",
            &format!("{}YQo", connection().code()),
            &format!("mm1-{}", URL_SAFE_NO_PAD.encode("a\nb\nc\nd\ne\n")),
        ] {
            let refused = Connection::from_code(text).unwrap_err();
            assert_eq!(refused.kind, "badConnectionCode", "{text}");
        }
    }

    #[test]
    fn blanks_that_came_along_with_a_paste_are_dropped() {
        let pasted = Connection {
            bucket_url: " https://r2.example.com/notes\n".to_string(),
            region: "auto ".to_string(),
            key_id: "\tkey-id".to_string(),
            secret: "se/cr\n+et==".to_string(),
        };

        assert_eq!(pasted.cleaned(), connection());
    }

    #[test]
    fn a_printed_connection_does_not_give_the_secret_away() {
        assert_eq!(
            format!("{:?}", connection()),
            "Connection { bucket_url: \"https://r2.example.com/notes\", region: \"auto\", \
             key_id: \"key-id\", .. }"
        );
    }
}
