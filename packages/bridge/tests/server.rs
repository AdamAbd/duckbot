#![cfg(target_os = "linux")]

use std::process::Command;

#[test]
fn rejects_private_arguments_before_setup() {
    let result = Command::new(env!("CARGO_BIN_EXE_duckbot-bridge"))
        .args(["pair", "secret-code", "private-prompt", "private-output"])
        .output()
        .unwrap();
    assert_eq!(result.status.code(), Some(1));
    assert!(result.stdout.is_empty());
    assert_eq!(result.stderr, b"Usage: duckbot pair | status | unpair\n");
}
