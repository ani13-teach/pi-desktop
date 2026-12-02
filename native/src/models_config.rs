use crate::{
    bridge::Client,
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Select, TextInput};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

pub(crate) const APIS: [&str; 4] = [
    "openai-completions",
    "openai-responses",
    "anthropic-messages",
    "google-generative-ai",
];
const COSTS: [&str; 4] = ["input", "output", "cacheRead", "cacheWrite"];
#[derive(Default)]
pub struct Models {
    pub config: Value,
    pub baseline: Value,
    pub selection: Value,
    pub fields: HashMap<String, TextEdit>,
    pub groups: HashSet<&'static str>,
    pub select: Option<String>,
    pub ready: bool,
    pub error: String,
    pub notice: String,
    pub providers: Value,
    pub catalog: Value,
    pub catalog_error: String,
    pub auth_query: TextEdit,
    pub auth_selections: HashMap<String, Vec<String>>,
    pub contexts: HashMap<String, TextEdit>,
    pub add: bool,
    pub add_focus: bool,
    pub add_query: TextEdit,
    pub headers: Vec<crate::model_options::Header>,
    pub next_header: u64,
    pub header_dirty: bool,
    pub thinking_dirty: HashSet<&'static str>,
    pub diagnostic: crate::model_diagnostics::Diagnostics,
    pub field_dirty: bool,
    pub cache_highlight: usize,
    pub scroll_reset: bool,
}
pub struct Done {
    pub request: u64,
    pub result: Result<Value, String>,
    pub config: Value,
    pub catalog: Option<Result<Value, String>>,
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
fn scalar(value: &Value) -> String {
    if value.is_null() {
        String::new()
    } else {
        value
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| value.to_string())
    }
}
pub(crate) fn provider_id(selection: &Value) -> &str {
    if selection["type"] == "model" {
        string(selection, "providerName")
    } else {
        string(selection, "name")
    }
}
pub(crate) fn selected<'a>(config: &'a Value, selection: &Value) -> Option<&'a Value> {
    let provider = config["providers"].get(provider_id(selection))?;
    if selection["type"] == "model" {
        provider["models"]
            .as_array()?
            .get(selection["index"].as_u64()? as usize)
    } else if selection["type"] == "provider" {
        Some(provider)
    } else {
        None
    }
}
pub(crate) fn selected_mut<'a>(config: &'a mut Value, selection: &Value) -> Option<&'a mut Value> {
    let provider = config["providers"].get_mut(provider_id(selection))?;
    if selection["type"] == "model" {
        provider["models"]
            .as_array_mut()?
            .get_mut(selection["index"].as_u64()? as usize)
    } else if selection["type"] == "provider" {
        Some(provider)
    } else {
        None
    }
}
fn set_optional(value: &mut Value, key: &str, text: &str) {
    if text.is_empty() {
        value.as_object_mut().unwrap().remove(key);
    } else {
        value[key] = text.into();
    }
}
fn rename(config: &mut Value, old: &str, new: &str) -> Result<(), String> {
    if old == new || new.trim().is_empty() || config["providers"].get(old).is_none() {
        return Ok(());
    }
    if config["providers"].get(new).is_some() {
        return Err(format!("Provider ID already exists: {new}"));
    }
    let old_providers = config["providers"].as_object().cloned().unwrap_or_default();
    let mut providers = serde_json::Map::new();
    for (id, value) in old_providers {
        providers.insert(if id == old { new.into() } else { id }, value);
    }
    config["providers"] = providers.into();
    if let Some(ids) = config["desktopModelSelections"]
        .as_object_mut()
        .and_then(|values| values.remove(old))
    {
        config["desktopModelSelections"][new] = ids;
    }
    if let Some(names) = config["desktopProviderNames"].as_object_mut() {
        names.remove(old);
        names.remove(new);
    }
    if let Some(aliases) = config["desktopLegacyProviderAliases"].as_object_mut() {
        aliases.remove(new);
        for value in aliases.values_mut() {
            if value == old {
                *value = new.into();
            }
        }
    }
    Ok(())
}
pub fn load(client: &Client) -> Result<Value, String> {
    let config = client.http("/api/models-config", None)?;
    let mut value = json!({"config":config});
    for (key, url) in [
        ("providers", "/api/auth/providers"),
        ("catalog", "/api/models-config/auth-models"),
    ] {
        match client.http(url, None) {
            Ok(data) => value[key] = data,
            Err(error) => value[format!("{key}Error")] = error.into(),
        }
    }
    Ok(value)
}
impl Models {
    pub fn loaded(&mut self, value: &Value, remembered: Option<&str>) {
        self.config = value["config"].clone();
        if !self.config["providers"].is_object() {
            self.config["providers"] = json!({});
        }
        self.baseline = self.config.clone();
        self.providers = value["providers"].clone();
        self.catalog = value["catalog"].clone();
        self.catalog_error = string(value, "catalogError").into();
        self.ready = true;
        self.auth_selections.clear();
        self.contexts.clear();
        self.error.clear();
        self.notice.clear();
        let chosen = remembered
            .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
            .filter(|selection| {
                selected(&self.config, selection).is_some()
                    || (["oauth", "apikey"].contains(&string(selection, "type"))
                        && !string(selection, "providerId").is_empty())
            })
            .or_else(|| {
                self.config["providers"].as_object().and_then(|providers| {
                    providers
                        .iter()
                        .find(|(_, provider)| provider["models"].is_array())
                        .map(|(name, _)| json!({"type":"provider","name":name}))
                })
            });
        self.select_record(chosen.unwrap_or(Value::Null));
    }
    fn select_record(&mut self, selection: Value) {
        self.selection = selection;
        self.scroll_reset = true;
        self.fields.clear();
        self.fields.insert("credential".into(), TextEdit::default());
        self.select = None;
        self.add = false;
        self.groups.clear();
        self.field_dirty = false;
        self.error.clear();
        self.notice.clear();
        if let Some(value) = selected(&self.config, &self.selection) {
            let keys: &[&str] = if self.selection["type"] == "provider" {
                &["baseUrl", "apiKey"]
            } else {
                &["id", "name", "contextWindow", "maxTokens"]
            };
            for key in keys {
                self.fields
                    .insert((*key).into(), TextEdit::new(scalar(&value[*key])));
            }
            if self.selection["type"] == "provider" {
                self.fields.insert(
                    "providerName".into(),
                    TextEdit::new(provider_id(&self.selection)),
                );
            } else {
                for cost in COSTS {
                    self.fields.insert(
                        format!("cost.{cost}"),
                        TextEdit::new(scalar(&value["cost"][cost])),
                    );
                }
            }
        }
        crate::model_options::load(self);
        self.diagnostic.reset();
    }
    pub(crate) fn refresh_fields(&mut self) {
        let diagnostic = std::mem::take(&mut self.diagnostic);
        let groups = self.groups.clone();
        let scroll_reset = self.scroll_reset;
        self.select_record(self.selection.clone());
        self.diagnostic = diagnostic;
        self.scroll_reset = scroll_reset;
        self.groups = groups;
        self.groups.remove("cost");
    }
    pub(crate) fn flush(&mut self) -> Result<(), String> {
        let Some(value) = selected_mut(&mut self.config, &self.selection) else {
            return Ok(());
        };
        if self.selection["type"] == "provider" {
            for key in ["baseUrl", "apiKey"] {
                set_optional(value, key, &self.fields[key].text);
            }
            if value["api"].is_null() {
                value["api"] = "openai-completions".into();
            }
        } else {
            for key in ["id", "name"] {
                set_optional(value, key, &self.fields[key].text);
            }
            for key in ["contextWindow", "maxTokens"] {
                let raw = self.fields[key].text.trim();
                if raw.is_empty() {
                    value.as_object_mut().unwrap().remove(key);
                } else {
                    let number = raw.parse::<i64>().map_err(|_| format!("Invalid {key}"))?;
                    value[key] = number.into();
                }
            }
            if self.groups.contains("cost") {
                let mut cost = value["cost"].as_object().cloned().unwrap_or_default();
                let any = COSTS
                    .iter()
                    .any(|key| !self.fields[&format!("cost.{key}")].text.trim().is_empty());
                let mut valid = true;
                for key in COSTS {
                    let raw = self.fields[&format!("cost.{key}")].text.trim();
                    let number = if raw.is_empty() {
                        Ok(0.0)
                    } else {
                        raw.parse::<f64>()
                    };
                    match number {
                        Ok(number) if number.is_finite() && number >= 0.0 => {
                            cost.insert(key.into(), number.into());
                        }
                        _ => valid = false,
                    }
                }
                if any && valid {
                    value["cost"] = cost.into();
                } else {
                    value.as_object_mut().unwrap().remove("cost");
                }
            }
        }
        crate::model_options::flush(self);
        Ok(())
    }
    fn auth_config(&self) -> Result<Value, String> {
        let mut config = self.config.clone();
        for (key, input) in &self.contexts {
            let keys: Vec<String> =
                serde_json::from_str(key).map_err(|_| "Invalid model context key")?;
            if keys.len() != 2 {
                return Err("Invalid model context key".into());
            }
            let (provider, id) = (&keys[0], &keys[1]);
            let previous = crate::auth_models::context_text(
                &self.config["providers"][provider]["modelOverrides"][id]["contextWindow"],
            );
            if input.text == previous {
                continue;
            }
            if !config["providers"][provider].is_object() {
                config["providers"][provider] = json!({});
            }
            if !config["providers"][provider]["modelOverrides"].is_object() {
                config["providers"][provider]["modelOverrides"] = json!({});
            }
            let overrides = config["providers"][provider]["modelOverrides"]
                .as_object_mut()
                .unwrap();
            let mut value = overrides
                .get(id)
                .filter(|value| value.is_object())
                .cloned()
                .unwrap_or(json!({}));
            let raw = &input.text;
            if raw.is_empty() {
                value.as_object_mut().unwrap().remove("contextWindow");
            } else {
                if !raw.bytes().all(|byte| byte.is_ascii_digit()) {
                    return Err(tr("authModels.invalidSave"));
                }
                let number = raw
                    .parse::<u64>()
                    .ok()
                    .filter(|number| *number > 0 && *number <= 9_007_199_254_740_991)
                    .ok_or_else(|| tr("authModels.invalidSave"))?;
                value["contextWindow"] = number.into();
            }
            if value.as_object().unwrap().is_empty() {
                overrides.remove(id);
            } else {
                overrides.insert(id.clone(), value);
            }
            if overrides.is_empty() {
                config["providers"][provider]
                    .as_object_mut()
                    .unwrap()
                    .remove("modelOverrides");
            }
            if config["providers"][provider]
                .as_object()
                .unwrap()
                .is_empty()
            {
                config["providers"]
                    .as_object_mut()
                    .unwrap()
                    .remove(provider);
            }
        }
        if !self.auth_selections.is_empty() {
            if !config["desktopModelSelections"].is_object() {
                config["desktopModelSelections"] = json!({});
            }
            for (provider, ids) in &self.auth_selections {
                config["desktopModelSelections"][provider] = json!(ids);
            }
        }
        Ok(config)
    }
}
impl AppState {
    pub fn model_config_focus(&mut self, tx: &mut rune::Tx) {
        if self.models_config.scroll_reset
            && self.settings_open
            && self.settings.section == crate::settings::Section::Models
            && !self.settings.loading
        {
            self.models_config.scroll_reset = false;
            tx.scroll_to_instant("models-detail-scroll", 0.0, 0.0);
        }
        if self.models_config.add && self.models_config.add_focus {
            self.models_config.add_focus = false;
            tx.focus("models-provider-search", false);
        }
    }
    pub fn model_config_tick(&mut self) -> bool {
        if !self.settings_open
            || self.settings.section != crate::settings::Section::Models
            || !self.models_config.ready
            || self.settings.busy
            || !self.models_config.field_dirty
        {
            return false;
        }
        self.models_config.field_dirty = false;
        let _ = self.models_config.flush();
        true
    }
    pub fn model_config_select(&mut self, selection: Value) {
        if self.settings.busy || !self.models_config.ready {
            return;
        }
        if let Err(error) = self.models_config.flush() {
            self.models_config.error = error;
            return;
        }
        self.cancel_login();
        self.models_config.select_record(selection);
    }
    pub fn model_config_edit_action(&mut self, operation: &'static str) {
        if self.settings.busy || !self.models_config.ready {
            return;
        }
        if let Err(error) = self.models_config.flush() {
            self.models_config.error = error;
            return;
        }
        let selection = self.models_config.selection.clone();
        let provider = provider_id(&selection).to_owned();
        match operation {
            "add-provider" => {
                let mut name = "new-provider".to_owned();
                let mut suffix = 2;
                while self.models_config.config["providers"].get(&name).is_some() {
                    name = format!("new-provider-{suffix}");
                    suffix += 1;
                }
                self.models_config.config["providers"][&name] =
                    json!({"api":"openai-completions","models":[]});
                self.models_config
                    .select_record(json!({"type":"provider","name":name}));
            }
            "rename" => {
                let name = self.models_config.fields["providerName"]
                    .text
                    .trim()
                    .to_owned();
                match rename(&mut self.models_config.config, &provider, &name) {
                    Ok(()) => {
                        let ids = self
                            .models_config
                            .auth_selections
                            .remove(&provider)
                            .or_else(|| {
                                self.models_config.config["desktopModelSelections"][&name]
                                    .as_array()
                                    .map(|ids| {
                                        ids.iter()
                                            .filter_map(Value::as_str)
                                            .map(str::to_owned)
                                            .collect()
                                    })
                            });
                        if let Some(ids) = ids {
                            self.models_config.auth_selections.insert(name.clone(), ids);
                        }
                        let mut contexts = HashMap::new();
                        for (key, value) in self.models_config.contexts.drain() {
                            let updated = serde_json::from_str::<Vec<String>>(&key)
                                .ok()
                                .filter(|keys| keys.len() == 2 && keys[0] == provider)
                                .map(|keys| {
                                    serde_json::to_string(&[name.as_str(), keys[1].as_str()])
                                        .unwrap()
                                })
                                .unwrap_or(key);
                            contexts.insert(updated, value);
                        }
                        self.models_config.contexts = contexts;
                        self.models_config
                            .select_record(json!({"type":"provider","name":name}));
                    }
                    Err(error) => self.models_config.error = error,
                }
            }
            "delete-provider" => {
                self.models_config.config["providers"]
                    .as_object_mut()
                    .unwrap()
                    .remove(&provider);
                let name = self.models_config.config["providers"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .next()
                    .cloned();
                self.models_config.select_record(
                    name.map(|name| json!({"type":"provider","name":name}))
                        .unwrap_or(Value::Null),
                );
            }
            "add-model" => {
                let Some(models) =
                    self.models_config.config["providers"][&provider]["models"].as_array_mut()
                else {
                    return;
                };
                models.push(json!({"id":""}));
                let index = models.len() - 1;
                self.models_config
                    .select_record(json!({"type":"model","providerName":provider,"index":index}));
            }
            "delete-model" => {
                if let Some(index) = selection["index"].as_u64() {
                    if let Some(models) =
                        self.models_config.config["providers"][&provider]["models"].as_array_mut()
                    {
                        if (index as usize) < models.len() {
                            models.remove(index as usize);
                        }
                    }
                    self.models_config
                        .select_record(json!({"type":"provider","name":provider}));
                }
            }
            _ => {}
        }
    }
    pub fn model_config_save(&mut self) {
        if self.settings.busy || !self.models_config.ready {
            return;
        }
        let config = match self
            .models_config
            .flush()
            .and_then(|_| self.models_config.auth_config())
        {
            Ok(value) => value,
            Err(error) => {
                self.models_config.error = error;
                return;
            }
        };
        if self.models_config.diagnostic.pending.is_some() {
            self.models_config.diagnostic.reset();
        }
        self.settings.busy = true;
        self.settings.request += 1;
        let request = self.settings.request;
        self.models_config.error.clear();
        self.models_config.notice.clear();
        let selections = self.models_config.auth_selections.clone();
        self.worker(move |client, emitter| {
            let result = client.http_method(
                "PUT",
                "/api/models-config",
                Some(json!({"config":config,"authModelSelections":selections})),
            );
            let catalog = if result.as_ref().is_ok_and(|value| value["success"] == true) {
                Some(client.http("/api/models-config/auth-models", None))
            } else {
                None
            };
            emitter.send(Event::ModelsConfig(Done {
                request,
                result,
                config,
                catalog,
            }));
        });
    }
    pub fn model_config_done(&mut self, event: Done) {
        if event.request != self.settings.request
            || self.settings.section != crate::settings::Section::Models
        {
            return;
        }
        self.settings.busy = false;
        match event.result {
            Ok(value) if value["success"] == true => {
                for (provider, ids) in &self.models_config.auth_selections {
                    self.models_config.catalog["providers"][provider]["selectedIds"] = json!(ids);
                }
                if let Some(result) = event.catalog {
                    match result {
                        Ok(value) => {
                            self.models_config.catalog = value;
                            self.models_config.catalog_error.clear();
                        }
                        Err(error) => self.models_config.catalog_error = error,
                    }
                }
                self.models_config.config = event.config.clone();
                self.models_config.baseline = event.config;
                self.models_config.auth_selections.clear();
                self.models_config.contexts.clear();
                self.models_config.notice = tr("i18n.saved");
                self.ensure_auth_contexts();
                self.reload_models();
            }
            Ok(value) => {
                self.models_config.error = value["error"]
                    .as_str()
                    .unwrap_or("Model settings could not be saved")
                    .into()
            }
            Err(error) => self.models_config.error = error,
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn button(label_key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    let title = tr(label_key);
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
        .h(40.0)
        .px(12.0)
}
fn link_button(key:&str,action:impl Fn(&mut AppState)+Send+Sync+'static,k:&Kit)->El {
    let title=tr(key);let shown=title.clone();let color=k.c.text_accent;
    Button::new(title).variant(ButtonVariant::Ghost).label_with(move|_,_|text(shown).font(rune::TextStyle::new(14.0,400.0)).color(color)).on_press(action).build(k).min_h(38.0).px(4.0)
}
pub(crate) fn field(key: &str, label_key: &str, s: &AppState, k: &Kit, secret: bool) -> El {
    let edit = key.to_owned();
    let input = TextInput::new(&s.models_config.fields[key])
        .width(None)
        .height(40.0)
        .plain()
        .text_style(if ["name"].contains(&key) {
            k.ty.ui
        } else {
            k.ty.mono
        })
        .label(tr(label_key))
        .on_edit(move |s: &mut AppState| {
            s.models_config.notice.clear();
            s.models_config.error.clear();
            s.models_config.diagnostic.reset();
            s.models_config.field_dirty = true;
            s.models_config.fields.get_mut(&edit).unwrap()
        });
    let input = if secret { input.secure() } else { input };
    col()
        .w_full()
        .gap(8.0)
        .child(
            label(tr(label_key), k)
                .font(k.ty.ui_medium)
                .color(k.c.text_muted),
        )
        .child(
            row()
                .w_full()
                .h(40.0)
                .px(12.0)
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.layer_01)
                .focus_within_ring(2.0, 2.0, k.c.text_accent)
                .child(
                    input
                        .build(k)
                        .w_full()
                        .disabled(s.settings.busy)
                        .key(format!("models-field-{key}")),
                ),
        )
}
pub(crate) fn choice(
    key: &'static str,
    label_key: &str,
    values: &[&str],
    s: &AppState,
    k: &Kit,
    layers: &mut Vec<El>,
) -> El {
    let record = selected(&s.models_config.config, &s.models_config.selection).unwrap();
    let current =
        record[key]
            .as_str()
            .unwrap_or(if s.models_config.selection["type"] == "provider" {
                "openai-completions"
            } else {
                ""
            });
    let mut labels = if s.models_config.selection["type"] == "provider" {
        Vec::new()
    } else {
        vec![tr("i18n.default")]
    };
    labels.extend(values.iter().map(|value| value.to_string()));
    let choices = values
        .iter()
        .map(|value| value.to_string())
        .collect::<Vec<_>>();
    let current = if current.is_empty() {
        &labels[0]
    } else {
        current
    };
    col()
        .w_full()
        .gap(8.0)
        .child(label(tr(label_key), k))
        .child(
            Select::new(format!("models-choice-{key}"), &labels)
                .appearance(rune_kit::SelectAppearance::Field)
                .fill()
                .label(tr(label_key))
                .current(Some(current))
                .open(s.models_config.select.as_deref() == Some(key))
                .disabled(s.settings.busy)
                .on_toggle(move |s: &mut AppState| {
                    s.models_config.select = if s.models_config.select.as_deref() == Some(key) {
                        None
                    } else {
                        Some(key.into())
                    }
                })
                .on_close(|s: &mut AppState| s.models_config.select = None)
                .on_choose(move |s: &mut AppState, value, _| {
                    let selection = s.models_config.selection.clone();
                    if let Some(record) = selected_mut(&mut s.models_config.config, &selection) {
                        if choices.iter().any(|choice| choice == value) {
                            record[key] = value.into();
                        } else {
                            record.as_object_mut().unwrap().remove(key);
                        }
                    }
                    s.models_config.select = None;
                })
                .build(k, layers)
                .w_full()
                .h(40.0)
                .radius(8.0)
                .border(1.0, k.c.border_weak),
        )
}
fn toggle(key: &'static str, label_key: &str, s: &AppState, k: &Kit) -> El {
    let value = selected(&s.models_config.config, &s.models_config.selection).unwrap();
    let active = if key == "input" {
        value[key]
            .as_array()
            .is_some_and(|items| items.iter().any(|item| item == "image"))
    } else {
        value[key] == true
    };
    row()
        .gap(8.0)
        .center_y()
        .hit()
        .focusable(true)
        .role("checkbox")
        .checked(active)
        .label(tr(label_key))
        .disabled(s.settings.busy)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .on_press(move |s: &mut AppState| {
            let selection = s.models_config.selection.clone();
            if let Some(record) = selected_mut(&mut s.models_config.config, &selection) {
                if key == "input" {
                    if active {
                        record.as_object_mut().unwrap().remove(key);
                    } else {
                        record[key] = json!(["text", "image"]);
                    }
                } else if active {
                    record.as_object_mut().unwrap().remove(key);
                } else {
                    record[key] = true.into();
                }
            }
        })
        .child(row().size(16.0,16.0).radius(2.0).border(1.0,if active{k.c.text_accent}else{k.c.text_muted}).fill(if active{k.c.text_accent}else{rune::Color::TRANSPARENT}).center().child(text(if active{"✓"}else{""}).font(rune::TextStyle::new(12.0,600.0)).color(rune::Color::WHITE)))
        .child(label(tr(label_key), k))
        .key(format!("models-toggle-{key}"))
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let state = &s.models_config;
    let mut sidebar = col()
        .w_full()
        .gap(6.0)
        .child(crate::auth_models::sidebar(s, k));
    let mut custom_label = false;
    for (name, provider) in state.config["providers"].as_object().into_iter().flatten() {
        if !provider["models"].is_array() {
            continue;
        }
        if !custom_label {
            sidebar = sidebar.child(
                label(tr("i18n.custom"), k)
                    .font(k.ty.ui_medium)
                    .color(k.c.text_muted)
                    .px(8.0)
                    .pt(12.0)
                    .pb(8.0),
            );
            custom_label = true;
        }
        let selection = json!({"type":"provider","name":name});
        let target = selection.clone();
        sidebar = sidebar.child(
            row()
                .w_full()
                .h(40.0)
                .px(10.0)
                .gap(10.0)
                .center_y()
                .radius(8.0)
                .fill(if state.selection == selection {
                    k.c.text_accent.alpha(0.08)
                } else {
                    rune::Color::TRANSPARENT
                })
                .hover_fill(k.c.hover)
                .hit()
                .focusable(true)
                .disabled(s.settings.busy)
                .on_press(move |s: &mut AppState| s.model_config_select(target.clone()))
                .child(rune::icon(&crate::icons::MODEL, 18.0).color(k.c.text_muted))
                .child(
                    label(name, k)
                        .font(if state.selection == selection {
                            k.ty.ui_medium
                        } else {
                            k.ty.ui
                        })
                        .color(if state.selection == selection {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        })
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate(),
                )
                .key(format!("models-provider-{name}")),
        );
        for (index, model) in provider["models"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            let selection = json!({"type":"model","providerName":name,"index":index});
            let target = selection.clone();
            sidebar = sidebar.child(
                row()
                    .w_full()
                    .min_h(38.0)
                    .pl(28.0)
                    .pr(8.0)
                    .center_y()
                    .radius(8.0)
                    .fill(if state.selection == selection {
                        k.c.text_accent.alpha(0.08)
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .hover_fill(k.c.hover)
                    .hit()
                    .focusable(true)
                    .disabled(s.settings.busy)
                    .on_press(move |s: &mut AppState| s.model_config_select(target.clone()))
                    .child(
                        label(string(model, "id"), k)
                            .grow(1.0)
                            .min_w(0.0)
                            .truncate(),
                    )
                    .key(format!("models-model-{name}-{index}")),
            );
        }
        let target = name.clone();
        sidebar = sidebar.child(
            Button::new(format!("+ {}", tr("i18n.model")))
                .variant(ButtonVariant::GhostMuted)
                .on_press(move |s: &mut AppState| {
                    s.model_config_select(json!({"type":"provider","name":target}));
                    s.model_config_edit_action("add-model");
                })
                .build(k)
                .h(38.0)
                .w_full()
                .disabled(s.settings.busy)
                .key(format!("models-add-model-{name}")),
        );
    }
    let sidebar = col()
        .w(240.0)
        .min_w(240.0)
        .h_full()
        .min_h(0.0)
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .child(
            sidebar
                .padding(12.0)
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("models-list-scroll"),
        )
        .child(
            col()
                .w_full()
                .padding(12.0)
                .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
                .child(
                    button(
                        "i18n.addProvider",
                        |s| {
                            s.models_config.add_query = TextEdit::default();
                            s.models_config.add = true;
                            s.models_config.add_focus = true;
                        },
                        k,
                    )
                    .w_full()
                    .disabled(s.settings.busy || !state.ready)
                    .key("models-add-provider"),
                ),
        );
    let mut detail = col().w_full().gap(24.0);
    if let Some(record) = selected(&state.config, &state.selection) {
        let is_provider = state.selection["type"] == "provider";
        let title = if is_provider {
            provider_id(&state.selection)
        } else {
            record["name"]
                .as_str()
                .filter(|name| !name.is_empty())
                .unwrap_or(string(record, "id"))
        };
        let identity=row().gap(12.0).center_y().grow(1.0).min_w(180.0)
            .child(crate::provider_icons::view(provider_id(&state.selection),32.0,k))
            .child(col().gap(4.0).grow(1.0).min_w(0.0)
                .child(label(title,k).font(rune::TextStyle::new(20.0,600.0).lh(28.0)))
                .child(label(if is_provider{tr("i18n.custom")}else{provider_id(&state.selection).into()},k).color(k.c.text_muted)));
        let actions=row().gap(8.0).center_y().flex_wrap().min_w(0.0).max_w((s.workspace.viewport[0]-340.0).max(280.0))
            .child(if is_provider{row()}else{crate::model_diagnostics::test_button(s,k)})
            .child(Button::new(tr(if is_provider{"i18n.delete"}else{"i18n.remove"}))
                .variant(ButtonVariant::Danger)
                .on_press(move|s:&mut AppState|s.model_config_edit_action(if is_provider{"delete-provider"}else{"delete-model"}))
                .build(k).disabled(s.settings.busy).h(40.0).fill(rune::Color::TRANSPARENT)
                .border(1.0,k.c.danger.fg.alpha(0.3)).key("models-delete"));
        detail=detail.child(row().w_full().gap(16.0).flex_wrap().justify_end().pb(24.0)
            .border_sides([0.0,0.0,1.0,0.0],k.c.border_weak).child(identity).child(actions));
        if is_provider {
            detail = detail.child(field("providerName", "i18n.providerName", s, k, false));
            if state.fields["providerName"].text.trim() != provider_id(&state.selection)
                && !state.fields["providerName"].text.trim().is_empty()
            {
                detail = detail.child(
                    button("i18n.rename", |s| s.model_config_edit_action("rename"), k)
                        .disabled(s.settings.busy)
                        .key("models-rename"),
                );
            }
            detail = detail
                .child(field("baseUrl", "Base URL", s, k, false))
                .child(
                    col()
                        .w_full()
                        .gap(8.0)
                        .child(field("apiKey", "API Key", s, k, true))
                        .child(label(tr("message.apiKeyHint"), k).color(k.c.text_muted)),
                )
                .child(choice("api", "API", &APIS, s, k, layers))
                .child(crate::model_options::view(s, k, layers))
                .child(crate::model_diagnostics::discovery(s, k));
        } else {
            let uses_anthropic=record["api"].as_str().unwrap_or_else(||state.config["providers"][provider_id(&state.selection)]["api"].as_str().unwrap_or(""))=="anthropic-messages";
            detail = detail
                .child(if s.workspace.viewport[0] - 320.0 > 560.0 {
                    row()
                        .w_full()
                        .gap(16.0)
                        .child(field("id", "ID *", s, k, false).grow(1.0).min_w(0.0))
                        .child(
                            field("name", "message.modelName", s, k, false)
                                .grow(1.0)
                                .min_w(0.0),
                        )
                } else {
                    col()
                        .w_full()
                        .gap(16.0)
                        .child(field("id", "ID *", s, k, false))
                        .child(field("name", "message.modelName", s, k, false))
                })
                .child(crate::model_diagnostics::catalog(s, k));
            let mut capabilities=row().gap(24.0).center_y().flex_wrap().child(toggle("reasoning","models.reasoning",s,k));
            if uses_anthropic{capabilities=capabilities.child(crate::model_options::check("forceAdaptiveThinking","models.adaptiveThinking",s,k));}
            capabilities=capabilities.child(toggle("input","models.imageInput",s,k));
            let mut group=col().gap(8.0).child(label(tr("models.capabilities"),k).font(k.ty.ui_medium).color(k.c.text_muted)).child(capabilities);
            if uses_anthropic{group=group.child(label(tr("models.adaptiveThinkingHelp"),k).color(k.c.text_muted));}
            detail=detail.child(group);
            if uses_anthropic{detail=detail.child(crate::model_options::cache(s,k,layers));}
            let cost_open = state.groups.contains("cost");
            let cost_action=link_button(
                    if cost_open {
                        "models.finishEditingCosts"
                    } else {
                        "models.editCosts"
                    },
                    |s| {
                        if s.models_config.groups.contains("cost") {
                            if let Err(error) = s.models_config.flush() {
                                s.models_config.error = error;
                                return;
                            }
                            s.models_config.groups.remove("cost");
                        } else {
                            s.models_config.groups.insert("cost");
                        }
                    },
                    k,
                ).fill(rune::Color::TRANSPARENT).border(0.0,rune::Color::TRANSPARENT).color(k.c.text_accent).key("models-cost-edit");
            let mut specs=col().w_full().gap(16.0)
                .child(row().w_full().center_y().justify_between().child(label(tr("models.modelSpecs"),k).font(k.ty.ui_medium).color(k.c.text_muted)).child(cost_action))
                .child(row().w_full().gap(16.0).flex_wrap()
                    .child(field("contextWindow","models.contextWindow",s,k,false).grow(1.0).min_w(180.0))
                    .child(field("maxTokens","models.maxOutputTokens",s,k,false).grow(1.0).min_w(180.0)));
            let mut costs=row().w_full().gap(16.0).flex_wrap();
            if cost_open {
                for (key, title) in [
                    ("input", "models.costInput"),
                    ("output", "models.costOutput"),
                    ("cacheRead", "models.costCacheRead"),
                    ("cacheWrite", "models.costCacheWrite"),
                ] {
                    costs=costs.child(field(&format!("cost.{key}"),title,s,k,false).grow(1.0).min_w(130.0));
                }
            } else {
                for (key, title) in [
                    ("input", "models.costInput"),
                    ("output", "models.costOutput"),
                    ("cacheRead", "models.costCacheRead"),
                    ("cacheWrite", "models.costCacheWrite"),
                ] {
                    costs=costs.child(col().grow(1.0).min_w(130.0).gap(3.0)
                        .child(label(tr(title),k).color(k.c.text_muted).truncate())
                        .child(label(if record["cost"][key].is_null(){tr("models.notProvided")}else{format!("${}",record["cost"][key])},k).font(k.ty.mono).color(if record["cost"][key].is_null(){k.c.text_muted}else{k.c.text_base}))
                    );
                }
            }
            specs=specs.child(col().gap(12.0).child(label(tr("models.costPerMillion"),k).font(k.ty.ui_medium).color(k.c.text_muted)).child(costs));
            detail=detail.child(specs);
            detail = detail.child(crate::model_options::view(s, k, layers));
        }
    } else if ["oauth", "apikey"].contains(&string(&state.selection, "type")) {
        detail = crate::auth_models::view(s, k);
    } else {
        detail = detail.child(label(tr("i18n.selectProviderModel"), k));
    }
    row().w_full().grow(1.0).min_h(0.0).child(sidebar).child(
        detail
            .padding(24.0).pr(30.0)
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .min_h(0.0)
            .scroll(ScrollSpec::default())
            .fill(k.c.bg_base)
            .key("models-detail-scroll"),
    )
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let state = &s.models_config;
    row()
        .w_full()
        .min_h(72.0)
        .px(24.0)
        .py(16.0)
        .gap(20.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .fill(k.c.bg_base)
        .child(
            label(
                if state.error.is_empty() {
                    &state.notice
                } else {
                    &state.error
                },
                k,
            )
            .color(if state.error.is_empty() {
                k.c.text_muted
            } else {
                k.c.danger.fg
            })
            .grow(1.0)
            .min_w(0.0),
        )
        .child(
            Button::new(tr(if s.settings.busy {
                "i18n.saving"
            } else {
                "i18n.save"
            }))
            .variant(ButtonVariant::Submit)
            .on_press(AppState::model_config_save)
            .disabled(!state.ready || s.settings.busy || s.settings.loading)
            .build(k)
            .h(40.0)
            .min_w(96.0)
            .key("models-save"),
        )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn model_test_long_summary_wraps_actions_and_keeps_controls_inside_window() {
        for width in [900.0,1100.0] {
            let mut state=AppState::new();state.phase=crate::state::Phase::Idle;state.workspace.viewport=[width,650.0];state.settings_open=true;state.settings.section=crate::settings::Section::Models;
            state.models_config.loaded(&json!({"config":{"providers":{"fixture":{"api":"openai-completions","models":[{"id":"fixture-model","name":"Memory fixture 中文模型","contextWindow":128000}]}}},"providers":{}}),None);
            state.model_config_select(json!({"type":"model","providerName":"fixture","index":0}));state.models_config.diagnostic.operation="test";state.models_config.diagnostic.error="upstream failure".into();state.models_config.diagnostic.data=json!({"ok":false,"displaySummary":"失败 · 327ms · HTTP 503 · upstream fixture connection detail that is deliberately long"});
            let mut rt=rune::Runtime::new(state,crate::view::view,(width,650.0),rune::Env::new(false,1.0));for _ in 0..10{rt.frame(1.0/60.0);}
            let summary=rt.presented("models-test-summary").unwrap().0;assert!(summary[2]<=260.1 && (summary[3]-40.0).abs()<0.2,"{summary:?}");
            for key in ["models-test-summary","models-test","models-delete","models-field-id","models-save"] {
                let rect=rt.presented(key).unwrap().0;assert!(rect[0]>=0.0 && rect[0]+rect[2]<=width+0.2 && rect[1]+rect[3]<=650.2,"width={width}, {key}: {rect:?}");
            }
        }
    }
    #[test]
    fn models_forms_and_provider_picker_fit_both_supported_windows() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = crate::state::Phase::Idle;
            state.workspace.viewport = [width, 650.0];
            state.settings_open = true;
            state.settings.section = crate::settings::Section::Models;
            state.models_config.loaded(&json!({"config":{"providers":{"fixture":{"api":"anthropic-messages","models":[{"id":"m","reasoning":true,"contextWindow":128000}]}}},"providers":{"apiKeyProviders":[{"id":"anthropic","displayName":"Anthropic","configured":false}]}}),None);
            state.model_config_select(json!({"type":"model","providerName":"fixture","index":0}));
            let mut runtime = rune::Runtime::new(
                state,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..6 {
                runtime.frame(1.0 / 60.0);
            }
            for key in [
                "models-save",
                "models-field-id",
                "models-field-name",
                "models-add-provider",
            ] {
                let (bounds, _) = runtime.presented(key).expect(key);
                assert!(
                    bounds[0] >= 0.0
                        && bounds[1] >= 0.0
                        && bounds[0] + bounds[2] <= width + 0.2
                        && bounds[1] + bounds[3] <= 650.2,
                    "{key} {bounds:?}"
                );
            }
            runtime.update(|s, _| s.models_config.add = true);
            for _ in 0..10 {
                runtime.frame(1.0 / 60.0);
            }
            for key in [
                "models-provider-search",
                "models-add-custom",
                "models-provider-picker-close",
            ] {
                let (bounds, _) = runtime.presented(key).expect(key);
                assert!(
                    bounds[0] >= 0.0 && bounds[0] + bounds[2] <= width + 0.2,
                    "{key} {bounds:?}"
                );
            }
        }
    }
    #[test]
    fn successful_save_updates_canonical_whitelist_before_clearing_drafts() {
        let mut s = AppState::new();
        s.settings.section = crate::settings::Section::Models;
        s.settings.request = 7;
        s.models_config.config = json!({"providers":{}});
        s.models_config
            .auth_selections
            .insert("fixture".into(), vec!["two".into()]);
        s.model_config_done(Done {
            request: 7,
            result: Ok(json!({"success":true})),
            config: json!({"providers":{}}),
            catalog: None,
        });
        assert_eq!(
            s.models_config.catalog["providers"]["fixture"]["selectedIds"],
            json!(["two"])
        );
        assert!(s.models_config.auth_selections.is_empty());
    }
    #[test]
    fn provider_order_and_model_selection_follow_original_json_order() {
        let config: Value = serde_json::from_str(
            r#"{"providers":{"z-first":{"models":[]},"a-second":{"models":[]}}}"#,
        )
        .unwrap();
        let mut state = Models::default();
        state.loaded(&json!({"config":config}), None);
        assert_eq!(state.selection["name"], "z-first");
        assert_eq!(
            state.config["providers"]
                .as_object()
                .unwrap()
                .keys()
                .map(String::as_str)
                .collect::<Vec<_>>(),
            vec!["z-first", "a-second"]
        );
    }
    #[test]
    fn rename_moves_identity_metadata_and_keeps_unknown_provider_fields() {
        let mut config = json!({"unknown":true,"providers":{"old":{"api":"x","custom":1}},"desktopModelSelections":{"old":["m"]},"desktopProviderNames":{"old":"Old","new":"New"},"desktopLegacyProviderAliases":{"legacy":"old","new":"removed"}});
        rename(&mut config, "old", "new").unwrap();
        assert_eq!(config["providers"]["new"]["custom"], 1);
        assert_eq!(config["desktopModelSelections"]["new"], json!(["m"]));
        assert!(config["desktopModelSelections"].get("old").is_none());
        assert_eq!(config["desktopProviderNames"], json!({}));
        assert_eq!(
            config["desktopLegacyProviderAliases"],
            json!({"legacy":"new"})
        );
        assert_eq!(config["unknown"], true);
    }
    #[test]
    fn auth_contexts_keep_other_overrides_and_reject_unsafe_numbers() {
        let mut state = Models::default();
        state.config = json!({"providers":{"a":{"modelOverrides":{"m":{"contextWindow":20,"maxTokens":4,"headers":{"x":"y"}}}}}});
        let key = serde_json::to_string(&["a", "m"]).unwrap();
        state.contexts.insert(key.clone(), TextEdit::new(""));
        let result = state.auth_config().unwrap();
        assert!(
            result["providers"]["a"]["modelOverrides"]["m"]
                .get("contextWindow")
                .is_none()
        );
        assert_eq!(
            result["providers"]["a"]["modelOverrides"]["m"]["maxTokens"],
            4
        );
        state
            .contexts
            .get_mut(&key)
            .unwrap()
            .replace_text("9007199254740992");
        assert!(state.auth_config().is_err());
        state.contexts.get_mut(&key).unwrap().replace_text("10");
        assert_eq!(
            state.auth_config().unwrap()["providers"]["a"]["modelOverrides"]["m"]["contextWindow"],
            10
        );
    }
}
