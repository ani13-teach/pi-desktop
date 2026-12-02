use serde_json::{Value, json};
use std::{
    io::Write,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, PartialEq)]
pub struct Preferences {
    pub theme: String,
    pub width: f32,
    pub font_size: f32,
    pub locale: String,
    pub cleanup_enabled: bool,
    pub thinking_expanded: bool,
    pub quote_selection: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            theme: "auto".into(),
            width: crate::theme::CHAT_WIDTH,
            font_size: 14.0,
            locale: crate::i18n::default_locale(),
            cleanup_enabled: false,
            thinking_expanded: false,
            quote_selection: false,
        }
    }
}
impl Preferences {
    pub fn parse(value: &Value) -> Self {
        let theme = value["theme"]
            .as_str()
            .filter(|v| crate::theme::THEMES.contains(v))
            .unwrap_or("auto")
            .to_owned();
        let number = |key: &str, default: f32, min: f32, max: f32| {
            value[key]
                .as_f64()
                .map(|v| (v as f32).round().clamp(min, max))
                .filter(|v| v.is_finite())
                .unwrap_or(default)
        };
        Self {
            cleanup_enabled: value["localCleanupEnabled"].as_bool().unwrap_or(false),
            thinking_expanded: value["thinkingExpanded"].as_bool().unwrap_or(false),
            quote_selection: value["quoteSelection"].as_bool().unwrap_or(false),
            theme,
            locale: value["locale"]
                .as_str()
                .filter(|v| crate::i18n::supported(v))
                .map(str::to_owned)
                .unwrap_or_else(crate::i18n::default_locale),
            width: number("chatWidth", 820.0, 820.0, 2000.0),
            font_size: number("chatFontSize", 14.0, 12.0, 24.0),
        }
    }
    fn value(&self) -> Value {
        json!({"theme":self.theme,"chatWidth":self.width,"chatFontSize":self.font_size,"locale":self.locale,"localCleanupEnabled":self.cleanup_enabled,"thinkingExpanded":self.thinking_expanded,"quoteSelection":self.quote_selection})
    }
}
pub struct Loaded {
    pub path: PathBuf,
    pub preferences: Preferences,
    pub error: String,
    pub cleanup_times: std::collections::HashMap<String, u64>,
    pub navigation: crate::navigation::Navigation,
    pub model_favorites: std::collections::HashSet<String>,
    pub provider_usage: std::collections::HashMap<String, Value>,
    pub unread_sessions: std::collections::HashSet<String>,
    pub tool_preset: String,
    pub sound_enabled: bool,
    pub projects:Value,
}
pub fn load(agent_dir: &str) -> Loaded {
    let path = PathBuf::from(agent_dir).join("native-ui.json");
    let result = read(&path);
    Loaded {
        projects:result.as_ref().map(|v|v["workspaces"].clone()).unwrap_or(Value::Null),
        sound_enabled: result
            .as_ref()
            .ok()
            .and_then(|value| value["soundEnabled"].as_bool())
            .unwrap_or(true),
        tool_preset: result
            .as_ref()
            .ok()
            .and_then(|value| value["toolPreset"].as_str())
            .filter(|value| crate::tool_presets::valid(value))
            .unwrap_or("default")
            .into(),
        unread_sessions: result
            .as_ref()
            .map(|value| crate::session_activity::ids(&value["unreadSessions"]))
            .unwrap_or_default(),
        provider_usage: result
            .as_ref()
            .map(|value| crate::provider_usage::parse(&value["providerUsage"]))
            .unwrap_or_default(),
        model_favorites: result
            .as_ref()
            .map(|value| crate::model_picker::parse_favorites(&value["modelFavorites"]))
            .unwrap_or_default(),
        navigation: result
            .as_ref()
            .map(|value| crate::navigation::Navigation::parse(&value["settingsNavigation"]))
            .unwrap_or_default(),
        preferences: result.as_ref().map(Preferences::parse).unwrap_or_default(),
        cleanup_times: result
            .as_ref()
            .ok()
            .and_then(|value| value["cleanupLastRun"].as_object())
            .into_iter()
            .flatten()
            .filter_map(|(key, value)| value.as_u64().map(|time| (key.clone(), time)))
            .collect(),
        error: result.err().unwrap_or_default(),
        path,
    }
}
fn read(path: &Path) -> Result<Value, String> {
    match std::fs::read(path) {
        Ok(bytes) => {
            if bytes.len() > 1024 * 1024 {
                return Err("界面偏好文件超过 1 MiB".into());
            }
            let value: Value =
                serde_json::from_slice(&bytes).map_err(|e| format!("界面偏好读取失败：{e}"))?;
            if !value.is_object() {
                return Err("界面偏好格式错误".into());
            }
            Ok(value)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(e) => Err(format!("界面偏好读取失败：{e}")),
    }
}
static WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
pub fn save(path: &Path, preferences: &Preferences) -> Result<(), String> {
    update(path, |document| {
        for (key, value) in preferences.value().as_object().unwrap() {
            document[key] = value.clone();
        }
        Ok(())
    })
}
pub fn save_projects(path:&Path,value:&Value)->Result<(),String>{update(path,|document|{if document["workspaces"].is_null(){document["workspaces"]=json!({});}if !document["workspaces"].is_object(){return Err("Invalid workspace memory".into());}document["workspaces"]["lastOpen"]=value["lastOpen"].clone();document["workspaces"]["lastCustom"]=value["lastCustom"].clone();Ok(())})}
pub fn save_sound_enabled(path: &Path, enabled: bool) -> Result<(), String> {
    update(path, |document| {
        document["soundEnabled"] = enabled.into();
        Ok(())
    })
}
pub fn save_provider_usage(path: &Path, provider: &str, snapshot: &Value) -> Result<(), String> {
    update(path, |document| {
        if !document["providerUsage"].is_object() {
            document["providerUsage"] = json!({});
        }
        document["providerUsage"][provider] = snapshot.clone();
        Ok(())
    })
}
pub fn save_unread_sessions(path: &Path, value: &Value) -> Result<(), String> {
    update(path, |document| {
        document["unreadSessions"] = value.clone();
        Ok(())
    })
}
pub fn save_model_favorites(path: &Path, value: &Value) -> Result<(), String> {
    update(path, |document| {
        document["modelFavorites"] = value.clone();
        Ok(())
    })
}
pub fn save_navigation(
    path: &Path,
    section: Option<&str>,
    selections: &std::collections::HashMap<String, String>,
) -> Result<(), String> {
    update(path, |document| {
        if !document["settingsNavigation"].is_object() {
            document["settingsNavigation"] = json!({});
        }
        if let Some(section) = section {
            document["settingsNavigation"]["section"] = section.into();
        }
        if !document["settingsNavigation"]["selections"].is_object() {
            document["settingsNavigation"]["selections"] = json!({});
        }
        let saved = document["settingsNavigation"]["selections"]
            .as_object_mut()
            .unwrap();
        for (key, value) in selections {
            saved.insert(key.clone(), value.clone().into());
        }
        Ok(())
    })
}
pub fn save_tool_preset(path: &Path, preset: &str) -> Result<(), String> {
    if !crate::tool_presets::valid(preset) {
        return Err("Invalid tool preset".into());
    }
    update(path, |document| {
        document["toolPreset"] = preset.into();
        Ok(())
    })
}
pub fn mark_cleaned(path: &Path, cwd: &str, timestamp: u64) -> Result<(), String> {
    update(path, |document| {
        if document["cleanupLastRun"].is_null() {
            document["cleanupLastRun"] = json!({});
        }
        let times = document["cleanupLastRun"]
            .as_object_mut()
            .ok_or("清理记录格式错误")?;
        times.insert(cwd.into(), timestamp.into());
        Ok(())
    })
}
fn update(path: &Path, apply: impl FnOnce(&mut Value) -> Result<(), String>) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().map_err(|_| "偏好写入暂不可用")?;
    let mut document = read(path)?;
    if document["version"].as_u64().is_some_and(|v| v > 1) {
        return Err("界面偏好版本较新，保留原文件".into());
    }
    apply(&mut document)?;
    document["version"] = 1.into();
    let encoded = serde_json::to_vec_pretty(&document).map_err(|e| e.to_string())?;
    if encoded.len() > 1024 * 1024 {
        return Err("界面偏好文件超过 1 MiB".into());
    }
    let parent = path.parent().ok_or("界面偏好目录不存在")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|e| e.to_string())?;
    let name = random
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let temp = parent.join(format!(".native-ui-{name}.tmp"));
    let result = (|| {
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        out.write_all(&encoded).map_err(|e| e.to_string())?;
        out.sync_all().map_err(|e| e.to_string())?;
        drop(out);
        std::fs::rename(&temp, path).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn concurrent_cleanup_and_preference_writes_keep_metadata_and_enforce_size_limit() {
        let mut random = [0; 8];
        getrandom::fill(&mut random).unwrap();
        let root = std::env::temp_dir().join(format!(
            "pi-native-metadata-{:x}",
            u64::from_le_bytes(random)
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("native-ui.json");
        std::fs::write(&path, br#"{"unknown":{"keep":true}}"#).unwrap();
        let a = path.clone();
        let b = path.clone();
        let nav_path = path.clone();
        let navigator = std::thread::spawn(move || {
            for index in 0..10 {
                save_navigation(
                    &nav_path,
                    Some("plugins"),
                    &std::collections::HashMap::from([(
                        format!("selection-{index}"),
                        format!("plugin-{index}"),
                    )]),
                )
                .unwrap();
            }
        });
        let writer = std::thread::spawn(move || {
            for _ in 0..10 {
                save(&a, &Preferences::default()).unwrap();
            }
        });
        let marker = std::thread::spawn(move || {
            for index in 0..10 {
                mark_cleaned(&b, &format!("C:/项目/{index}"), index).unwrap();
            }
        });
        writer.join().unwrap();
        marker.join().unwrap();
        navigator.join().unwrap();
        let doc = read(&path).unwrap();
        assert_eq!(
            doc["settingsNavigation"]["selections"]
                .as_object()
                .unwrap()
                .len(),
            10
        );
        assert_eq!(doc["cleanupLastRun"].as_object().unwrap().len(), 10);
        assert_eq!(doc["unknown"]["keep"], true);
        let loaded = load(root.to_str().unwrap());
        assert_eq!(loaded.cleanup_times.get("C:/项目/7"), Some(&7));
        let mut oversized = json!({"keep":""});
        let overhead = serde_json::to_vec_pretty(&oversized).unwrap().len();
        oversized["keep"] = "x".repeat(1024 * 1024 - overhead).into();
        let content = serde_json::to_vec_pretty(&oversized).unwrap();
        assert_eq!(content.len(), 1024 * 1024);
        std::fs::write(&path, &content).unwrap();
        assert!(save(&path, &Preferences::default()).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), content);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn navigation_merges_with_preferences_and_preserves_unknown_state() {
        let root = std::env::temp_dir().join(format!("pi-native-nav-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("native-ui.json");
        std::fs::write(&path,r#"{"unknown":true,"settingsNavigation":{"extra":"keep","selections":{"unknown":"preserved"}}}"#).unwrap();
        let selections = std::collections::HashMap::from([("models".into(), "provider".into())]);
        save_navigation(&path, Some("plugins"), &selections).unwrap();
        save(&path, &Preferences::default()).unwrap();
        mark_cleaned(&path, "project", 123).unwrap();
        save_model_favorites(&path, &json!([{"provider":"one","modelId":"two"}])).unwrap();
        let doc = read(&path).unwrap();
        assert_eq!(doc["unknown"], true);
        assert_eq!(doc["settingsNavigation"]["extra"], "keep");
        assert_eq!(
            doc["settingsNavigation"]["selections"]["unknown"],
            "preserved"
        );
        let loaded = load(root.to_str().unwrap());
        assert_eq!(
            loaded.navigation.section(),
            crate::settings::Section::Plugins
        );
        assert_eq!(
            loaded
                .navigation
                .selection(crate::settings::Section::Models, "other"),
            Some("provider")
        );
        assert_eq!(loaded.cleanup_times.get("project"), Some(&123));
        assert!(
            loaded
                .model_favorites
                .contains(&crate::model_picker::favorite_key("one", "two"))
        );
        std::fs::write(&path, r#"{"version":2,"untouched":true}"#).unwrap();
        assert!(save_navigation(&path, Some("skills"), &selections).is_err());
        assert_eq!(read(&path).unwrap()["untouched"], true);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn clamps_and_validates_known_preferences() {
        let p = Preferences::parse(&json!({"theme":"missing","chatWidth":40,"chatFontSize":50}));
        assert_eq!(
            p,
            Preferences {
                theme: "auto".into(),
                width: 820.0,
                font_size: 24.0,
                locale: crate::i18n::default_locale(),
                cleanup_enabled: false,
                thinking_expanded: false,
                quote_selection: false
            }
        );
        assert_eq!(Preferences::parse(&Value::Null), Preferences::default());
    }
    #[test]
    fn round_trip_preserves_unrelated_keys_and_bad_documents_are_not_overwritten() {
        let mut random = [0; 8];
        getrandom::fill(&mut random).unwrap();
        let root = std::env::temp_dir().join(format!(
            "pi-native-preferences-{:x}",
            u64::from_le_bytes(random)
        ));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("native-ui.json");
        std::fs::write(&path, "{\"futureField\":\"retained\"}").unwrap();
        let preferences = Preferences {
            theme: "rose".into(),
            width: 1280.0,
            font_size: 18.0,
            locale: "en".into(),
            cleanup_enabled: true,
            thinking_expanded: true,
            quote_selection: true,
        };
        save(&path, &preferences).unwrap();
        assert_eq!(load(root.to_str().unwrap()).preferences, preferences);
        assert_eq!(read(&path).unwrap()["futureField"], "retained");
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        std::fs::write(&path, "invalid").unwrap();
        assert!(save(&path, &Preferences::default()).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "invalid");
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_dir(&root).unwrap();
    }
}
