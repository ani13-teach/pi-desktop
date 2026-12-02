use crate::{
    bridge::encode_path,
    i18n::t as tr,
    models_config::{provider_id, selected, selected_mut},
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, TextInput};
use serde_json::{Value, json};
use std::collections::HashSet;
#[derive(Default)]
pub struct Diagnostics {
    pub epoch: u64,
    pub pending: Option<&'static str>,
    pub data: Value,
    pub error: String,
    pub operation: &'static str,
    pub query: TextEdit,
    pub selected: HashSet<String>,
    pub undo: Option<Value>,
}
pub struct Done {
    pub epoch: u64,
    pub request: u64,
    pub operation: &'static str,
    pub result: Result<Value, String>,
}
impl Diagnostics {
    pub fn reset(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.pending = None;
        self.data = Value::Null;
        self.error.clear();
        self.operation = "";
        self.query = TextEdit::default();
        self.selected.clear();
        self.undo = None;
    }
}
pub fn fill(model: &Value, preset: &Value) -> (Value, usize) {
    let mut value = model.clone();
    let mut count = 0;
    if model["name"]
        .as_str()
        .is_none_or(|name| name.trim().is_empty())
        && preset["name"].as_str().is_some_and(|name| !name.is_empty())
    {
        value["name"] = preset["name"].clone();
        count += 1;
    }
    if model.get("reasoning").is_none() && preset["reasoning"] == true {
        value["reasoning"] = true.into();
        count += 1;
    }
    if model["input"].as_array().is_none_or(Vec::is_empty)
        && preset["input"]
            .as_array()
            .is_some_and(|input| !input.is_empty())
    {
        value["input"] = preset["input"].clone();
        count += 1;
    }
    for key in ["contextWindow", "maxTokens"] {
        if model.get(key).is_none() && !preset[key].is_null() {
            value[key] = preset[key].clone();
            count += 1;
        }
    }
    let mut cost = model["cost"].as_object().cloned().unwrap_or_default();
    let mut added = 0;
    for key in ["input", "output", "cacheRead", "cacheWrite"] {
        if !cost.contains_key(key) && !preset["cost"][key].is_null() {
            cost.insert(key.into(), preset["cost"][key].clone());
            added += 1;
        }
    }
    if added > 0
        && ["input", "output", "cacheRead", "cacheWrite"]
            .iter()
            .all(|key| {
                cost.get(*key).is_none_or(|value| {
                    value
                        .as_f64()
                        .is_some_and(|number| number.is_finite() && number >= 0.0)
                })
            })
    {
        for key in ["input", "output", "cacheRead", "cacheWrite"] {
            cost.entry(key).or_insert(json!(0));
        }
        value["cost"] = cost.into();
        count += added;
    }
    (value, count)
}
impl AppState {
    pub fn model_diagnostic(&mut self, operation: &'static str) {
        if self.settings.busy
            || !self.models_config.ready
            || self.models_config.diagnostic.pending.is_some()
        {
            return;
        }
        if let Err(error) = self.models_config.flush() {
            self.models_config.error = error;
            return;
        }
        let selection = self.models_config.selection.clone();
        let provider_name = provider_id(&selection).to_owned();
        if provider_name.is_empty() {
            return;
        }
        let provider = self.models_config.config["providers"][&provider_name].clone();
        let model = selected(&self.models_config.config, &selection)
            .cloned()
            .unwrap_or(Value::Null);
        let (method, url, body) = match operation {
            "discover" => {
                if provider["baseUrl"]
                    .as_str()
                    .is_none_or(|url| url.trim().is_empty())
                {
                    return;
                }
                let mut source = provider.clone();
                source.as_object_mut().unwrap().remove("models");
                (
                    "POST",
                    "/api/models-config/discover".into(),
                    Some(json!({"providerName":provider_name,"provider":source})),
                )
            }
            "test" => {
                if model["id"].as_str().is_none_or(|id| id.trim().is_empty()) {
                    return;
                }
                (
                    "POST",
                    "/api/models-config/test".into(),
                    Some(json!({"providerName":provider_name,"provider":provider,"model":model})),
                )
            }
            "catalog" => {
                let id = model["id"].as_str().unwrap_or("").trim();
                if id.is_empty() {
                    return;
                }
                (
                    "GET",
                    format!(
                        "/api/models-config/catalog?q={}&provider={}&limit=50&baseUrl={}",
                        encode_path(id),
                        encode_path(&provider_name),
                        encode_path(provider["baseUrl"].as_str().unwrap_or("").trim())
                    ),
                    None,
                )
            }
            _ => return,
        };
        self.models_config.diagnostic.epoch = self.models_config.diagnostic.epoch.wrapping_add(1);
        let epoch = self.models_config.diagnostic.epoch;
        let request = self.settings.request;
        self.models_config.diagnostic.pending = Some(operation);
        self.models_config.diagnostic.operation = operation;
        self.models_config.diagnostic.error.clear();
        self.models_config.diagnostic.selected.clear();
        let locale=self.preferences.locale.clone();
        self.worker(move |client, emitter| {
            let localize=|message:&str| client.call("native.user-message",json!({"locale":locale,"message":message})).ok().and_then(|value|value.as_str().map(str::to_owned)).unwrap_or_else(||crate::i18n::translate(&locale,"message.operationFailed"));
            let result=client.http_method(method,&url,body);
            let result=if operation=="discover" {result.map_err(|error|localize(&error))}else if operation=="test" {
                let mut value=result.unwrap_or_else(|error|json!({"ok":false,"error":error}));
                let mut display=value.clone();display["phase"]=if value["ok"]==true{"success"}else{"error"}.into();display["message"]=value["error"].as_str().unwrap_or("").into();
                if let Some(fields)=display.as_object_mut(){fields.retain(|_,value|!value.is_null());}
                if let Ok(summary)=client.call("native.model-test-ui",json!({"locale":locale,"state":display})){value["displaySummary"]=summary;}
                Ok(value)
            }else{result.map(|mut value|{
                let request=json!({"locale":locale,"recommendation":value["recommendation"],"appliedCount":1,"providerName":provider_name,"countTemplate":true});
                if let Ok(summary)=client.call("native.model-catalog-ui",request.clone()){value["filledSummary"]=summary;}
                let mut empty=request;empty["appliedCount"]=0.into();if let Ok(summary)=client.call("native.model-catalog-ui",empty){value["emptySummary"]=summary;}
                value
            })};
            emitter.send(Event::ModelDiagnostic(Done {epoch,request,operation,result}))
        });
    }
    pub fn model_diagnostic_done(&mut self, event: Done) {
        if event.epoch != self.models_config.diagnostic.epoch
            || event.request != self.settings.request
            || !self.settings_open
            || self.settings.section != crate::settings::Section::Models
        {
            return;
        }
        self.models_config.diagnostic.pending = None;
        match event.result {
            Err(error) => self.models_config.diagnostic.error = error,
            Ok(mut value) => {
                if event.operation == "test" && value["ok"] != true {
                    self.models_config.diagnostic.error = value["error"]
                        .as_str()
                        .unwrap_or("Connection test failed")
                        .into();
                }
                if event.operation == "catalog" {
                    if !value["recommendation"]["preset"].is_object() {
                        self.models_config.diagnostic.error = tr("models.catalogNoMatch");
                        return;
                    }
                    let selection = self.models_config.selection.clone();
                    if let Some(model) = selected_mut(&mut self.models_config.config, &selection) {
                        let previous = model.clone();
                        let (next, applied) = fill(&previous, &value["recommendation"]["preset"]);
                        if applied > 0 {
                            self.models_config.diagnostic.undo = Some(previous);
                            *model = next;
                        }
                        value["appliedCount"] = applied.into();
                        self.models_config.refresh_fields();
                    }
                }
                self.models_config.diagnostic.data = value;
            }
        }
    }
    pub fn model_catalog_undo(&mut self) {
        if self.settings.busy {
            return;
        }
        if let Some(previous) = self.models_config.diagnostic.undo.take() {
            if let Some(model) = selected_mut(
                &mut self.models_config.config,
                &self.models_config.selection,
            ) {
                *model = previous;
                self.models_config.refresh_fields();
            }
            self.models_config.diagnostic.data = Value::Null;
            self.models_config.diagnostic.operation = "";
        }
    }
    pub fn model_discovery_toggle(&mut self, id: String) {
        if !self.models_config.diagnostic.selected.remove(&id) {
            self.models_config.diagnostic.selected.insert(id);
        }
    }
    pub fn model_discovery_all(&mut self) {
        let provider =
            &self.models_config.config["providers"][provider_id(&self.models_config.selection)];
        let existing = provider["models"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|model| model["id"].as_str())
            .collect::<HashSet<_>>();
        let shown = self.models_config.diagnostic.data["models"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|model| {
                matches_query(model, &self.models_config.diagnostic.query.text)
                    && !existing.contains(model["id"].as_str().unwrap_or(""))
            })
            .take(300)
            .filter_map(|model| model["id"].as_str())
            .map(str::to_owned)
            .collect::<Vec<_>>();
        let all = shown
            .iter()
            .all(|id| self.models_config.diagnostic.selected.contains(id));
        for id in shown {
            if all {
                self.models_config.diagnostic.selected.remove(&id);
            } else {
                self.models_config.diagnostic.selected.insert(id);
            }
        }
    }
    pub fn model_discovery_add(&mut self) {
        if self.settings.busy {
            return;
        }
        let provider = provider_id(&self.models_config.selection).to_owned();
        let Some(models) =
            self.models_config.config["providers"][&provider]["models"].as_array_mut()
        else {
            return;
        };
        for model in self.models_config.diagnostic.data["models"]
            .as_array()
            .into_iter()
            .flatten()
        {
            if self
                .models_config
                .diagnostic
                .selected
                .contains(model["id"].as_str().unwrap_or(""))
                && !models.iter().any(|existing| existing["id"] == model["id"])
            {
                let mut next = json!({"id":model["id"]});
                if !model["name"].is_null() {
                    next["name"] = model["name"].clone();
                }
                models.push(next);
            }
        }
        self.models_config.diagnostic.selected.clear();
    }
}
fn matches_query(value: &Value, query: &str) -> bool {
    let query = query.trim().to_lowercase();
    query.is_empty()
        || format!(
            "{} {}",
            value["id"].as_str().unwrap_or(""),
            value["name"].as_str().unwrap_or("")
        )
        .to_lowercase()
        .contains(&query)
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn button(key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    let title = tr(key);
    let shown = title.clone();let color=k.c.text_muted;
    Button::new(title)
        .label_with(move |_, _ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(color)
        })
        .variant(ButtonVariant::Outline)
        .on_press(action)
        .build(k)
        .h(40.0)
        .px(12.0)
}
pub fn test_button(s: &AppState, k: &Kit) -> El {
    let state = &s.models_config.diagnostic;
    let success = state.operation == "test" && state.error.is_empty() && state.data["ok"] == true;
    let mut body = row().gap(8.0).center_y().min_w(0.0).max_w(420.0).flex_wrap();
    if state.operation == "test" {
        let pending=state.pending==Some("test");
        let summary=if pending {tr("i18n.testingModel")}else{state.data["displaySummary"].as_str().map(str::to_owned).unwrap_or_else(||if !state.error.is_empty(){format!("{} · {}",tr("i18n.failed"),state.error)}else{tr("i18n.connected")})};
        let (background,border)=if pending{("#e5e7eb","#d1d5db")}else if success{("#dcfce7","#bbf7d0")}else{("#fee2e2","#fecaca")};
        body=body.child(row().px(8.0).min_h(40.0).max_w(260.0).min_w(0.0).center_y().help(summary.clone())
            .child(text(&summary).font(rune::TextStyle::new(14.0,400.0).lh(22.4))
                .color(rune::color::hex("#111827").unwrap()).max_w(244.0).min_w(0.0).truncate())
            .fill(rune::color::hex(background).unwrap()).border(1.0,rune::color::hex(border).unwrap()).radius(8.0).key("models-test-summary"));
    }
    body.child(
        button(
            if state.pending == Some("test") {
                "i18n.checking"
            } else if success {
                "common.ok"
            } else {
                "i18n.test"
            },
            move |s| {
                if success {
                    s.models_config.diagnostic.reset();
                } else {
                    s.model_diagnostic("test");
                }
            },
            k,
        )
        .disabled(
            s.settings.busy
                || state.pending.is_some()
                || s.models_config
                    .fields
                    .get("id")
                    .is_none_or(|field| field.text.trim().is_empty()),
        )
        .key("models-test"),
    )
}
pub fn catalog(s: &AppState, k: &Kit) -> El {
    let state = &s.models_config.diagnostic;
    let mut body = col().w_full().gap(8.0).child(
        row()
            .w_full()
            .gap(12.0)
            .center_y().justify_between().flex_wrap()
            .child(
                button(
                    if state.pending == Some("catalog") {
                        "models.catalogFilling"
                    } else {
                        "models.catalogFill"
                    },
                    |s| s.model_diagnostic("catalog"),
                    k,
                )
                .disabled(
                    s.settings.busy
                        || state.pending.is_some()
                        || s.models_config
                            .fields
                            .get("id")
                            .is_none_or(|field| field.text.trim().is_empty()),
                )
                .fill(k.c.layer_01).color(k.c.text_muted).px(10.0)
                .key("models-catalog-fill"),
            )
            .child(
                Button::new(tr("models.catalogSource"))
                    .label_with({let value=tr("models.catalogSource");let color=k.c.text_muted;move|_,_|text(value).font(rune::TextStyle::new(14.0,400.0)).color(color)})
                    .variant(ButtonVariant::Ghost)
                    .on_press_tx(|_: &mut AppState, tx| {
                        let _ = tx.open_url("https://github.com/anomalyco/models.dev");
                    })
                    .build(k).color(k.c.text_muted),
            ),
    ).py(2.0);
    if state.operation == "catalog" {
        let mut status=row().w_full().gap(8.0).center_y().justify_between();
        if !state.error.is_empty() {
            status=status.child(label(&state.error,k).color(rune::color::hex("#ef4444").unwrap()).min_w(0.0).grow(1.0).truncate().help(state.error.clone()));
        } else if !state.data.is_null() {
            let applied=state.data["appliedCount"].as_u64().unwrap_or(0);
            let summary=state.data[if applied>0{"filledSummary"}else{"emptySummary"}].as_str().map(|value|value.replace("{count}",&applied.to_string())).unwrap_or_else(||tr("models.catalogFilled").replace("{count}",&applied.to_string()));
            status=status.child(label(&summary,k).min_w(0.0).grow(1.0).truncate().help(summary).color(if state.data["recommendation"]["price"]["status"]=="unreliable"{rune::color::hex("#d97706").unwrap()}else{k.c.text_muted}));
        }
        if state.undo.is_some() {
            status = status.child(
                Button::new(tr("models.catalogUndo")).variant(ButtonVariant::Ghost)
                    .label_with({let shown=tr("models.catalogUndo");let color=k.c.text_accent;move|_,_|text(shown).font(rune::TextStyle::new(14.0,400.0)).color(color)})
                    .on_press(AppState::model_catalog_undo).build(k).px(2.0).min_h(38.0)
                    .disabled(s.settings.busy)
                    .key("models-catalog-undo"),
            );
        }
        if !state.error.is_empty() || !state.data.is_null(){body=body.child(status);}
    }
    body
}
pub fn discovery(s: &AppState, k: &Kit) -> El {
    let state = &s.models_config.diagnostic;
    let mut body = col().w_full().gap(12.0);
    if state.operation != "discover" || state.data["models"].as_array().is_none() {
        body = body.child(
            button(
                if state.pending == Some("discover") {
                    "models.discoveryFetching"
                } else {
                    "models.discoveryFetch"
                },
                |s| s.model_diagnostic("discover"),
                k,
            )
            .disabled(
                s.settings.busy
                    || state.pending.is_some()
                    || s.models_config
                        .fields
                        .get("baseUrl")
                        .is_none_or(|field| field.text.trim().is_empty()),
            )
            .key("models-discover"),
        );
        if state.operation == "discover" && !state.error.is_empty() {
            body = body.child(label(&state.error, k).color(k.c.danger.fg));
        }
        return body;
    }
    let provider = &s.models_config.config["providers"][provider_id(&s.models_config.selection)];
    let existing = provider["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|model| model["id"].as_str())
        .collect::<HashSet<_>>();
    body = body.child(
        TextInput::new(&state.query)
            .width(None)
            .height(40.0)
            .plain()
            .label(tr("models.discoveryFilter"))
            .placeholder(tr("models.discoveryFilter"))
            .on_edit(|s: &mut AppState| &mut s.models_config.diagnostic.query)
            .build(k)
            .w_full()
            .radius(8.0)
            .border(1.0, k.c.border_weak)
            .key("models-discovery-filter"),
    );
    let shown = state.data["models"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|model| matches_query(model, &state.query.text))
        .take(300)
        .collect::<Vec<_>>();
    let mut list = col().w_full().child(
        button(
            "models.discoverySelectShown",
            AppState::model_discovery_all,
            k,
        )
        .disabled(
            s.settings.busy
                || shown
                    .iter()
                    .all(|model| existing.contains(model["id"].as_str().unwrap_or(""))),
        )
        .key("models-discovery-all"),
    );
    for model in shown {
        let id = model["id"].as_str().unwrap_or("");
        let target = id.to_owned();
        let added = existing.contains(id);
        let enabled = added || state.selected.contains(id);
        list = list.child(
            row()
                .w_full()
                .gap(8.0)
                .padding(8.0)
                .min_h(40.0)
                .center_y()
                .hit()
                .focusable(true)
                .role("checkbox")
                .checked(enabled)
                .label(model["name"].as_str().unwrap_or(id))
                .disabled(s.settings.busy || added)
                .on_press(move |s: &mut AppState| s.model_discovery_toggle(target.clone()))
                .child(label(if enabled { "☑" } else { "☐" }, k))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .child(label(model["name"].as_str().unwrap_or(id), k))
                        .child(label(id, k).font(k.ty.small).color(k.c.text_muted)),
                )
                .key(format!("models-discovered-{id}")),
        );
    }
    body.child(
        list.w_full()
            .max_h(260.0)
            .scroll(ScrollSpec::default())
            .border(1.0, k.c.border_weak)
            .radius(8.0)
            .key("models-discovery-list"),
    )
    .child(
        button(
            "models.discoveryAddSelected",
            AppState::model_discovery_add,
            k,
        )
        .disabled(s.settings.busy || state.selected.is_empty())
        .key("models-discovery-add"),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_diagnostics_do_not_modify_a_different_provider_or_pending_save() {
        let mut s = AppState::new();
        s.settings_open = true;
        s.settings.section = crate::settings::Section::Models;
        s.settings.request = 12;
        s.models_config.diagnostic.epoch = 20;
        s.models_config.diagnostic.pending = Some("test");
        s.model_diagnostic_done(Done {
            epoch: 19,
            request: 12,
            operation: "test",
            result: Ok(json!({"ok":true})),
        });
        assert_eq!(s.models_config.diagnostic.pending, Some("test"));
        s.model_diagnostic_done(Done {
            epoch: 20,
            request: 11,
            operation: "test",
            result: Err("old error".into()),
        });
        assert!(s.models_config.diagnostic.error.is_empty());
    }
    #[test]
    fn catalog_only_fills_empty_fields_preserves_unknown_and_tier_prices() {
        let model = json!({"id":"m","name":"User","contextWindow":42,"reasoning":false,"custom":true,"cost":{"input":3,"tiers":[1]}});
        let (next, count) = fill(
            &model,
            &json!({"name":"Catalog","contextWindow":300,"maxTokens":20,"reasoning":true,"input":["text","image"],"cost":{"input":1,"output":2}}),
        );
        assert_eq!(next["name"], "User");
        assert_eq!(next["contextWindow"], 42);
        assert_eq!(next["reasoning"], false);
        assert_eq!(next["cost"]["input"], 3);
        assert_eq!(next["cost"]["cacheRead"], 0);
        assert_eq!(next["cost"]["tiers"], json!([1]));
        assert_eq!(next["custom"], true);
        assert_eq!(count, 3);
    }
}
