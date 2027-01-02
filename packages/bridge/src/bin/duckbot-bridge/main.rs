#[cfg(target_os = "linux")]
mod accounts;
#[cfg(target_os = "linux")]
mod keys;
#[cfg(target_os = "linux")]
mod server;

#[cfg(target_os = "linux")]
fn main() {
    std::panic::set_hook(Box::new(|_| eprintln!("The Bridge stopped unexpectedly.")));
    let mut args = std::env::args_os().skip(1);
    let action = args.next();
    let code = match (action.as_deref().and_then(|s| s.to_str()), args.next()) {
        (Some(command @ ("pair" | "status" | "unpair")), None) => server::run(command),
        _ => Err("Usage: duckbot pair | status | unpair"),
    };
    std::process::exit(code.unwrap_or_else(|message| {
        eprintln!("{message}");
        1
    }));
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("The Bridge command needs Linux.");
    std::process::exit(1);
}
