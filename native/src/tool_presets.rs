use crate::{
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, Key, TextStyle, Tx, col, icon, row, text};
use rune_kit::{Kit, Placement, Popover};
use serde_json::{Value, json};
use std::{
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};
const MODES: [&str; 4] = ["none", "read-only", "default", "full"];
static DEFINITIONS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../resources/tool-presets.json")).expect("Tool presets")
});
pub fn valid(value: &str) -> bool {
    MODES.contains(&value)
}
pub fn names(preset: &str) -> Value {
    DEFINITIONS[if valid(preset) { preset } else { "default" }].clone()
}
pub fn from_names(value: &Value) -> String {
    let Some(input) = value.as_array() else {
        return "default".into();
    };
    if input.is_empty() {
        return "none".into();
    }
    let builtins = names("full");
    let mut active: Vec<&str> = input
        .iter()
        .filter_map(Value::as_str)
        .map(|name| if name == "powershell" { "bash" } else { name })
        .filter(|name| builtins.as_array().unwrap().iter().any(|item| item == name))
        .collect();
    active.sort_unstable();
    for preset in &MODES[1..] {
        let items = names(preset);
        let mut expected: Vec<&str> = items
            .as_array()
            .unwrap()
            .iter()
            .filter_map(Value::as_str)
            .collect();
        expected.sort_unstable();
        if active == expected {
            return (*preset).into();
        }
    }
    "default".into()
}
pub struct Tools {
    pub current: String,
    pub preferred: String,
    pub open: bool,
    pub switching: bool,
    pub request: u64,
    dirty: bool,
    saving: bool,
    save_revision: u64,
    due: Option<Instant>,
    written: Arc<Mutex<u64>>,
}
impl Default for Tools {
    fn default() -> Self {
        Self {
            current: "default".into(),
            preferred: "default".into(),
            open: false,
            switching: false,
            request: 0,
            dirty: false,
            saving: false,
            save_revision: 0,
            due: None,
            written: Arc::default(),
        }
    }
}
pub enum Changed {
    Applied {
        revision: u64,
        request: u64,
        result: Result<Value, String>,
    },
    Saved(u64, Result<(), String>),
}
fn persist(
    path: &std::path::Path,
    written: &Mutex<u64>,
    revision: u64,
    preset: &str,
) -> Result<(), String> {
    let mut old = written
        .lock()
        .map_err(|_| "Tool preference write unavailable")?;
    if revision >= *old {
        crate::preferences::save_tool_preset(path, preset)?;
        *old = revision;
    }
    Ok(())
}
impl AppState {
    pub fn reset_tool_view(&mut self, new: bool) {
        self.tools.current = if new {
            self.tools.preferred.clone()
        } else {
            "default".into()
        };
        self.tools.open = false;
        self.tools.switching = false;
        self.tools.request += 1;
    }
    pub fn choose_tool_preset(&mut self, preset: &str) {
        if !valid(preset)
            || self.phase != Phase::Idle
            || self.commands.busy
            || self.tools.switching
            || self.tools.current == preset
        {
            return;
        }
        self.tools.current = preset.into();
        self.tools.preferred = preset.into();
        self.tools.open = false;
        self.tools.dirty = true;
        self.tools.save_revision += 1;
        self.tools.due = Some(Instant::now() + Duration::from_millis(250));
        self.tools.request += 1;
        if !self.startup.promoted {
            let _ = self.startup_request();
            self.startup.choice_revision += 1;
            self.tools.switching = self.startup.pending_or_ready();
            self.startup_ready();
            return;
        }
        if self.selected.is_empty() {
            return;
        }
        self.tools.switching = true;
        let id = self.selected.clone();
        let revision = self.revision;
        let request = self.tools.request;
        let tools = names(preset);
        self.worker(move |client,emitter|{let result=(||{let changed=client.http(&format!("/api/agent/{id}"),Some(json!({"type":"set_tools","toolNames":tools})))?;let active=changed["data"]["sessionId"].as_str().unwrap_or(&id);let state=client.http(&format!("/api/agent/{active}"),Some(json!({"type":"get_state"})))?;let tools=client.http(&format!("/api/agent/{active}"),Some(json!({"type":"get_tools"})))?;Ok(json!({"sessionId":active,"recreated":changed["data"]["recreated"],"state":state["data"],"tools":tools["data"]}))})();emitter.send(Event::ToolPreset(Changed::Applied{revision,request,result}));});
    }
    pub fn tool_preset_changed(&mut self, event: Changed) {
        match event {
            Changed::Applied {
                revision,
                request,
                result,
            } if revision == self.revision && request == self.tools.request => {
                self.tools.switching = false;
                match result {
                    Ok(value) => {
                        let active: Value = value["tools"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter(|tool| tool["active"] == true)
                            .map(|tool| tool["name"].clone())
                            .collect();
                        self.tools.current = from_names(&active);
                        self.restore_context_choices(&json!({"model":{"provider":value["state"]["model"]["provider"],"modelId":value["state"]["model"]["id"]},"thinkingLevel":value["state"]["thinkingLevel"]}));
                        self.slash = Default::default();
                        if value["recreated"] == true || value["sessionId"] != self.selected {
                            let draft = self.draft.clone();
                            let images = self.images.items.clone();
                            let tab = self.inspection.active;
                            self.select(
                                value["sessionId"]
                                    .as_str()
                                    .unwrap_or(&self.selected)
                                    .to_owned(),
                            );
                            self.draft = draft;
                            self.images.items = images;
                            self.inspection.active = tab;
                        } else {
                            self.load_history(self.selected.clone());
                        }
                        self.refresh_open_system_info();
                    }
                    Err(error) => self.notice = error,
                }
            }
            Changed::Saved(revision, result) => {
                self.tools.saving = false;
                match result {
                    Ok(()) => {
                        if revision == self.tools.save_revision {
                            self.tools.dirty = false;
                            self.tools.due = None;
                        }
                    }
                    Err(error) => {
                        self.tools.due = Some(Instant::now() + Duration::from_secs(5));
                        self.notice = error;
                    }
                }
            }
            _ => {}
        }
    }
    pub fn tool_preset_tick(&mut self, tx: &mut Tx) {
        if !self.tools.dirty || self.tools.saving {
            return;
        }
        let Some(due) = self.tools.due else { return };
        if Instant::now() < due {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return;
        }
        let Some(path) = self.preferences_path.clone() else {
            return;
        };
        let Some(emitter) = self.emitter.clone() else {
            return;
        };
        self.tools.saving = true;
        let written = self.tools.written.clone();
        let revision = self.tools.save_revision;
        let preset = self.tools.preferred.clone();
        std::thread::spawn(move || {
            emitter.send(Event::ToolPreset(Changed::Saved(
                revision,
                persist(&path, &written, revision, &preset),
            )))
        });
    }
    pub fn flush_tool_preset(&mut self) {
        if self.tools.dirty {
            if let Some(path) = self.preferences_path.as_ref() {
                if let Err(error) = persist(
                    path,
                    &self.tools.written,
                    self.tools.save_revision,
                    &self.tools.preferred,
                ) {
                    eprintln!("Tool preference save failed: {error}");
                }
            }
        }
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>, selected: rune::Color) -> El {
    let disabled = s.phase != Phase::Idle || s.commands.busy || s.tools.switching;
    let label = if s.tools.current == "none" {
        tr("chat.chatOnly")
    } else {
        s.tools.current.clone()
    };
    let anchor = row()
        .h(32.0)
        .px(12.0)
        .gap(5.0)
        .center_y()
        .radius(9.0)
        .fill(if s.tools.open { k.c.hover } else { k.c.bg_base })
        .hover_fill(k.c.hover)
        .disabled(disabled)
        .role("button")
        .label(tr("chat.changeToolPreset"))
        .focusable(true)
        .hit()
        .on_press(|s: &mut AppState| {
            if s.phase == Phase::Idle && !s.commands.busy && !s.tools.switching {
                s.tools.open = !s.tools.open;
                s.thinking_open = false;
                s.picker.target = None;
            }
        })
        .child(icon(&crate::icons::TOOLS, 11.0).color(k.c.text_muted))
        .child(
            text(label)
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_muted)
                .nowrap()
                .key(format!("tool-preset-label-{}", s.tools.current)),
        )
        .key("tool-preset");
    let mut content = col()
        .min_w(120.0)
        .clip_rounded(8.0)
        .border(1.0, k.c.border_weak)
        .padding(1.0);
    for preset in MODES {
        let active = s.tools.current == preset;
        let description = match preset {
            "none" => tr("chat.chatOnly"),
            "read-only" => tr("chat.readOnlyTools").replace("{count}", "4"),
            "default" => tr("chat.builtInTools").replace("{count}", "4"),
            _ => tr("chat.allBuiltInTools"),
        };
        content = content.child(
            row()
                .w_full()
                .px(12.0)
                .py(7.0)
                .gap(8.0)
                .center_y()
                .fill(if active { selected } else { k.c.bg_base })
                .hover_fill(k.c.hover)
                .role("menuitemradio")
                .label(preset)
                .focusable(true)
                .hit()
                .on_press(move |s: &mut AppState| {
                    s.tools.open = false;
                    s.choose_tool_preset(preset);
                })
                .child(
                    text(if active { "✓" } else { "" })
                        .font(TextStyle::new(10.0, 600.0))
                        .color(k.c.text_accent)
                        .w(10.0),
                )
                .child(
                    text(if preset == "none" {
                        "chat-only"
                    } else {
                        preset
                    })
                    .font(TextStyle::new(12.0, if active { 600.0 } else { 400.0 }).lh(18.0))
                    .color(if active {
                        k.c.text_base
                    } else {
                        k.c.text_muted
                    })
                    .grow(1.0)
                    .nowrap(),
                )
                .child(
                    text(description)
                        .font(TextStyle::new(11.0, 400.0).lh(16.5))
                        .color(k.c.text_faint)
                        .pl(8.0)
                        .nowrap(),
                )
                .key(format!("tool-preset-{preset}")),
        );
    }
    let mut local = k.clone();
    local.motion.overlay = rune::Spring::new(0.01, 0.0);
    local.radius.md = 8.0;
    local.metrics.popover = Some(rune_kit::PopoverMetrics {
        min_width: 120.0,
        ..rune_kit::PopoverMetrics::kit(k)
    });
    Popover::new("tool-preset-popover")
        .label(tr("chat.changeToolPreset"))
        .trigger(anchor)
        .gutter(6.0)
        .padding(0.0)
        .surface_fill(k.c.bg_base)
        .open(s.tools.open && !disabled)
        .placement(Placement::TopEnd)
        .on_close(|s: &mut AppState| s.tools.open = false)
        .child(content)
        .build(&local, layers)
        .on_key(|s: &mut AppState, event, _| {
            if event.key == Key::Escape && s.tools.open {
                s.tools.open = false;
                true
            } else {
                false
            }
        })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preference_writes_preserve_unknown_values_and_ignore_stale_workers() {
        let root = std::env::temp_dir().join(format!("pi-native-tool-pref-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("native-ui.json");
        std::fs::write(&path, br#"{"unknown":{"keep":true}}"#).unwrap();
        let written = Mutex::new(0);
        persist(&path, &written, 2, "none").unwrap();
        persist(&path, &written, 1, "full").unwrap();
        crate::preferences::save(&path, &Default::default()).unwrap();
        let value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(value["unknown"]["keep"], true);
        assert_eq!(value["toolPreset"], "none");
        assert_eq!(
            crate::preferences::load(root.to_str().unwrap()).tool_preset,
            "none"
        );
        std::fs::write(&path, br#"{"version":2,"toolPreset":"full"}"#).unwrap();
        assert!(persist(&path, &written, 3, "none").is_err());
        assert_eq!(
            std::fs::read(&path).unwrap(),
            br#"{"version":2,"toolPreset":"full"}"#
        );
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recreated_runtime_keeps_current_draft_and_inspection_tab() {
        let mut s = AppState::new();
        s.phase = Phase::Idle;
        s.selected = "old".into();
        s.draft = rune::TextEdit::new("keep draft");
        s.inspection.active = Some(crate::system_info::Tab::Tools);
        let revision = s.revision;
        let request = s.tools.request;
        s.tool_preset_changed(Changed::Applied {
            revision,
            request,
            result: Ok(json!({"sessionId":"new","recreated":true,"state":{},"tools":[]})),
        });
        assert_eq!(s.selected, "new");
        assert_eq!(s.draft.text, "keep draft");
        assert!(s.inspection.active == Some(crate::system_info::Tab::Tools));
    }
    #[test]
    fn original_builtin_matching_preserves_custom_and_powershell_rules() {
        assert_eq!(from_names(&json!([])), "none");
        assert_eq!(from_names(&json!(["custom"])), "default");
        assert_eq!(
            from_names(&json!(["read", "grep", "find", "ls", "custom"])),
            "read-only"
        );
        assert_eq!(
            from_names(&json!(["read", "powershell", "edit", "write"])),
            "default"
        );
        assert_eq!(from_names(&names("full")), "full");
        assert_eq!(names("none"), json!([]));
    }
    #[test]
    fn fresh_choice_saves_preference_without_starting_and_busy_changes_are_rejected() {
        let mut s = AppState::new();
        s.phase = Phase::Idle;
        s.choose_tool_preset("none");
        assert_eq!(s.tools.preferred, "none");
        assert!(s.selected.is_empty());
        assert!(!s.tools.switching);
        let (_, body) = s.startup_request();
        assert_eq!(body["toolNames"], json!([]));
        s.phase = Phase::Running;
        s.choose_tool_preset("full");
        assert_eq!(s.tools.preferred, "none");
        s.phase = Phase::Idle;
        s.reset_tool_view(false);
        assert_eq!(s.tools.current, "default");
        s.reset_tool_view(true);
        assert_eq!(s.tools.current, "none");
    }
}
