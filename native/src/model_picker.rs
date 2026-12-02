use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, Key, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Kit, Placement, Popover, TextInput};
use serde_json::{Value, json};
use std::collections::HashSet;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Target {
    Chat,
    Agent(&'static str),
    Automode(u64),
}
#[derive(Default)]
pub struct Picker {
    pub target: Option<Target>,
    pub anchor: [f32; 4],
    pub query: TextEdit,
    pub favorites: HashSet<String>,
    pub request: u64,
    pub focus: bool,
    pub switching: bool,
    pub switch_error: Option<String>,
    saved: std::sync::Arc<std::sync::Mutex<Value>>,
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
pub fn favorite_key(provider: &str, id: &str) -> String {
    serde_json::to_string(&[provider, id]).unwrap()
}
pub fn parse_favorites(value: &Value) -> HashSet<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let provider = string(item, "provider");
            let id = string(item, "modelId");
            if provider.is_empty() || id.is_empty() {
                None
            } else {
                Some(favorite_key(provider, id))
            }
        })
        .collect()
}
fn serialized(values: &HashSet<String>) -> Value {
    let mut keys: Vec<_> = values.iter().collect();
    keys.sort();
    keys.into_iter()
        .filter_map(|key| {
            let values: Vec<String> = serde_json::from_str(key).ok()?;
            Some(json!({"provider":values.first()?,"modelId":values.get(1)?}))
        })
        .collect()
}
fn filtered<'a>(models: &'a [Value], query: &str) -> Vec<&'a Value> {
    let query = query.trim().to_lowercase();
    let result: Vec<_> = models
        .iter()
        .filter(|value| {
            query.is_empty()
                || format!("{} {}", string(value, "name"), string(value, "id"))
                    .to_lowercase()
                    .contains(&query)
        })
        .collect();
    result
}
impl AppState {
    pub fn toggle_model_picker(&mut self, target: Target) {
        if self.picker.target == Some(target) {
            self.picker.target = None;
        } else {
            self.picker.target = Some(target);
            self.picker.query = TextEdit::default();
            self.picker.focus = true;
        }
    }
    pub fn choose_picker_model(&mut self, target: Target, provider: String, id: String) {
        self.picker.target = None;
        self.picker.query.clear();
        match target {
            Target::Chat => {
                if !self.startup.promoted {
                    let _ = self.startup_request();
                    self.startup.model_override = Some(json!({"provider":provider,"modelId":id}));
                    self.startup.choice_revision += 1;
                    if let Some(index) = self
                        .models
                        .iter()
                        .position(|model| model["provider"] == provider && model["id"] == id)
                    {
                        self.model_index = index;
                    }
                    self.startup_ready();
                    return;
                }
                if self.picker.switching {
                    return;
                }
                if !self.selected.is_empty() {
                    if self.client.is_none() {
                        return;
                    }
                    self.picker.switching = true;
                    self.picker.switch_error = None;
                    self.phase = crate::state::Phase::Loading;
                    let revision = self.revision;
                    let session = self.selected.clone();
                    self.worker(move|client,emitter|{let result=client.http(&format!("/api/agent/{}",crate::bridge::encode_path(&session)),Some(json!({"type":"set_model","provider":provider,"modelId":id,"modelIdentityVersion":1})));emitter.send(Event::ModelSwitched(revision,result));});
                    return;
                }
                if let Some(index) = self
                    .models
                    .iter()
                    .position(|model| model["provider"] == provider && model["id"] == id)
                {
                    self.model_index = index;
                }
            }
            Target::Automode(row) => {
                self.auto.choose_model(row, &provider, &id);
            }
            Target::Agent(field) => {
                if id.is_empty() {
                    self.agents.draft.as_object_mut().unwrap().remove(field);
                    self.agents
                        .draft
                        .as_object_mut()
                        .unwrap()
                        .remove(&format!("{field}IdentityVersion"));
                } else {
                    self.agents.draft[field] = format!("{provider}/{id}").into();
                    self.agents.draft[format!("{field}IdentityVersion")] = 1.into();
                }
            }
        }
    }
    pub fn model_switched(&mut self, revision: u64, result: Result<Value, String>) {
        if revision != self.revision {
            return;
        }
        self.picker.switch_error = result.err();
        self.picker.switching = false;
        self.load_history(self.selected.clone());
    }
    pub fn toggle_model_favorite(&mut self, provider: String, id: String) {
        let key = favorite_key(&provider, &id);
        if !self.picker.favorites.remove(&key) {
            self.picker.favorites.insert(key);
        }
        let Some(path) = self.preferences_path.clone() else {
            return;
        };
        let value = serialized(&self.picker.favorites);
        let saved = self.picker.saved.clone();
        *saved.lock().unwrap_or_else(|error| error.into_inner()) = value;
        self.picker.request += 1;
        let request = self.picker.request;
        self.worker(move |_, emitter| {
            let value = saved.lock().unwrap_or_else(|error| error.into_inner());
            let result = crate::preferences::save_model_favorites(&path, &value);
            drop(value);
            emitter.send(Event::ModelFavoritesSaved(request, result));
        });
    }
    pub fn flush_model_favorites(&mut self) {
        if self.picker.request == 0 {
            return;
        }
        let Some(path) = self.preferences_path.as_ref() else {
            return;
        };
        let mut value = self
            .picker
            .saved
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        *value = serialized(&self.picker.favorites);
        if let Err(error) = crate::preferences::save_model_favorites(path, &value) {
            eprintln!("[model-favorites] {error}");
        }
    }
    pub fn picker_tick(&mut self, tx: &mut rune::Tx) {
        if self.picker.target.is_some() && self.picker.focus {
            self.picker.focus = false;
            tx.focus("model-picker-search", false);
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value)
        .font(rune::TextStyle::new(12.0, 400.0).lh(18.0))
        .color(k.c.text_muted)
}
fn option(
    s: &AppState,
    k: &Kit,
    model: &Value,
    target: Target,
    current: Option<(&str, &str)>,
) -> El {
    let provider = string(model, "provider").to_owned();
    let id = string(model, "id").to_owned();
    let favorite = s.picker.favorites.contains(&favorite_key(&provider, &id));
    let active = current == Some((&provider, &id));
    let choose_provider = provider.clone();
    let choose_id = id.clone();
    let key = favorite_key(&provider, &id);
    let name = model["name"]
        .as_str()
        .filter(|name| !name.is_empty())
        .unwrap_or(&id);
    row()
        .w_full()
        .center_y()
        .fill(if active {
            k.c.text_accent.alpha(0.08)
        } else {
            rune::Color::TRANSPARENT
        })
        .child(
            row()
                .grow(1.0)
                .min_w(0.0)
                .px(12.0)
                .py(7.0)
                .gap(8.0)
                .center_y()
                .hover_fill(k.c.hover)
                .hit()
                .focusable(true)
                .role("option")
                .checked(active)
                .label(format!("{name} {provider}"))
                .focus_ring(2.0, -2.0, k.c.text_accent)
                .on_press(move |s: &mut AppState| {
                    s.choose_picker_model(target, choose_provider.clone(), choose_id.clone())
                })
                .child(
                    label(if active { "✓" } else { " " }, k)
                        .w(10.0)
                        .color(k.c.text_accent),
                )
                .child(
                    label(name, k)
                        .font(
                            rune::TextStyle::new(12.0, if active { 600.0 } else { 400.0 }).lh(18.0),
                        )
                        .color(if active {
                            k.c.text_base
                        } else {
                            k.c.text_muted
                        })
                        .shrink()
                        .min_w(0.0)
                        .truncate(),
                )
                .child(
                    label(
                        format!("({})", model["providerLabel"].as_str().unwrap_or(&provider)),
                        k,
                    )
                    .font(rune::TextStyle::new(9.34, 400.0).lh(14.0))
                    .truncate(),
                )
                .key(format!("model-picker-option-{key}")),
        )
        .child(
            row()
                .w(32.0)
                .h(32.0)
                .center()
                .hit()
                .focusable(true)
                .role("button")
                .checked(favorite)
                .label(tr(if favorite {
                    "chat.unfavoriteModel"
                } else {
                    "chat.favoriteModel"
                }))
                .focus_ring(2.0, -2.0, k.c.text_accent)
                .hover_fill(k.c.hover)
                .on_press(move |s: &mut AppState| {
                    s.toggle_model_favorite(provider.clone(), id.clone())
                })
                .child(
                    text(if favorite { "★" } else { "☆" })
                        .font(rune::TextStyle::new(18.0, 400.0))
                        .color(if favorite {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        }),
                )
                .key(format!("model-picker-favorite-{key}")),
        )
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>, target: Target, disabled: bool) -> El {
    let field = !matches!(target, Target::Chat);
    let models = if matches!(target, Target::Automode(_)) {
        &s.auto.options
    } else if field {
        s.settings.value["nativeModels"]["modelList"]
            .as_array()
            .unwrap_or(&s.models)
    } else {
        &s.models
    };
    let current = match target {
        Target::Chat => s
            .models
            .get(s.model_index)
            .map(|model| (string(model, "provider"), string(model, "id"))),
        Target::Agent(field) => string(&s.agents.draft, field).split_once('/'),
        Target::Automode(row) => s.auto.model(row).and_then(|spec| spec.split_once('/')),
    };
    let empty = tr(match target {
        Target::Automode(_) => "automode.selectModel",
        Target::Agent("fallbackModel") => "agents.noFallback",
        Target::Agent(_) => "agents.inherit",
        _ => "message.selectModel",
    });
    let current_model = current.and_then(|(provider, id)| {
        models
            .iter()
            .find(|model| model["provider"] == provider && model["id"] == id)
    });
    let current_name = current_model
        .map(|model| {
            model["name"]
                .as_str()
                .filter(|name| !name.is_empty())
                .unwrap_or(string(model, "id"))
        })
        .or_else(|| current.map(|(_, id)| id))
        .unwrap_or(&empty);
    let current_label = if let Some((provider, _)) = current {
        format!(
            "{current_name} ({})",
            current_model
                .and_then(|value| value["providerLabel"].as_str())
                .unwrap_or(provider)
        )
    } else {
        current_name.into()
    };
    let current_label = if let Target::Automode(row) = target {
        if current_model.is_none() {
            s.auto
                .model(row)
                .filter(|spec| !spec.trim().is_empty())
                .map(crate::automode::unavailable_model_label)
                .unwrap_or(current_label)
        } else {
            current_label
        }
    } else {
        current_label
    };
    let open = s.picker.target == Some(target) && !disabled;
    let trigger = row()
        .h(if field { 40.0 } else { 32.0 })
        .px(if field { 9.0 } else { 12.0 })
        .gap(7.0)
        .center_y()
        .radius(if field { 8.0 } else { 9.0 })
        .fill(if field {
            k.c.bg_base
        } else if open {
            k.c.hover
        } else {
            rune::Color::TRANSPARENT
        })
        .border(if field { 1.0 } else { 0.0 }, k.c.border_weak)
        .hit()
        .focusable(true)
        .role("combobox")
        .label(if let Target::Automode(id) = target {
            tr("automode.modelRow").replace(
                "{index}",
                &s.auto
                    .models
                    .iter()
                    .position(|row| row.id == id)
                    .map(|index| index + 1)
                    .unwrap_or(1)
                    .to_string(),
            )
        } else {
            tr(if field {
                "agents.model"
            } else {
                "message.selectModel"
            })
        })
        .disabled(disabled)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .on_press(move |s: &mut AppState| s.toggle_model_picker(target))
        .on_layout(move |s: &mut AppState, rect| {
            if s.picker.target == Some(target) {
                s.picker.anchor = rect;
            }
        })
        .child(rune::icon(&crate::icons::MODEL, 11.0).color(k.c.text_muted))
        .child(
            label(current_label, k)
                .font(rune::TextStyle::new(
                    if matches!(target, Target::Automode(_)) {
                        14.0
                    } else {
                        12.0
                    },
                    400.0,
                ))
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        );
    let trigger = if field {
        trigger.w_full().child(label("⌄", k))
    } else {
        trigger.max_w(220.0)
    };
    let anchor = s.picker.anchor;
    let available = if anchor[3] > 0.0 {
        (anchor[1] - 16.0).max(s.workspace.viewport[1] - anchor[1] - anchor[3] - 16.0)
    } else {
        s.workspace.viewport[1] * 0.4
    };
    let menu_height = (s.workspace.viewport[1] * 0.6).min(available).max(120.0);
    let mut content = col()
        .w_full()
        .min_w(236.0)
        .clip_rounded(8.0)
        .min_h(0.0)
        .max_h(menu_height);
    if models.len() > 8 {
        content = content.child(
            row()
                .w_full()
                .px(8.0)
                .py(6.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    TextInput::new(&s.picker.query)
                        .width(None)
                        .height(28.0)
                        .plain()
                        .label(tr("chat.filterModels"))
                        .placeholder(tr("chat.filterModels"))
                        .on_edit(|s: &mut AppState| &mut s.picker.query)
                        .build(k)
                        .w_full()
                        .radius(5.0)
                        .border(1.0, k.c.border_weak)
                        .px(8.0)
                        .key("model-picker-search"),
                ),
        );
    }
    let values = filtered(models, &s.picker.query.text);
    let favorites: Vec<_> = values
        .iter()
        .copied()
        .filter(|model| {
            s.picker.favorites.contains(&favorite_key(
                string(model, "provider"),
                string(model, "id"),
            ))
        })
        .collect();
    let mut list = col().w_full();
    if field && s.picker.query.text.trim().is_empty() {
        list = list.child(
            row()
                .w_full()
                .px(12.0)
                .py(7.0)
                .hit()
                .focusable(true)
                .hover_fill(k.c.hover)
                .on_press(move |s: &mut AppState| {
                    s.choose_picker_model(target, String::new(), String::new())
                })
                .child(label(empty, k))
                .key("model-picker-clear"),
        );
    }
    if !favorites.is_empty() {
        list = list.child(
            label(format!("★ {}", tr("chat.favoriteModels")), k)
                .font(rune::TextStyle::new(10.0, 600.0))
                .px(12.0)
                .py(6.0),
        );
        for model in &favorites {
            list = list.child(option(s, k, model, target, current));
        }
    }
    let mut providers: Vec<&str> = Vec::new();
    for model in &values {
        let provider = string(model, "provider");
        if !s
            .picker
            .favorites
            .contains(&favorite_key(provider, string(model, "id")))
            && !providers.contains(&provider)
        {
            providers.push(provider);
        }
    }
    for provider in &providers {
        if providers.len() > 1 || !favorites.is_empty() {
            let heading = values
                .iter()
                .find(|model| model["provider"] == *provider)
                .and_then(|model| model["providerLabel"].as_str())
                .unwrap_or(provider);
            list = list.child(
                label(heading.to_uppercase(), k)
                    .font(rune::TextStyle::new(10.0, 600.0))
                    .px(12.0)
                    .py(6.0),
            );
        }
        for model in &values {
            if model["provider"] == *provider
                && !s
                    .picker
                    .favorites
                    .contains(&favorite_key(provider, string(model, "id")))
            {
                list = list.child(option(s, k, model, target, current));
            }
        }
    }
    if values.is_empty() {
        list = list.child(
            label(
                tr(if s.picker.query.text.trim().is_empty() {
                    "message.noModels"
                } else {
                    "chat.noMatchingModels"
                }),
                k,
            )
            .px(12.0)
            .py(8.0),
        );
    }
    content = content.child(
        list.w_full()
            .max_h((menu_height - if models.len() > 8 { 40.0 } else { 0.0 }).max(40.0))
            .shrink()
            .min_h(0.0)
            .scroll(ScrollSpec::default())
            .key("model-picker-list"),
    );
    let popup_key = match target {
        Target::Chat => "chat-model-picker".to_owned(),
        Target::Agent(field) => format!("agent-model-picker-{field}"),
        Target::Automode(row) => format!("automode-model-picker-{row}"),
    };
    let mut popup_kit = k.clone();
    popup_kit.motion.overlay = rune::Spring::new(0.01, 0.0);
    Popover::new(popup_key)
        .label(tr("message.selectModel"))
        .trigger(trigger)
        .open(open)
        .placement(if field {
            Placement::BottomStart
        } else {
            Placement::TopStart
        })
        .gutter(6.0)
        .padding(0.0)
        .surface_fill(k.c.bg_base)
        .on_close(|s: &mut AppState| {
            s.picker.target = None;
            s.picker.query.clear();
        })
        .child(content)
        .build(&popup_kit, layers)
        .on_key(|s: &mut AppState, event, _| {
            if event.key == Key::Escape && s.picker.target.is_some() {
                s.picker.target = None;
                s.picker.query.clear();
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
    fn agent_selection_clears_only_model_identity_and_switch_completion_ignores_old_sessions() {
        let mut state = AppState::new();
        state.agents.draft = json!({"model":"provider/model","modelIdentityVersion":1,"fallbackModel":"backup/model","maxTurns":20});
        state.choose_picker_model(Target::Agent("model"), String::new(), String::new());
        assert!(state.agents.draft.get("model").is_none());
        assert!(state.agents.draft.get("modelIdentityVersion").is_none());
        assert_eq!(state.agents.draft["fallbackModel"], "backup/model");
        assert_eq!(state.agents.draft["maxTurns"], 20);
        state.choose_picker_model(Target::Agent("fallbackModel"), "a/b".into(), "id".into());
        assert_eq!(state.agents.draft["fallbackModel"], "a/b/id");
        assert_eq!(state.agents.draft["fallbackModelIdentityVersion"], 1);
        state.revision = 5;
        state.picker.switching = true;
        state.model_switched(4, Err("old error".into()));
        assert!(state.picker.switching);
        assert!(state.picker.switch_error.is_none());
    }
    #[test]
    fn filter_preserves_backend_locale_numeric_order_and_matches_names_and_ids() {
        let models = vec![
            json!({"provider":"z","id":"model10","name":"Model 10"}),
            json!({"provider":"a","id":"model2","name":"Model 2"}),
            json!({"provider":"only-provider","id":"other","name":"Other"}),
        ];
        assert_eq!(filtered(&models, "")[0]["id"], "model10");
        assert_eq!(filtered(&models, " MODEL2 ").len(), 1);
        assert!(filtered(&models, "only-provider").is_empty());
        assert_eq!(favorite_key("a/b", "c"), "[\"a/b\",\"c\"]");
        assert_ne!(favorite_key("a/b", "c"), favorite_key("a", "b/c"));
    }
    #[test]
    fn picker_fits_and_filters_inside_supported_windows() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = crate::state::Phase::Idle;
            state.workspace.viewport = [width, 650.0];
            state.models=(1..14).map(|index|json!({"provider":"fixture","id":format!("model-{index}"),"name":format!("Model {index}")})).collect();
            state.picker.target = Some(Target::Chat);
            let mut runtime = rune::Runtime::new(
                state,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..5 {
                runtime.frame(1.0 / 60.0);
            }
            let (menu, _) = runtime.presented("chat-model-picker-content").unwrap();
            let (search, _) = runtime.presented("model-picker-search").unwrap();
            let (list, _) = runtime.presented("model-picker-list").unwrap();
            assert!(
                menu[0] >= 0.0
                    && menu[1] >= 0.0
                    && menu[0] + menu[2] <= width
                    && menu[1] + menu[3] <= 650.0,
                "menu {menu:?}"
            );
            assert!(
                list[1] >= search[1] + search[3] && list[1] + list[3] <= menu[1] + menu[3] + 0.1,
                "list {list:?} menu {menu:?}"
            );
            runtime.update(|s, _| s.picker.query.replace_text("model-10"));
            for _ in 0..60 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(
                runtime
                    .presented(&format!(
                        "model-picker-option-{}",
                        favorite_key("fixture", "model-10")
                    ))
                    .is_some()
            );
            assert!(
                runtime
                    .presented(&format!(
                        "model-picker-option-{}",
                        favorite_key("fixture", "model-1")
                    ))
                    .is_none()
            );
        }
    }
    #[test]
    fn favorites_validate_deduplicate_and_preserve_missing_models() {
        let saved = json!([{"provider":"a","modelId":"1"},{"provider":"a","modelId":"1"},{"provider":"missing","modelId":"old"},{"provider":"","modelId":"bad"},{}]);
        let values = parse_favorites(&saved);
        assert_eq!(values.len(), 2);
        assert_eq!(parse_favorites(&serialized(&values)), values);
    }
}
