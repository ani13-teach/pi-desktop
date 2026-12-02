use crate::{
    bridge::encode_path,
    i18n::t as tr,
    settings::Section,
    state::{AppState, Event},
};
use rune::{El, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Select, TextInput};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::OnceLock};
fn schema() -> &'static Value {
    static VALUE: OnceLock<Value> = OnceLock::new();
    VALUE.get_or_init(|| {
        serde_json::from_str(include_str!("../resources/agent-runtime.json")).unwrap()
    })
}
fn fields() -> impl Iterator<Item = &'static Value> {
    schema()["fields"].as_array().unwrap().iter()
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
fn input_value(value: &Value) -> String {
    value.as_str().map(str::to_owned).unwrap_or_else(|| {
        if value.is_null() {
            String::new()
        } else {
            value.to_string()
        }
    })
}
#[derive(Default)]
pub struct Runtime {
    pub open: bool,
    pub project: bool,
    pub loading: bool,
    pub data: Value,
    pub inputs: HashMap<String, TextEdit>,
    pub select: Option<String>,
    pub error: String,
    pub saved: bool,
    request: u64,
}
pub struct Done {
    settings: u64,
    request: u64,
    scope: String,
    cwd: String,
    saving: bool,
    result: Result<Value, String>,
    profiles: Option<Result<Value, String>>,
}
impl Runtime {
    pub fn close(&mut self) {
        self.open = false;
        self.request += 1;
        self.loading = false;
        self.select = None;
    }
    fn scope(&self) -> &'static str {
        if self.project { "project" } else { "global" }
    }
    fn loaded(&mut self, data: Value) {
        self.inputs = fields()
            .map(|field| {
                let key = string(field, "key");
                (key.into(), TextEdit::new(input_value(&data["values"][key])))
            })
            .collect();
        self.data = data;
        self.error.clear();
        self.select = None;
    }
    fn inherited<'a>(&'a self, key: &str) -> (&'a Value, &'static str) {
        if self.project && !self.data["global"][key].is_null() {
            return (&self.data["global"][key], "global");
        }
        if key == "maxConcurrent" && !self.data["legacyMaxConcurrent"].is_null() {
            return (&self.data["legacyMaxConcurrent"], "legacy");
        }
        (&schema()["defaults"][key], "default")
    }
    fn patch(&self) -> (Value, HashMap<String, &'static str>) {
        let mut patch = json!({});
        let mut errors = HashMap::new();
        for field in fields() {
            let key = string(field, "key");
            let Some(input) = self.inputs.get(key) else {
                continue;
            };
            let raw = &input.text;
            let local = &self.data["values"][key];
            if raw.is_empty() {
                if !local.is_null() {
                    patch[key] = Value::Null;
                }
                continue;
            }
            let value = match string(field, "type") {
                "number" => match raw.trim().parse::<i64>() {
                    Ok(value)
                        if value.unsigned_abs() <= 9_007_199_254_740_991
                            && field["min"].as_i64().is_none_or(|min| value >= min)
                            && field["max"].as_i64().is_none_or(|max| value <= max) =>
                    {
                        Some(Value::from(value))
                    }
                    _ => {
                        errors.insert(key.into(), "number");
                        None
                    }
                },
                "boolean" => match raw.as_str() {
                    "true" => Some(true.into()),
                    "false" => Some(false.into()),
                    _ => {
                        errors.insert(key.into(), "boolean");
                        None
                    }
                },
                "select" => {
                    if field["options"]
                        .as_array()
                        .is_some_and(|options| options.iter().any(|value| value == raw))
                    {
                        Some(raw.clone().into())
                    } else {
                        errors.insert(key.into(), "select");
                        None
                    }
                }
                _ => {
                    if raw.trim().is_empty() {
                        errors.insert(key.into(), "text");
                        None
                    } else {
                        Some(raw.trim().into())
                    }
                }
            };
            if let Some(value) = value {
                if &value != local {
                    patch[key] = value;
                }
            }
        }
        (patch, errors)
    }
}
impl AppState {
    pub fn agent_runtime_open(&mut self) {
        if self.agents.runtime.open {
            return;
        }
        if self.settings.busy {
            return;
        }
        self.picker.target = None;
        self.agents.runtime.open = true;
        self.agents.runtime.project = false;
        self.agent_runtime_request(false);
    }
    pub fn agent_runtime_scope(&mut self, project: bool) {
        if self.agents.runtime.project == project {
            self.agents.runtime.select = None;
            return;
        }
        if self.settings.busy {
            return;
        }
        self.agents.runtime.project = project;
        self.agent_runtime_request(false);
    }
    pub fn agent_runtime_request(&mut self, saving: bool) {
        if self.settings.section != Section::Agents
            || !self.settings_open
            || self.settings.busy
            || !self.agents.runtime.open
            || self.client.is_none()
        {
            return;
        }
        let runtime = &mut self.agents.runtime;
        let scope = runtime.scope().to_owned();
        let patch = if saving {
            let (patch, errors) = runtime.patch();
            if runtime.loading
                || !runtime.data.is_object()
                || !errors.is_empty()
                || patch.as_object().unwrap().is_empty()
            {
                return;
            }
            self.settings.busy = true;
            patch
        } else {
            runtime.data = Value::Null;
            runtime.inputs.clear();
            runtime.loading = true;
            Value::Null
        };
        runtime.error.clear();
        runtime.saved = false;
        runtime.select = None;
        runtime.request += 1;
        let request = runtime.request;
        let settings = self.settings.request;
        let cwd = self.cwd.text.clone();
        self.worker(move |client, emitter| {
            let result = if saving {
                client.http_method(
                    "PUT",
                    "/api/subagents/runtime-settings",
                    Some(json!({"cwd":cwd,"scope":scope,"patch":patch})),
                )
            } else {
                client.http(
                    &format!(
                        "/api/subagents/runtime-settings?cwd={}&scope={scope}",
                        encode_path(&cwd)
                    ),
                    None,
                )
            };
            let profiles = if saving && result.is_ok() {
                Some(client.http(
                    &format!("/api/subagents/profiles?cwd={}", encode_path(&cwd)),
                    None,
                ))
            } else {
                None
            };
            emitter.send(Event::AgentRuntime(Done {
                settings,
                request,
                scope,
                cwd,
                saving,
                result,
                profiles,
            }));
        });
    }
    pub fn agent_runtime_done(&mut self, event: Done) {
        if event.settings != self.settings.request
            || self.settings.section != Section::Agents
            || !self.settings_open
            || !self.agents.runtime.open
            || event.request != self.agents.runtime.request
            || event.cwd != self.cwd.text
            || event.scope != self.agents.runtime.scope()
        {
            return;
        }
        if event.saving {
            self.settings.busy = false;
        }
        self.agents.runtime.loading = false;
        match event.result {
            Err(error) => self.agents.runtime.error = error,
            Ok(value) => {
                if value["scope"] != event.scope {
                    self.agents.runtime.error = "Unexpected runtime settings scope".into();
                    return;
                }
                self.agents.runtime.loaded(value);
                self.agents.runtime.saved = event.saving;
                if event.saving {
                    self.agents.reload = !self.selected.is_empty();
                }
                if let Some(profiles) = event.profiles {
                    match profiles {
                        Ok(profiles) => {
                            self.agents.loaded(&self.cwd.text, &profiles, None);
                            self.settings.value = profiles;
                        }
                        Err(error) => {
                            self.agents.ready = false;
                            self.agents.error = error;
                        }
                    }
                }
            }
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn small(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.small).color(k.c.text_muted).wrap()
}
fn display(value: &Value) -> String {
    match value.as_bool() {
        Some(true) => tr("agents.runtime.enabled"),
        Some(false) => tr("agents.runtime.disabled"),
        None => input_value(value),
    }
}
fn button(key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    Button::new(tr(key))
        .on_press(action)
        .build(k)
        .h(40.0)
        .px(12.0)
}
fn field(s: &AppState, k: &Kit, field: &Value, layers: &mut Vec<El>) -> El {
    let state = &s.agents.runtime;
    let key = string(field, "key").to_owned();
    let name = tr(&format!("agents.runtime.field.{key}"));
    let input = &state.inputs[&key];
    let inherited = state.inherited(&key);
    let local = !input.text.is_empty();
    let source = if local { state.scope() } else { inherited.1 };
    let effective = if local {
        display(&Value::from(input.text.clone()))
    } else {
        display(inherited.0)
    };
    let disabled = s.settings.busy || state.loading;
    let mut result = col()
        .w_full()
        .pt(20.0)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .gap(8.0)
        .child(label(name.clone(), k));
    if ["boolean", "select"].contains(&string(field, "type")) {
        let mut options = vec![("".to_owned(), tr("agents.runtime.inherit"))];
        if field["type"] == "boolean" {
            options.extend([
                ("true".into(), tr("agents.runtime.enabled")),
                ("false".into(), tr("agents.runtime.disabled")),
            ]);
        } else {
            options.extend(
                field["options"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(|value| (value.into(), tr(&format!("agents.runtime.option.{value}")))),
            );
        }
        let labels: Vec<_> = options.iter().map(|(_, label)| label.clone()).collect();
        let current = options
            .iter()
            .find(|(value, _)| value == &input.text)
            .map(|(_, label)| label.as_str());
        let toggle = key.clone();
        let choose = key.clone();
        result = result.child(
            Select::new(format!("agent-runtime-{}-{key}", state.scope()), &labels)
                .appearance(rune_kit::SelectAppearance::Field)
                .fill()
                .label(name.clone())
                .current(current)
                .open(state.select.as_deref() == Some(&key))
                .disabled(disabled)
                .on_toggle(move |s: &mut AppState| {
                    s.agents.runtime.select = if s.agents.runtime.select.as_deref() == Some(&toggle)
                    {
                        None
                    } else {
                        Some(toggle.clone())
                    };
                })
                .on_close(|s: &mut AppState| s.agents.runtime.select = None)
                .on_choose(move |s: &mut AppState, value, _| {
                    if let Some((value, _)) = options.iter().find(|(_, label)| label == value) {
                        s.agents
                            .runtime
                            .inputs
                            .get_mut(&choose)
                            .unwrap()
                            .replace_text(value.clone());
                        s.agents.runtime.saved = false;
                        s.agents.runtime.error.clear();
                    }
                    s.agents.runtime.select = None;
                })
                .build(k, layers)
                .w_full()
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .h(40.0),
        );
    } else {
        let edit = key.clone();
        result = result.child(
            row()
                .w_full()
                .h(40.0)
                .px(12.0)
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.bg_base)
                .child(
                    TextInput::new(input)
                        .width(None)
                        .height(40.0)
                        .plain()
                        .text_style(k.ty.ui)
                        .label(name.clone())
                        .placeholder(display(inherited.0))
                        .on_edit(move |s: &mut AppState| {
                            s.agents.runtime.saved = false;
                            s.agents.runtime.error.clear();
                            s.agents.runtime.inputs.get_mut(&edit).unwrap()
                        })
                        .build(k)
                        .w_full()
                        .disabled(disabled)
                        .key(format!("agent-runtime-field-{key}")),
                ),
        );
    }
    let reset = key.clone();
    result = result
        .child(
            row()
                .w_full()
                .center_y()
                .gap(8.0)
                .child(
                    small(
                        tr("agents.runtime.source")
                            .replace("{source}", &tr(&format!("agents.runtime.source.{source}")))
                            + " · "
                            + &tr("agents.runtime.value").replace("{value}", &effective),
                        k,
                    )
                    .grow(1.0)
                    .min_w(0.0),
                )
                .child(
                    button(
                        "agents.runtime.restoreInheritance",
                        move |s| {
                            s.agents
                                .runtime
                                .inputs
                                .get_mut(&reset)
                                .unwrap()
                                .replace_text("");
                            s.agents.runtime.error.clear();
                            s.agents.runtime.saved = false;
                        },
                        k,
                    )
                    .disabled(disabled || !local)
                    .key(format!("agent-runtime-inherit-{key}")),
                ),
        )
        .child(small(tr(&format!("agents.runtime.hint.{key}")), k));
    if !state.project && !state.data["project"][&key].is_null() {
        result = result.child(small(
            tr("agents.runtime.projectOverride")
                .replace("{value}", &display(&state.data["effective"][&key])),
            k,
        ));
    }
    if let Some(error) = state.patch().1.get(&key) {
        result = result.child(
            small(
                tr(&format!("agents.runtime.validation.{error}"))
                    .replace("{min}", &input_value(&field["min"]))
                    .replace("{max}", &input_value(&field["max"])),
                k,
            )
            .color(k.c.danger.fg),
        );
    }
    result
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let state = &s.agents.runtime;
    let scopes = vec![
        tr("agents.runtime.scope.global"),
        tr("agents.runtime.scope.project"),
    ];
    let selected = scopes[usize::from(state.project)].clone();
    let choices = scopes.clone();
    let scope = Select::new("agent-runtime-scope", &scopes)
        .appearance(rune_kit::SelectAppearance::Field)
        .fill()
        .label(tr("agents.runtime.scope"))
        .current(Some(&selected))
        .open(state.select.as_deref() == Some("scope"))
        .disabled(s.settings.busy)
        .on_toggle(|s: &mut AppState| {
            s.agents.runtime.select = if s.agents.runtime.select.as_deref() == Some("scope") {
                None
            } else {
                Some("scope".into())
            }
        })
        .on_close(|s: &mut AppState| s.agents.runtime.select = None)
        .on_choose(move |s: &mut AppState, value, _| s.agent_runtime_scope(value == choices[1]))
        .build(k, layers)
        .w_full()
        .max_w(320.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .h(40.0);
    let mut body = col()
        .w_full()
        .gap(18.0)
        .child(
            label(tr("agents.runtime.title"), k).font(rune::TextStyle::new(22.0, 600.0).lh(30.8)),
        )
        .child(small(tr("agents.runtime.description"), k))
        .child(label(tr("agents.runtime.scope"), k))
        .child(scope)
        .child(small(tr("agents.runtime.precedence"), k));
    if state.loading {
        body = body.child(label(tr("agents.runtime.loading"), k));
    } else if state.data.is_object() {
        body = body.child(
            small(
                format!(
                    "{} {}",
                    tr("agents.runtime.filePath"),
                    string(&state.data, "filePath")
                ),
                k,
            )
            .selectable(true),
        );
        let all: Vec<_> = fields().collect();
        let margin = if s.workspace.viewport[0] <= 900.0 {
            16.0
        } else {
            24.0
        };
        let columns = if s.workspace.viewport[0] - margin * 2.0 - 248.0 <= 600.0 {
            1
        } else {
            2
        };
        for chunk in all.chunks(columns) {
            let mut line = row().w_full().gap(20.0);
            for item in chunk {
                line = line.child(field(s, k, item, layers).grow(1.0).min_w(0.0));
            }
            body = body.child(line);
        }
    }
    if !state.error.is_empty() {
        body = body.child(
            label(
                tr("agents.runtime.readFailed").replace("{error}", &state.error),
                k,
            )
            .color(k.c.danger.fg),
        );
        if !state.data.is_object() {
            body = body.child(
                button(
                    "agents.runtime.retry",
                    |s| s.agent_runtime_request(false),
                    k,
                )
                .key("agent-runtime-retry"),
            );
        }
    }
    body
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let state = &s.agents.runtime;
    let (patch, errors) = state.patch();
    row()
        .w_full()
        .min_h(72.0)
        .px(24.0)
        .py(12.0)
        .gap(12.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .fill(k.c.bg_base)
        .child(
            small(
                tr(if state.saved {
                    "agents.runtime.saved"
                } else {
                    "agents.runtime.reloadHint"
                }),
                k,
            )
            .grow(1.0)
            .min_w(0.0),
        )
        .child(
            Button::new(tr(if s.settings.busy {
                "agents.runtime.saving"
            } else {
                "agents.runtime.save"
            }))
            .variant(ButtonVariant::Submit)
            .on_press(|s: &mut AppState| s.agent_runtime_request(true))
            .disabled(
                s.settings.busy
                    || state.loading
                    || !state.data.is_object()
                    || !errors.is_empty()
                    || patch.as_object().unwrap().is_empty(),
            )
            .build(k)
            .h(40.0)
            .key("agent-runtime-save"),
        )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_runtime_result_keeps_new_scope_and_busy_state() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = Section::Agents;
        state.settings.request = 8;
        state.settings.busy = true;
        state.agents.runtime.open = true;
        state.agents.runtime.project = true;
        state.agents.runtime.request = 3;
        state
            .agents
            .runtime
            .inputs
            .insert("maxConcurrent".into(), TextEdit::new("31"));
        state.agent_runtime_open();
        state.agent_runtime_scope(true);
        assert_eq!(state.agents.runtime.inputs["maxConcurrent"].text, "31");
        for (settings, request, scope, cwd) in [
            (7, 3, "project", state.cwd.text.clone()),
            (8, 2, "project", state.cwd.text.clone()),
            (8, 3, "global", state.cwd.text.clone()),
            (8, 3, "project", "other-project".into()),
        ] {
            state.agent_runtime_done(Done {
                settings,
                request,
                scope: scope.into(),
                cwd,
                saving: true,
                result: Ok(json!({"scope":scope,"values":{}})),
                profiles: None,
            });
            assert!(state.settings.busy);
            assert_eq!(state.agents.runtime.inputs["maxConcurrent"].text, "31");
        }
        state.agent_runtime_done(Done {
            settings: 8,
            request: 3,
            scope: "project".into(),
            cwd: state.cwd.text.clone(),
            saving: true,
            result: Err("saved failed".into()),
            profiles: None,
        });
        assert!(!state.settings.busy);
        assert_eq!(state.agents.runtime.inputs["maxConcurrent"].text, "31");
        assert_eq!(state.agents.runtime.error, "saved failed");
    }
    #[test]
    fn patch_only_changes_overrides_and_preserves_inheritance() {
        let mut state = Runtime::default();
        state.loaded(json!({"scope":"global","values":{"maxConcurrent":10,"scopeModels":true},"global":{},"project":{}}));
        assert_eq!(state.patch().0, json!({}));
        state
            .inputs
            .get_mut("maxConcurrent")
            .unwrap()
            .replace_text("+010");
        assert_eq!(state.patch().0, json!({}));
        state
            .inputs
            .get_mut("scopeModels")
            .unwrap()
            .replace_text("");
        assert_eq!(state.patch().0, json!({"scopeModels":null}));
        state
            .inputs
            .get_mut("maxConcurrent")
            .unwrap()
            .replace_text("0");
        assert_eq!(state.patch().1.get("maxConcurrent"), Some(&"number"));
        state
            .inputs
            .get_mut("maxConcurrent")
            .unwrap()
            .replace_text("11");
        assert_eq!(state.patch().0["maxConcurrent"], 11);
    }
    #[test]
    fn inherited_values_recompute_from_project_global_legacy_and_defaults() {
        let mut state = Runtime::default();
        state.project = true;
        state.loaded(json!({"values":{"maxConcurrent":20},"global":{"maxConcurrent":30},"legacyMaxConcurrent":40}));
        assert_eq!(*state.inherited("maxConcurrent").0, 30);
        state.data["global"] = json!({});
        assert_eq!(*state.inherited("maxConcurrent").0, 40);
        state
            .data
            .as_object_mut()
            .unwrap()
            .remove("legacyMaxConcurrent");
        assert_eq!(*state.inherited("maxConcurrent").0, 10);
        assert_eq!(fields().count(), 17);
    }
}
