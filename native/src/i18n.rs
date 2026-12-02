use serde_json::Value;
use std::{
    cell::Cell,
    collections::HashMap,
    sync::{
        Once, OnceLock,
        atomic::{AtomicU8, Ordering},
    },
};

pub const LOCALES: [(&str, &str); 3] = [
    ("en", "English"),
    ("zh-CN", "简体中文"),
    ("zh-TW", "繁體中文"),
];
thread_local! {static VIEW_LOCALE:Cell<&'static str>=const{Cell::new("zh-CN")};}
static NATIVE_LOCALE: AtomicU8 = AtomicU8::new(255);
struct Messages {
    locales: Value,
    extra: Value,
    reverse: HashMap<String, String>,
    patterns: Vec<String>,
}
fn messages() -> &'static Messages {
    static VALUE: OnceLock<Messages> = OnceLock::new();
    VALUE.get_or_init(|| {
        let locales: Value = serde_json::from_str(include_str!("../resources/locales.json"))
            .expect("registered locale messages");
        let extra: Value = serde_json::from_str(include_str!("../resources/native-labels.json"))
            .expect("native labels");
        let mut reverse = HashMap::new();
        let mut entries: Vec<_> = locales["zh-CN"]["messages"]
            .as_object()
            .unwrap()
            .iter()
            .collect();
        entries.sort_by_key(|(key, _)| {
            (
                !key.starts_with("common."),
                !key.starts_with("settings."),
                key.as_str(),
            )
        });
        for (key, value) in entries {
            if let Some(value) = value.as_str() {
                reverse
                    .entry(value.to_owned())
                    .or_insert_with(|| key.clone());
            }
        }
        let patterns = extra
            .as_object()
            .unwrap()
            .keys()
            .filter(|key| key.contains('{'))
            .cloned()
            .collect();
        Messages {
            patterns,
            locales,
            extra,
            reverse,
        }
    })
}
pub fn supported(locale: &str) -> bool {
    LOCALES.iter().any(|(id, _)| *id == locale)
}
pub fn resolve(locale: &str) -> &'static str {
    let normalized = locale.replace('_', "-").to_lowercase();
    if normalized == "zh-tw"
        || normalized == "zh-hk"
        || normalized == "zh-mo"
        || normalized.starts_with("zh-tw-")
        || normalized.starts_with("zh-hk-")
        || normalized.starts_with("zh-mo-")
        || normalized.starts_with("zh-hant")
    {
        "zh-TW"
    } else if normalized == "zh" || normalized.starts_with("zh-") {
        "zh-CN"
    } else {
        "en"
    }
}
pub fn default_locale() -> String {
    #[cfg(windows)]
    {
        return resolve(&crate::platform::user_locale()).into();
    }
    #[cfg(not(windows))]
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(value) = std::env::var(key) {
            if !value.is_empty() {
                return resolve(&value).into();
            }
        }
    }
    #[cfg(not(windows))]
    {
        resolve(&crate::platform::user_locale()).into()
    }
}
pub fn scoped<T>(locale: &str, render: impl FnOnce() -> T) -> T {
    struct Restore(&'static str);
    impl Drop for Restore {
        fn drop(&mut self) {
            VIEW_LOCALE.with(|value| value.set(self.0));
        }
    }
    let selected = if supported(locale) {
        resolve(locale)
    } else {
        "en"
    };
    let _restore = Restore(VIEW_LOCALE.with(|value| value.replace(selected)));
    render()
}
pub fn format(key: &str, fields: &[(&str, &str)]) -> String {
    let template = t(key);
    expand(&template, fields).unwrap_or(template)
}

pub fn t(value: impl AsRef<str>) -> String {
    VIEW_LOCALE.with(|locale| translate(locale.get(), value.as_ref()))
}
pub fn translate(locale: &str, value: &str) -> String {
    let all = messages();
    let selected = if supported(locale) { locale } else { "en" };
    let key = if all.locales["en"]["messages"][value].is_string() {
        Some(value)
    } else {
        all.reverse.get(value).map(String::as_str)
    };
    if let Some(key) = key {
        return crate::branding::localized(key, all.locales[selected]["messages"][key]
            .as_str()
            .or_else(|| all.locales["en"]["messages"][key].as_str())
            .unwrap_or(value));
    }
    if selected == "zh-CN" {
        return value.to_owned();
    }
    let language = if selected == "zh-TW" { 1 } else { 0 };
    if let Some(text) = all.extra[value][language].as_str() {
        return text.to_owned();
    }
    for pattern in &all.patterns {
        if let Some(fields) = capture(pattern, value) {
            if let Some(text) = all.extra[pattern][language]
                .as_str()
                .and_then(|text| expand(text, &fields))
            {
                return text;
            }
        }
    }
    value.to_owned()
}
fn capture<'a, 'b>(mut pattern: &'a str, mut value: &'b str) -> Option<Vec<(&'a str, &'b str)>> {
    let mut fields = Vec::new();
    while let Some(open) = pattern.find('{') {
        value = value.strip_prefix(&pattern[..open])?;
        let tail = &pattern[open + 1..];
        let close = tail.find('}')?;
        let name = &tail[..close];
        pattern = &tail[close + 1..];
        let delimiter = pattern.split('{').next().unwrap_or("");
        let end = if delimiter.is_empty() {
            if pattern.contains('{') {
                return None;
            }
            value.len()
        } else {
            value.find(delimiter)?
        };
        fields.push((name, &value[..end]));
        value = &value[end..];
    }
    (pattern == value).then_some(fields)
}
fn expand(mut template: &str, fields: &[(&str, &str)]) -> Option<String> {
    let mut out = String::new();
    let mut positional = 0;
    while let Some(open) = template.find('{') {
        out.push_str(&template[..open]);
        let tail = &template[open + 1..];
        let close = tail.find('}')?;
        let name = &tail[..close];
        let value = if name.is_empty() {
            let value = fields.get(positional)?.1;
            positional += 1;
            value
        } else {
            fields.iter().find(|(key, _)| *key == name)?.1
        };
        out.push_str(value);
        template = &tail[close + 1..];
    }
    out.push_str(template);
    Some(out)
}
pub fn activate_native(locale: &str) {
    let index = LOCALES
        .iter()
        .position(|(id, _)| *id == locale)
        .unwrap_or(0) as u8;
    if NATIVE_LOCALE.swap(index, Ordering::Relaxed) == index {
        return;
    }
    rune::labels::set_locale(LOCALES[index as usize].0);
    static INSTALL: Once = Once::new();
    INSTALL.call_once(|| {
        rune::set_labels(|label| {
            let source = match label {
                rune::Label::Copy => "复制",
                rune::Label::Cut => "剪切",
                rune::Label::Paste => "粘贴",
                rune::Label::SelectAll => "全选",
                rune::Label::Undo => "撤销",
                rune::Label::Redo => "重做",
                rune::Label::Close => "关闭",
                rune::Label::Minimize => "最小化",
                rune::Label::Maximize => "最大化",
                rune::Label::Restore => "还原",
                rune::Label::OpenLink => "打开链接",
                rune::Label::CopyLink => "复制链接",
                rune::Label::SaveImageAs => "图片另存为…",
                _ => return None,
            };
            let index = NATIVE_LOCALE.load(Ordering::Relaxed).min(2) as usize;
            Some(translate(LOCALES[index].0, source))
        })
    });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resolves_supported_language_variants() {
        for (input, expected) in [
            ("en-US", "en"),
            ("zh_Hans_CN", "zh-CN"),
            ("zh-HK", "zh-TW"),
            ("zh-Hant-TW", "zh-TW"),
            ("de-DE", "en"),
        ] {
            assert_eq!(resolve(input), expected);
        }
    }
    #[test]
    fn uses_registered_messages_and_native_labels_without_changing_unknown_text() {
        assert_eq!(translate("en", "设置"), "Settings");
        assert_eq!(translate("zh-TW", "设置"), "設定");
        assert_eq!(translate("en", "后台尚未连接"), "Backend not connected");
        assert_eq!(translate("en", "用户原文🙂"), "用户原文🙂");
        assert_eq!(translate("en", "common.language"), "Language");
    }
    #[test]
    fn formatted_status_preserves_unicode_paths_and_embedded_braces() {
        assert_eq!(
            translate("en", "已上传 2 · 跳过 0 · 失败 1"),
            "Uploaded 2 · Skipped 0 · Failed 1"
        );
        assert_eq!(
            translate("zh-TW", "进程已退出，退出码 7"),
            "處理程序已結束，結束碼 7"
        );
        assert_eq!(
            translate("en", "以下文件已存在：中文{names}🙂.txt"),
            "These files already exist: 中文{names}🙂.txt"
        );
        assert!(capture("{} 个更改", "4 个更改尾部").is_none());
    }
    #[test]
    fn full_view_uses_the_selected_language_and_preserves_message_content() {
        for (locale, title) in [("en", "Settings"), ("zh-TW", "設定")] {
            let mut s = crate::state::AppState::new();
            s.preferences.locale = locale.into();
            s.phase = crate::state::Phase::Idle;
            s.settings_open = true;
            s.general.open(&s.preferences);
            s.messages = vec![
                serde_json::json!({"role":"user","content":[{"type":"text","text":"设置"}]}),
            ];
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (900.0, 650.0),
                rune::Env::new(false, 1.0),
            );
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            let words: Vec<_> = rt.elements().into_iter().filter_map(|e| e.text).collect();
            assert!(
                words.iter().any(|value| value == title),
                "{locale} {words:?}"
            );
            assert!(
                words.iter().any(|value| value.trim() == "设置"),
                "message content changed"
            );
        }
    }
    #[test]
    fn locale_scope_is_nested_and_restored() {
        scoped("en", || {
            assert_eq!(t("设置"), "Settings");
            scoped("zh-TW", || assert_eq!(t("设置"), "設定"));
            assert_eq!(t("设置"), "Settings");
        });
        assert_eq!(t("设置"), "设置");
    }
}
