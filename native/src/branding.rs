pub const NAME: &str = "pi-desktop";

pub fn localized(key: &str, template: &str) -> String {
    match key {
        "chat.localFileOpenHint" | "message.trayHint" | "message.trayOpen"
        | "message.trayRunning" | "settings.generalDescription" => template
            .replace("Pi Desktop", NAME).replace("pi-desktop", NAME),
        _ => template.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_client_names_match_in_all_languages_without_changing_content() {
        for locale in ["en", "zh-CN", "zh-TW"] {
            for key in ["chat.localFileOpenHint", "message.trayHint", "message.trayOpen", "message.trayRunning", "settings.generalDescription"] {
                let text=crate::i18n::translate(locale,key);
                assert!(text.contains(NAME),"{locale} {key}: {text}");
                for old in ["Pi Desktop", "Rust Pi", "rust-pi"] {assert!(!text.contains(old));}
            }
        }
        let path="C:/pi-desktop/Rust Pi/Pi Desktop.md";
        assert_eq!(crate::i18n::translate("en",path),path);
        assert_eq!(localized("arbitrary",path),path);
    }
}
