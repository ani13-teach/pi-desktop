#[cfg(windows)]
#[path = "platform/windows.rs"]
mod windows;
#[cfg(windows)]
pub use windows::{Job, alert, play_pcm, proxy, reveal_path, ui_locale, user_locale, utc_stamp, window_visible};
#[cfg(not(windows))]
pub fn alert(_: &rune::WindowHandle,_:&str)->Result<(),String>{Err("System dialog unavailable".into())}
#[cfg(not(windows))]
pub fn reveal_path(_: &str,_:bool)->Result<(),String>{Err("System file navigation unavailable".into())}
#[cfg(not(windows))]
pub fn play_pcm(_: &'static [u8], _: u32) -> Result<(), String> {
    Err("Audio output unavailable".into())
}

#[cfg(not(windows))]
pub fn window_visible(_: &rune::WindowHandle) -> bool {
    true
}
pub fn clipboard_text(text: &str) -> String {
    #[cfg(windows)]
    {
        text.replace("\r\n", "\n").replace('\n', "\r\n")
    }
    #[cfg(not(windows))]
    {
        text.to_owned()
    }
}

#[cfg(all(test, windows))]
mod clipboard_tests {
    #[test]
    fn windows_clipboard_newlines_are_crlf_and_idempotent() {
        let text = super::clipboard_text("first\n第二行\r\nlast");
        assert_eq!(text, "first\r\n第二行\r\nlast");
        assert_eq!(super::clipboard_text(&text), text);
    }
}

pub fn hidden(command: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
}

#[cfg(not(windows))]
pub fn utc_stamp() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .to_string()
}

#[cfg(not(windows))]
pub fn user_locale() -> String {
    "en".into()
}

#[cfg(not(windows))]
pub fn ui_locale() -> String {
    user_locale()
}

#[cfg(not(windows))]
pub struct Job;
#[cfg(not(windows))]
impl Job {
    pub fn attach(_: &std::process::Child) -> Result<Self, String> {
        Ok(Self)
    }
}
#[cfg(not(windows))]
pub fn proxy(_: &str) -> Result<String, String> {
    Ok("DIRECT".into())
}
