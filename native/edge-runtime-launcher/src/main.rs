use std::ffi::OsString;
use std::io;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::process::{Command, ExitCode, ExitStatus, Stdio};

const INVOCATION_ERROR: u8 = 2;
const LAUNCH_ERROR: u8 = 127;
const ABNORMAL_EXIT: u8 = 1;

#[derive(Debug, PartialEq, Eq)]
struct Invocation {
    node: OsString,
    script: OsString,
    config: OsString,
}

fn parse_args<I>(args: I) -> Result<Invocation, String>
where
    I: IntoIterator<Item = OsString>,
{
    let args: Vec<OsString> = args.into_iter().collect();
    if args.len() != 6 {
        return Err(String::from(
            "expected exactly: --node NODE --script SCRIPT --config CONFIG",
        ));
    }

    let expected_flags = ["--node", "--script", "--config"];
    let mut values = Vec::with_capacity(expected_flags.len());
    for (index, expected_flag) in expected_flags.iter().enumerate() {
        let flag_index = index * 2;
        if args[flag_index] != *expected_flag {
            return Err(format!(
                "expected {expected_flag} at argument {}",
                flag_index + 1
            ));
        }
        let value = &args[flag_index + 1];
        if value.is_empty() {
            return Err(format!("{expected_flag} requires a non-empty value"));
        }
        values.push(value.clone());
    }

    Ok(Invocation {
        node: values[0].clone(),
        script: values[1].clone(),
        config: values[2].clone(),
    })
}

fn launch(invocation: Invocation) -> io::Result<ExitStatus> {
    let mut command = Command::new(invocation.node);
    command
        .arg(invocation.script)
        .arg("edge-runtime")
        .arg("run")
        .arg("--native-package")
        .arg("--config")
        .arg(invocation.config)
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

    #[cfg(unix)]
    {
        // The launcher must not remain as a second parent on Unix. `exec` keeps
        // the inherited stdio and replaces this process without invoking a shell.
        Err(command.exec())
    }

    #[cfg(windows)]
    {
        let mut child = command.spawn()?;
        child.wait()
    }

    #[cfg(all(not(unix), not(windows)))]
    command.status()
}

fn status_code(status: ExitStatus) -> u8 {
    status
        .code()
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(ABNORMAL_EXIT)
}

fn main() -> ExitCode {
    let invocation = match parse_args(std::env::args_os().skip(1)) {
        Ok(invocation) => invocation,
        Err(message) => {
            eprintln!("edge-runtime-launcher: {message}");
            return ExitCode::from(INVOCATION_ERROR);
        }
    };

    match launch(invocation) {
        Ok(status) => ExitCode::from(status_code(status)),
        Err(error) => {
            eprintln!("edge-runtime-launcher: failed to launch node: {error}");
            ExitCode::from(LAUNCH_ERROR)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<OsString> {
        values.iter().map(OsString::from).collect()
    }

    #[test]
    fn accepts_only_the_fixed_argument_sequence() {
        let invocation = parse_args(args(&[
            "--node",
            "/usr/bin/node",
            "--script",
            "/opt/edge/runtime.mjs",
            "--config",
            "/etc/ling/edge.json",
        ]))
        .expect("fixed invocation should parse");

        assert_eq!(invocation.node, OsString::from("/usr/bin/node"));
        assert_eq!(invocation.script, OsString::from("/opt/edge/runtime.mjs"));
        assert_eq!(invocation.config, OsString::from("/etc/ling/edge.json"));
    }

    #[test]
    fn rejects_missing_extra_or_reordered_arguments() {
        for values in [
            &[
                "--node",
                "/usr/bin/node",
                "--script",
                "/opt/edge/runtime.mjs",
                "--config",
            ][..],
            &[
                "--node",
                "/usr/bin/node",
                "--script",
                "/opt/edge/runtime.mjs",
                "--config",
                "/etc/ling/edge.json",
                "--extra",
            ][..],
            &[
                "--script",
                "/opt/edge/runtime.mjs",
                "--node",
                "/usr/bin/node",
                "--config",
                "/etc/ling/edge.json",
            ][..],
        ] {
            assert!(parse_args(args(values)).is_err());
        }
    }

    #[test]
    fn rejects_empty_values() {
        assert!(
            parse_args(args(&[
                "--node",
                "",
                "--script",
                "/opt/edge/runtime.mjs",
                "--config",
                "/etc/ling/edge.json",
            ]))
            .is_err()
        );
    }

    #[test]
    fn preserves_normal_exit_codes_and_maps_abnormal_exit() {
        assert_eq!(status_code(exit_status(0)), 0);
        assert_eq!(status_code(exit_status(42)), 42);
        assert_eq!(status_code(exit_status_without_code()), ABNORMAL_EXIT);
    }

    #[cfg(unix)]
    fn exit_status(code: i32) -> ExitStatus {
        use std::os::unix::process::ExitStatusExt;
        ExitStatus::from_raw(code << 8)
    }

    #[cfg(windows)]
    fn exit_status(code: i32) -> ExitStatus {
        use std::os::windows::process::ExitStatusExt;
        ExitStatus::from_raw(code)
    }

    #[cfg(unix)]
    fn exit_status_without_code() -> ExitStatus {
        use std::os::unix::process::ExitStatusExt;
        ExitStatus::from_raw(9)
    }

    #[cfg(windows)]
    fn exit_status_without_code() -> ExitStatus {
        use std::os::windows::process::ExitStatusExt;
        ExitStatus::from_raw(0xC000_0005)
    }
}
