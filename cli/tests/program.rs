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

/// `list | head` closes the pipe while there is more to come.
#[test]
fn a_reader_that_leaves_early_is_no_failure() {
    let dir = TempDir::new().unwrap();
    let created = with_stdin(program(&dir).arg("new"), "# Title\n\nbody");
    assert!(created.status.success(), "{created:?}");

    for command in ["list", "show"] {
        let (reader, writer) = std::io::pipe().unwrap();
        drop(reader);
        let output = program(&dir).arg(command).stdout(writer).output().unwrap();

        assert!(output.status.success(), "{command}: {output:?}");
        assert_eq!(text(&output.stderr), "", "{command}");
    }
}

/// The body goes to stdout as it is, so it can be piped on.
#[test]
fn show_prints_the_body_and_nothing_else() {
    let dir = TempDir::new().unwrap();
    with_stdin(program(&dir).arg("new"), "# Title\n\nbody\n");

    let shown = program(&dir).arg("show").output().unwrap();

    assert_eq!(text(&shown.stdout), "# Title\n\nbody\n");
    assert_eq!(text(&shown.stderr), "");
}

/// An import is followed by a sync, and nobody looks at the words between the two.
#[test]
fn a_sync_with_nowhere_to_go_is_a_failure() {
    let dir = TempDir::new().unwrap();

    let output = program(&dir).arg("sync").output().unwrap();

    assert!(!output.status.success(), "{output:?}");
    assert!(
        text(&output.stderr).contains("the app's Settings"),
        "{output:?}"
    );
}

/// `$VISUAL` goes before `$EDITOR`, and one that is set to nothing is as good as not set.
#[cfg(unix)]
#[test]
fn the_editor_is_the_one_the_environment_names() {
    let dir = TempDir::new().unwrap();
    let editor = |name: &str| {
        let script = dir.path().join(name);
        fs::write(&script, format!("echo 'by {name}' > \"$1\"\n")).unwrap();
        format!("sh {}", script.display())
    };
    let (visual, plain) = (editor("visual"), editor("plain"));
    with_stdin(program(&dir).arg("new"), "before");

    for (named, written) in [(visual.as_str(), "by visual\n"), (" ", "by plain\n")] {
        let edited = program(&dir)
            .args(["edit", "--last"])
            .env("VISUAL", named)
            .env("EDITOR", &plain)
            .output()
            .unwrap();

        assert!(edited.status.success(), "{edited:?}");
        let shown = program(&dir).arg("show").output().unwrap();
        assert_eq!(text(&shown.stdout), written);
    }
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
