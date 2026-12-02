use crate::{
    i18n::t as tr,
    models_config::{provider_id, selected, selected_mut},
    state::AppState,
};
use rune::{El, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, TextInput};
use serde_json::{Value, json};

pub const LEVELS: [&str; 7] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
pub struct Header {
    pub id: u64,
    pub name: TextEdit,
    pub value: TextEdit,
}
pub fn thinking_map(value: &Value) -> Value {
    let mut result = json!({"off":null,"minimal":null,"low":"low","medium":"medium","high":"high","xhigh":"xhigh","max":"max"});
    if let Some(map) = value.as_object() {
        for (key, value) in map {
            result[key] = value.clone();
        }
    }
    result["off"] = Value::Null;
    result["minimal"] = Value::Null;
    result
}
pub fn effective(config: &Value, selection: &Value, key: &str) -> Value {
    let provider = &config["providers"][provider_id(selection)];
    let model = selected(config, selection).unwrap_or(&Value::Null);
    model["compat"]
        .get(key)
        .or_else(|| provider["compat"].get(key))
        .cloned()
        .unwrap_or(Value::Null)
}
pub fn load(s: &mut crate::models_config::Models) {
    s.headers.clear();
    s.header_dirty = false;
    s.thinking_dirty.clear();
    if let Some(record) = selected(&s.config, &s.selection) {
        for (name, value) in record["headers"].as_object().into_iter().flatten() {
            s.headers.push(Header {
                id: s.next_header,
                name: TextEdit::new(name),
                value: TextEdit::new(value.as_str().unwrap_or("")),
            });
            s.next_header = s.next_header.wrapping_add(1);
        }
        let map = thinking_map(&record["thinkingLevelMap"]);
        for level in LEVELS {
            s.fields.insert(
                format!("thinking.{level}"),
                TextEdit::new(map[level].as_str().unwrap_or(level)),
            );
        }
    }
}
pub fn flush(s: &mut crate::models_config::Models) {
    if let Some(record) = selected_mut(&mut s.config, &s.selection) {
        if s.header_dirty {
            let mut headers = serde_json::Map::new();
            for header in &s.headers {
                let name = header.name.text.trim();
                if !name.is_empty() {
                    headers.insert(name.into(), header.value.text.clone().into());
                }
            }
            if headers.is_empty() {
                record.as_object_mut().unwrap().remove("headers");
            } else {
                record["headers"] = headers.into();
            }
        }
        if !s.thinking_dirty.is_empty() {
            let mut map = thinking_map(&record["thinkingLevelMap"]);
            for level in s.thinking_dirty.drain() {
                map[level] = s.fields[&format!("thinking.{level}")]
                    .text
                    .chars()
                    .take(10)
                    .collect::<String>()
                    .into();
            }
            record["thinkingLevelMap"] = map;
        }
    }
}
impl AppState {
    pub fn model_cache_choose(&mut self, index: usize) {
        if self.settings.busy || index > 2 {
            return;
        }
        if index == 2
            && effective(
                &self.models_config.config,
                &self.models_config.selection,
                "supportsLongCacheRetention",
            ) == false
        {
            return;
        }
        self.models_config.diagnostic.reset();
        if let Some(record) = selected_mut(
            &mut self.models_config.config,
            &self.models_config.selection,
        ) {
            match index {
                1 => record["desktopCacheRetention"] = "short".into(),
                2 => record["desktopCacheRetention"] = "long".into(),
                _ => {
                    record
                        .as_object_mut()
                        .unwrap()
                        .remove("desktopCacheRetention");
                }
            }
        }
        self.models_config.select = None;
    }
    pub fn model_option(&mut self, key: &'static str) {
        if self.settings.busy {
            return;
        }
        self.models_config.diagnostic.reset();
        let active = if key == "deepseek" {
            selected(&self.models_config.config, &self.models_config.selection)
                .is_some_and(|record| record["compat"]["thinkingFormat"] == "deepseek")
        } else {
            let value = effective(
                &self.models_config.config,
                &self.models_config.selection,
                key,
            );
            if key == "supportsDeveloperRole" {
                value != false
            } else {
                value == true
            }
        };
        let selection = self.models_config.selection.clone();
        if let Some(record) = selected_mut(&mut self.models_config.config, &selection) {
            if !record["compat"].is_object() {
                record["compat"] = json!({});
            }
            if key == "deepseek" {
                if active {
                    record["compat"]
                        .as_object_mut()
                        .unwrap()
                        .remove("thinkingFormat");
                    record["compat"]
                        .as_object_mut()
                        .unwrap()
                        .remove("requiresReasoningContentOnAssistantMessages");
                    if record["compat"].as_object().unwrap().is_empty() {
                        record.as_object_mut().unwrap().remove("compat");
                    }
                } else {
                    record["compat"]["thinkingFormat"] = "deepseek".into();
                    record["compat"]["requiresReasoningContentOnAssistantMessages"] = true.into();
                }
            } else {
                record["compat"][key] = (!active).into();
                if key == "forceAdaptiveThinking" && !active {
                    record["reasoning"] = true.into();
                }
            }
        }
        self.models_config.notice.clear();
    }
    pub fn model_header_add(&mut self) {
        if self.settings.busy {
            return;
        }
        let id = self.models_config.next_header;
        self.models_config.next_header = self.models_config.next_header.wrapping_add(1);
        self.models_config.headers.push(Header {
            id,
            name: TextEdit::default(),
            value: TextEdit::default(),
        });
    }
    pub fn model_header_remove(&mut self, id: u64) {
        if self.settings.busy {
            return;
        }
        self.models_config.headers.retain(|header| header.id != id);
        self.models_config.header_dirty = true;
        flush(&mut self.models_config);
    }
    pub fn model_thinking_mode(&mut self, level: &'static str, mode: &'static str) {
        if self.settings.busy {
            return;
        }
        flush(&mut self.models_config);
        let selection = self.models_config.selection.clone();
        let raw = self.models_config.fields[&format!("thinking.{level}")]
            .text
            .clone();
        if let Some(record) = selected_mut(&mut self.models_config.config, &selection) {
            let mut map = thinking_map(&record["thinkingLevelMap"]);
            match mode {
                "omit" => {
                    map.as_object_mut().unwrap().remove(level);
                }
                "null" => map[level] = Value::Null,
                _ => {
                    map[level] = if raw.is_empty() {
                        level.into()
                    } else {
                        raw.into()
                    }
                }
            }
            if map.as_object().unwrap().is_empty() {
                record.as_object_mut().unwrap().remove("thinkingLevelMap");
            } else {
                record["thinkingLevelMap"] = map;
            }
        }
    }
    pub fn model_thinking_clear(&mut self) {
        if self.settings.busy {
            return;
        }
        if let Some(record) = selected_mut(
            &mut self.models_config.config,
            &self.models_config.selection,
        ) {
            record.as_object_mut().unwrap().remove("thinkingLevelMap");
        }
        self.models_config.thinking_dirty.clear();
        for level in LEVELS {
            self.models_config
                .fields
                .insert(format!("thinking.{level}"), TextEdit::new(level));
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn button(key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    let title = tr(key);
    let shown = title.clone();
    Button::new(title)
        .label_with(move |_, ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(ink)
        })
        .variant(ButtonVariant::Outline)
        .on_press(action)
        .build(k)
        .min_h(32.0)
        .px(10.0)
}
pub fn check(key: &'static str, title: &str, s: &AppState, k: &Kit) -> El {
    let enabled = if key == "deepseek" {
        selected(&s.models_config.config, &s.models_config.selection)
            .is_some_and(|record| record["compat"]["thinkingFormat"] == "deepseek")
    } else {
        let value = effective(&s.models_config.config, &s.models_config.selection, key);
        if key == "supportsDeveloperRole" {
            value != false
        } else {
            value == true
        }
    };
    row()
        .w_full()
        .gap(8.0)
        .center_y()
        .hit()
        .focusable(true)
        .role("checkbox")
        .checked(enabled)
        .label(tr(title))
        .disabled(s.settings.busy)
        .on_press(move |s: &mut AppState| s.model_option(key))
        .child(label(if enabled { "☑" } else { "☐" }, k).color(if enabled {
            k.c.text_accent
        } else {
            k.c.text_muted
        }))
        .child(label(tr(title), k))
        .key(format!("models-option-{key}"))
}
pub fn cache(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let record = selected(&s.models_config.config, &s.models_config.selection).unwrap();
    let options = [
        tr("models.cacheRetentionDefault"),
        tr("models.cacheRetentionShort"),
        tr("models.cacheRetentionLong"),
    ];
    let current = match record["desktopCacheRetention"].as_str() {
        Some("short") => 1,
        Some("long") => 2,
        _ => 0,
    };
    let long_allowed = effective(
        &s.models_config.config,
        &s.models_config.selection,
        "supportsLongCacheRetention",
    ) != false;
    let open = s.models_config.select.as_deref() == Some("cache");
    let trigger = row()
        .w_full()
        .h(40.0)
        .px(12.0)
        .gap(8.0)
        .center_y()
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.layer_01)
        .hit()
        .focusable(true)
        .role("combobox")
        .label(tr("models.cacheRetention"))
        .disabled(s.settings.busy)
        .on_press(move |s: &mut AppState| {
            s.models_config.select = if open { None } else { Some("cache".into()) };
            s.models_config.cache_highlight = current;
        })
        .child(label(&options[current], k).grow(1.0).min_w(0.0))
        .child(label("⌄", k).color(k.c.text_muted));
    let mut menu = col().w_full().min_w(236.0).gap(2.0);
    for (index, option) in options.iter().enumerate() {
        let enabled = index != 2 || long_allowed;
        menu = menu.child(
            row()
                .w_full()
                .min_h(36.0)
                .px(12.0)
                .gap(8.0)
                .center_y()
                .radius(4.0)
                .hover_fill(k.c.hover)
                .hit()
                .focusable(true)
                .role("option")
                .label(option)
                .checked(index == current)
                .disabled(!enabled || s.settings.busy)
                .on_press(move |s: &mut AppState| s.model_cache_choose(index))
                .child(
                    label(option, k)
                        .color(if enabled {
                            k.c.text_base
                        } else {
                            k.c.text_muted.alpha(0.5)
                        })
                        .grow(1.0)
                        .min_w(0.0),
                )
                .child(label(if index == current { "✓" } else { "" }, k).color(k.c.text_accent))
                .key(format!("models-cache-option-{index}")),
        );
    }
    let menu = menu
        .role("listbox")
        .focus_group()
        .modal(true, |s: &mut AppState| s.models_config.select = None)
        .on_key(move |s: &mut AppState, event, tx| {
            let from = s.models_config.cache_highlight;
            let max = if long_allowed { 2 } else { 1 };
            let next = match event.key {
                rune::Key::Down => (from + 1).min(max),
                rune::Key::Up => from.saturating_sub(1),
                rune::Key::Home => 0,
                rune::Key::End => max,
                _ => return false,
            };
            s.models_config.cache_highlight = next;
            tx.focus(format!("models-cache-option-{next}"), true);
            true
        });
    let popover = rune_kit::Popover::new("model-cache-retention")
        .trigger(trigger)
        .open(open)
        .placement(rune_kit::Placement::BottomStart)
        .gutter(6.0)
        .padding(4.0)
        .surface_fill(k.c.bg_base)
        .on_close(|s: &mut AppState| s.models_config.select = None)
        .child(menu)
        .build(k, layers)
        .on_key(move |s: &mut AppState, event, tx| {
            let down = match event.key {
                rune::Key::Down => true,
                rune::Key::Up => false,
                _ => return false,
            };
            if s.settings.busy {
                return true;
            }
            let from = if open {
                s.models_config.cache_highlight
            } else {
                current
            };
            let next = if down {
                (from + 1).min(if long_allowed { 2 } else { 1 })
            } else {
                from.saturating_sub(1)
            };
            if open {
                s.models_config.cache_highlight = next;
                tx.focus(format!("models-cache-option-{next}"), true);
            } else {
                s.model_cache_choose(next);
            }
            true
        });
    col()
        .w_full()
        .gap(8.0)
        .child(
            label(tr("models.cacheRetention"), k)
                .font(k.ty.ui_medium)
                .color(k.c.text_muted),
        )
        .child(popover)
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let record = selected(&s.models_config.config, &s.models_config.selection).unwrap();
    let open = s.models_config.groups.contains("advanced");
    let mut body = col().w_full().gap(16.0).child(
        button(
            "models.advancedSettings",
            |s| {
                if !s.models_config.groups.remove("advanced") {
                    s.models_config.groups.insert("advanced");
                }
            },
            k,
        )
        .w_full()
        .disabled(s.settings.busy)
        .key("models-advanced"),
    );
    if !open {
        return body;
    }
    let is_model = s.models_config.selection["type"] == "model";
    if is_model {
        body = body.child(crate::models_config::choice(
            "api",
            "models.apiOverride",
            &crate::models_config::APIS,
            s,
            k,
            layers,
        ));
    }
    let mut headers = col()
        .w_full()
        .gap(8.0)
        .child(label(tr("models.headers"), k).font(k.ty.ui_medium));
    for header in &s.models_config.headers {
        let id = header.id;
        let line = row().w_full().gap(8.0);
        let mut line = line;
        for (value, title) in [(false, "Header-Name"), (true, "message.headerValue")] {
            let field = if value { &header.value } else { &header.name };
            let input = TextInput::new(field)
                .width(None)
                .height(40.0)
                .plain()
                .label(tr(title))
                .placeholder(tr(title))
                .text_style(k.ty.mono)
                .on_edit(move |s: &mut AppState| {
                    s.models_config.header_dirty = true;
                    s.models_config.field_dirty = true;
                    s.models_config.diagnostic.reset();
                    let header = s
                        .models_config
                        .headers
                        .iter_mut()
                        .find(|header| header.id == id)
                        .unwrap();
                    if value {
                        &mut header.value
                    } else {
                        &mut header.name
                    }
                });
            let input = if value { input.secure() } else { input };
            line = line.child(
                input
                    .build(k)
                    .grow(1.0)
                    .min_w(0.0)
                    .px(12.0)
                    .radius(8.0)
                    .fill(k.c.layer_01)
                    .border(1.0, k.c.border_weak)
                    .disabled(s.settings.busy)
                    .key(format!(
                        "models-header-{id}-{}",
                        if value { "value" } else { "name" }
                    )),
            );
        }
        headers = headers.child(
            line.child(
                button("×", move |s| s.model_header_remove(id), k)
                    .disabled(s.settings.busy)
                    .key(format!("models-header-{id}-remove")),
            ),
        );
    }
    headers = headers
        .child(
            button("message.addHeader", AppState::model_header_add, k)
                .disabled(s.settings.busy)
                .key("models-add-header"),
        )
        .child(
            label(
                tr(if is_model {
                    "models.headersHelp"
                } else {
                    "message.providerHeadersHelp"
                }),
                k,
            )
            .color(k.c.text_muted),
        );
    body = body.child(headers);
    if is_model && record["reasoning"] == true {
        body = body
            .child(label(tr("models.compatibility"), k).font(k.ty.ui_medium))
            .child(check("deepseek", "models.deepSeekThinkingCompat", s, k))
            .child(check("supportsDeveloperRole", "models.developerRole", s, k));
        let mut map = col().w_full().gap(8.0).child(
            row()
                .w_full()
                .gap(10.0)
                .center_y()
                .child(
                    label(tr("models.thinkingLevelMap"), k)
                        .font(k.ty.ui_medium)
                        .grow(1.0),
                )
                .child(
                    button("models.clearAll", AppState::model_thinking_clear, k)
                        .disabled(s.settings.busy || record["thinkingLevelMap"].is_null())
                        .key("models-thinking-clear"),
                ),
        );
        let effective = thinking_map(&record["thinkingLevelMap"]);
        for level in LEVELS {
            let raw = &effective[level];
            let field = format!("thinking.{level}");
            let edit = field.clone();
            let custom = raw.is_string();
            let mut modes = row().gap(0.0);
            for (mode, title, active) in [
                (
                    "omit",
                    "i18n.default",
                    raw.is_null() && effective.get(level).is_none(),
                ),
                ("null", "i18n.disabled", raw.is_null()),
                ("string", "i18n.custom", custom),
            ] {
                modes = modes.child(
                    button(title, move |s| s.model_thinking_mode(level, mode), k)
                        .fill(if active {
                            k.c.text_accent.alpha(0.12)
                        } else {
                            rune::Color::TRANSPARENT
                        })
                        .disabled(s.settings.busy)
                        .key(format!("models-thinking-{level}-{mode}")),
                );
            }
            map = map.child(
                row()
                    .w_full()
                    .gap(10.0)
                    .center_y()
                    .child(label(level, k).font(k.ty.mono).w(68.0))
                    .child(modes)
                    .child(
                        TextInput::new(&s.models_config.fields[&field])
                            .width(None)
                            .height(32.0)
                            .plain()
                            .label(format!("{} {level}", tr("i18n.custom")))
                            .on_edit(move |s: &mut AppState| {
                                s.models_config.thinking_dirty.insert(level);
                                s.models_config.field_dirty = true;
                                s.models_config.diagnostic.reset();
                                s.models_config.fields.get_mut(&edit).unwrap()
                            })
                            .build(k)
                            .grow(1.0)
                            .min_w(40.0)
                            .radius(8.0)
                            .border(1.0, k.c.border_weak)
                            .disabled(s.settings.busy)
                            .key(format!("models-thinking-{level}-value")),
                    ),
            );
        }
        body = body.child(map);
    }
    body
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn model_cache_popup_preserves_internal_anchor_and_disabled_long_option() {
        let mut s = AppState::new();
        s.models_config.config = json!({"providers":{"fixture":{"compat":{"supportsLongCacheRetention":false},"models":[]}}});
        s.models_config.selection = json!({"type":"provider","name":"fixture"});
        s.models_config.select = Some("cache".into());
        let mut runtime = rune::Runtime::new(
            s,
            |s, _| {
                let k = Kit::neutral(false);
                let mut layers = Vec::new();
                let field = cache(s, &k, &mut layers).w(300.0);
                let mut root = col().w_full().h_full().padding(24.0).child(field);
                for layer in layers {
                    root = root.child(layer);
                }
                root
            },
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..8 {
            runtime.frame(1.0 / 60.0);
        }
        assert!(runtime.presented("model-cache-retention-trigger").is_some());
        assert!(runtime.presented("models-cache-option-2").is_some());
    }
    #[test]
    fn model_cache_rejects_disabled_long_and_keeps_inherited_flags() {
        let mut s = AppState::new();
        s.models_config.ready = true;
        s.models_config.config = json!({"providers":{"fixture":{"api":"anthropic-messages","compat":{"supportsLongCacheRetention":false,"supportsDeveloperRole":false},"models":[{"id":"m","reasoning":true,"unknown":1}]}}});
        s.models_config.selection = json!({"type":"model","providerName":"fixture","index":0});
        s.model_cache_choose(2);
        assert!(
            selected(&s.models_config.config, &s.models_config.selection)
                .unwrap()
                .get("desktopCacheRetention")
                .is_none()
        );
        s.model_cache_choose(1);
        assert_eq!(
            selected(&s.models_config.config, &s.models_config.selection).unwrap()["desktopCacheRetention"],
            "short"
        );
        s.model_option("forceAdaptiveThinking");
        s.model_option("deepseek");
        s.model_option("deepseek");
        let value = selected(&s.models_config.config, &s.models_config.selection).unwrap();
        assert_eq!(value["compat"]["forceAdaptiveThinking"], true);
        assert!(value["compat"].get("thinkingFormat").is_none());
        assert_eq!(value["unknown"], 1);
        assert_eq!(
            effective(
                &s.models_config.config,
                &s.models_config.selection,
                "supportsDeveloperRole"
            ),
            false
        );
    }
    #[test]
    fn thinking_defaults_keep_hidden_levels_and_preserve_unknown_fields() {
        let map = thinking_map(
            &json!({"off":"off","minimal":"minimal","high":"custom","private":"keep"}),
        );
        assert!(map["off"].is_null() && map["minimal"].is_null());
        assert_eq!(map["high"], "custom");
        assert_eq!(map["private"], "keep");
    }
    #[test]
    fn headers_trim_names_keep_values_and_omit_blank_rows() {
        let mut state = crate::models_config::Models::default();
        state.config = json!({"providers":{"fixture":{"models":[],"unknown":1}}});
        state.selection = json!({"type":"provider","name":"fixture"});
        state.headers = vec![
            Header {
                id: 0,
                name: TextEdit::new(" X-Key "),
                value: TextEdit::new(" value "),
            },
            Header {
                id: 1,
                name: TextEdit::new(" "),
                value: TextEdit::new("ignored"),
            },
        ];
        state.header_dirty = true;
        flush(&mut state);
        assert_eq!(
            state.config["providers"]["fixture"]["headers"],
            json!({"X-Key":" value "})
        );
        assert_eq!(state.config["providers"]["fixture"]["unknown"], 1);
    }
}
