//! The program as a shell sees it: what goes to which stream, and the exit code.

// Failing is the test's job
#![allow(clippy::unwrap_used)]

use std::fs;
use std::io::Write as _;
use std::process::{Command, Output, Stdio};

use tempfile::TempDir;

fn program(data_dir: &TempDir) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_magical-merchant"));
    command.arg("--data-dir").arg(data_dir.path());
    command
}

fn text(stream: &[u8]) -> &str {
    std::str::from_utf8(stream).unwrap()
}

fn with_stdin(command: &mut Command, typed: &str) -> Output {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(typed.as_bytes())
        .unwrap();
    child.wait_with_output().unwrap()
}

#[test]
fn a_scrawl_line_from_an_argument_or_a_pipe_is_added() {
    let dir = TempDir::new().unwrap();

    let given = program(&dir)
        .args(["scrawl", "add", "-m", "given"])
        .output()
        .unwrap();
    let piped = with_stdin(program(&dir).args(["scrawl", "add"]), "piped\n");
    let blank = with_stdin(program(&dir).args(["scrawl", "add"]), " \n");

    assert_eq!(text(&given.stderr), "added to today's scrawl\n");
    assert_eq!(text(&piped.stderr), "added to today's scrawl\n");
    assert_eq!(text(&blank.stderr), "nothing written, no entry added\n");
    let shown = program(&dir).args(["scrawl", "show"]).output().unwrap();
    let lines: Vec<&str> = text(&shown.stdout)
        .lines()
        .map(|line| line.split_once("  ").unwrap().1)
        .collect();
    assert_eq!(lines, ["given", "piped"]);
}

/// Whoever piped the line in has only the exit code to tell that it is gone.
#[test]
fn a_scrawl_line_that_could_not_be_saved_is_a_failure() {
    let dir = TempDir::new().unwrap();
    fs::write(dir.path().join("data"), "in the way of the directory").unwrap();

    let given = program(&dir)
        .args(["scrawl", "add", "-m", "a line"])
        .output()
        .unwrap();
    let piped = with_stdin(program(&dir).args(["scrawl", "add"]), "a line");

    for output in [given, piped] {
        assert!(!output.status.success(), "{output:?}");
        assert!(text(&output.stderr).starts_with("Error: "), "{output:?}");
    }
}
