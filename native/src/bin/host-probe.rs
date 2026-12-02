#[path = "../bridge.rs"]
mod bridge;
#[path = "../platform.rs"]
mod platform;
fn main() {
    match bridge::Client::start() {
        Ok(client) => {
            println!("{}", client.http("/api/sessions", None).unwrap());
            client.shutdown();
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
