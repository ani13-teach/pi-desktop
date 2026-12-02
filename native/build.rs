use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows")
        || env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("gnu")
    {
        return;
    }
    let architecture = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86_64") => "x64",
        Ok("x86") => "x86",
        Ok("aarch64") => "arm64",
        _ => panic!("Unsupported WebView2 architecture"),
    };
    let home = env::var_os("CARGO_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("USERPROFILE").expect("USERPROFILE")).join(".cargo")
        });
    let registries = fs::read_dir(home.join("registry/src")).expect("Cargo registry source cache");
    let loader = registries
        .filter_map(Result::ok)
        .map(|registry| {
            registry
                .path()
                .join("webview2-com-sys-0.38.2")
                .join(architecture)
                .join("WebView2Loader.dll")
        })
        .find(|path| path.is_file())
        .expect("Pinned WebView2Loader.dll is missing from the Cargo cache");
    println!("cargo:rerun-if-changed={}", loader.display());
    let output = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR"));
    let profile = output.ancestors().nth(3).expect("Cargo profile directory");
    fs::copy(&loader, profile.join("WebView2Loader.dll"))
        .expect("Copy WebView2 loader beside the executable");
}
