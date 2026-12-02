use crate::{
    bridge::encode_path,
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, TextInput};
use serde_json::{Value, json};

pub struct Done {
    pub request: u64,
    pub operation: &'static str,
    pub provider: String,
    pub result: Result<Value, String>,
    pub providers: Option<Result<Value, String>>,
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
fn context_key(provider: &str, id: &str) -> String {
    serde_json::to_string(&[provider, id]).unwrap()
}
fn valid_context(raw: &str) -> bool {
    raw.is_empty()
        || (raw.bytes().all(|byte| byte.is_ascii_digit())
            && raw
                .parse::<u64>()
                .is_ok_and(|value| value > 0 && value <= 9_007_199_254_740_991))
}
fn selected_ids(s: &AppState, provider: &str) -> Vec<String> {
    s.models_config
        .auth_selections
        .get(provider)
        .cloned()
        .unwrap_or_else(|| {
            s.models_config.catalog["providers"][provider]["selectedIds"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
}
fn shown(model: &Value, query: &str) -> bool {
    let query = query.trim().to_lowercase();
    query.is_empty()
        || format!("{} {}", string(model, "id"), string(model, "name"))
            .to_lowercase()
            .contains(&query)
}
impl AppState {
    pub fn auth_models_select(&mut self, provider: String, kind: &str) {
        if self.settings.busy {
            return;
        }
        self.model_config_select(json!({"type":kind,"providerId":provider}));
        self.models_config.add = false;
        self.models_config.auth_query = TextEdit::default();
        self.models_config
            .fields
            .insert("credential".into(), TextEdit::default());
        self.ensure_auth_contexts();
    }
    pub fn ensure_auth_contexts(&mut self) {
        let provider = string(&self.models_config.selection, "providerId").to_owned();
        let models = self.models_config.catalog["providers"][&provider]["models"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for model in models {
            let id = string(&model, "id");
            let key = context_key(&provider, id);
            let raw = context_text(
                &self.models_config.config["providers"][&provider]["modelOverrides"][id]["contextWindow"],
            );
            self.models_config
                .contexts
                .entry(key)
                .or_insert_with(|| TextEdit::new(raw));
        }
    }
    pub fn auth_model_toggle(&mut self, provider: String, id: String) {
        if self.settings.busy {
            return;
        }
        let mut ids = selected_ids(self, &provider);
        if ids.contains(&id) {
            ids.retain(|value| value != &id);
        } else {
            ids.push(id);
        }
        self.auth_model_set(provider, ids);
    }
    fn auth_model_set(&mut self, provider: String, ids: Vec<String>) {
        let mut baseline: Vec<_> =
            self.models_config.catalog["providers"][&provider]["selectedIds"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect();
        baseline.sort();
        let mut sorted = ids.clone();
        sorted.sort();
        if sorted == baseline {
            self.models_config.auth_selections.remove(&provider);
        } else {
            self.models_config.auth_selections.insert(provider, ids);
        }
        self.models_config.notice.clear();
        self.models_config.error.clear();
    }
    pub fn auth_model_bulk(&mut self, provider: String, enable: bool) {
        if self.settings.busy {
            return;
        }
        let mut ids = selected_ids(self, &provider);
        for model in self.models_config.catalog["providers"][&provider]["models"]
            .as_array()
            .into_iter()
            .flatten()
        {
            if !shown(model, &self.models_config.auth_query.text) {
                continue;
            }
            let id = string(model, "id").to_owned();
            if enable && !ids.contains(&id) {
                ids.push(id);
            } else if !enable {
                ids.retain(|value| value != &id);
            }
        }
        self.auth_model_set(provider, ids);
    }
    pub fn auth_models_action(&mut self, operation: &'static str) {
        if self.settings.busy || !self.models_config.ready || self.client.is_none() {
            return;
        }
        let provider = string(&self.models_config.selection, "providerId").to_owned();
        if provider.is_empty() {
            return;
        }
        let (method, url, body) = match operation {
            "credential" => {
                let key = self
                    .models_config
                    .fields
                    .get("credential")
                    .map(|value| value.text.trim())
                    .unwrap_or("");
                if key.is_empty() {
                    return;
                }
                (
                    "POST",
                    format!("/api/auth/api-key/{}", encode_path(&provider)),
                    Some(json!({"apiKey":key})),
                )
            }
            "remove-credential" => (
                "DELETE",
                format!("/api/auth/api-key/{}", encode_path(&provider)),
                None,
            ),
            "logout" => (
                "POST",
                format!("/api/auth/logout/{}", encode_path(&provider)),
                None,
            ),
            "refresh" => (
                "POST",
                "/api/models-config/auth-models".into(),
                Some(json!({"providerId":provider})),
            ),
            "retry" => ("GET", "/api/models-config/auth-models".into(), None),
            _ => return,
        };
        self.settings.busy = true;
        self.settings.request += 1;
        let request = self.settings.request;
        self.models_config.error.clear();
        self.models_config.notice.clear();
        self.worker(move |client, emitter| {
            let action = client.http_method(method, &url, body);
            let result = if ["credential", "remove-credential", "logout"].contains(&operation) {
                action.and_then(|_| client.http("/api/models-config/auth-models", None))
            } else {
                action
            };
            let providers = if ["credential", "remove-credential", "logout"].contains(&operation) {
                Some(client.http("/api/auth/providers", None))
            } else {
                None
            };
            emitter.send(Event::AuthModels(Done {
                request,
                operation,
                provider,
                result,
                providers,
            }));
        });
    }
    pub fn auth_models_done(&mut self, event: Done) {
        if event.request != self.settings.request
            || self.settings.section != crate::settings::Section::Models
        {
            return;
        }
        self.settings.busy = false;
        let previous = self.models_config.catalog["providers"][&event.provider].clone();
        let preserved = previous["selectedIds"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        if let Some(Ok(value)) = event.providers {
            self.models_config.providers = value;
        }
        match event.result {
            Err(error) => self.models_config.error = error,
            Ok(mut value) => {
                if event.operation == "refresh" && !previous.is_null() {
                    let old_ids = previous["models"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|model| model["id"].as_str())
                        .collect::<Vec<_>>();
                    let added = value["providers"][&event.provider]["models"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|model| !old_ids.contains(&string(model, "id")))
                        .count();
                    let next_ids = value["providers"][&event.provider]["selectedIds"].clone();
                    if !self
                        .models_config
                        .auth_selections
                        .contains_key(&event.provider)
                        && next_ids != json!(preserved)
                    {
                        self.models_config.auth_selections.insert(
                            event.provider.clone(),
                            preserved
                                .iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect(),
                        );
                    }
                    value["providers"][&event.provider]["selectedIds"] = json!(preserved);
                    self.models_config.notice = tr(if added == 0 {
                        "authModels.noNew"
                    } else {
                        "authModels.foundNew"
                    })
                    .replace("{count}", &added.to_string());
                } else {
                    self.models_config.notice = tr("i18n.saved");
                }
                self.models_config.catalog = value;
                self.models_config.catalog_error.clear();
                if let Some(field) = self.models_config.fields.get_mut("credential") {
                    if event.operation == "credential" {
                        field.replace_text("");
                    }
                }
                self.ensure_auth_contexts();
                self.reload_models();
            }
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn button(key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    let title = tr(key);
    let shown = title.clone();
    let danger = if key == "i18n.disconnect" {
        Some(k.c.danger.fg)
    } else {
        None
    };
    Button::new(title)
        .label_with(move |_, ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(danger.unwrap_or(ink))
        })
        .variant(ButtonVariant::Outline)
        .on_press(action)
        .build(k)
        .h(40.0)
        .px(12.0)
}
pub fn sidebar(s: &AppState, k: &Kit) -> El {
    let mut body = col().w_full().gap(6.0);
    for (kind, list, title) in [
        ("oauth", "oauthProviders", "i18n.subscriptions"),
        ("apikey", "apiKeyProviders", "API Key"),
    ] {
        let entries: Vec<_> = s.models_config.providers[list]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|value| {
                value[if kind == "oauth" {
                    "loggedIn"
                } else {
                    "configured"
                }] == true
                    || (s.models_config.selection["type"] == kind
                        && s.models_config.selection["providerId"] == value["id"])
            })
            .collect();
        if entries.is_empty() {
            continue;
        }
        body = body.child(
            label(tr(title), k)
                .font(k.ty.ui_medium)
                .color(k.c.text_muted)
                .px(8.0)
                .pt(12.0)
                .pb(8.0),
        );
        for entry in entries {
            let provider = string(entry, "id").to_owned();
            let selected = s.models_config.selection["type"] == kind
                && s.models_config.selection["providerId"] == provider;
            body = body.child(
                row()
                    .w_full()
                    .min_h(40.0)
                    .px(10.0)
                    .gap(10.0)
                    .center_y()
                    .radius(8.0)
                    .fill(if selected {
                        k.c.text_accent.alpha(0.08)
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .hover_fill(k.c.hover)
                    .hit()
                    .focusable(true)
                    .disabled(s.settings.busy)
                    .on_press(move |s: &mut AppState| s.auth_models_select(provider.clone(), kind))
                    .child(crate::provider_icons::view(string(entry, "id"), 16.0, k))
                    .child(
                        label(
                            entry[if kind == "oauth" {
                                "name"
                            } else {
                                "displayName"
                            }]
                            .as_str()
                            .unwrap_or(string(entry, "id")),
                            k,
                        )
                        .font(if selected { k.ty.ui_medium } else { k.ty.ui })
                        .color(if selected {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        })
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate(),
                    )
                    .key(format!("auth-provider-{kind}-{}", string(entry, "id"))),
            );
        }
    }
    body
}
pub(crate) fn context_text(value: &Value) -> String {
    if let Some(number) = value.as_f64() {
        if number.fract() == 0.0 {
            format!("{number:.0}")
        } else {
            number.to_string()
        }
    } else {
        String::new()
    }
}
fn grouped(value: &Value) -> String {
    let raw = context_text(value);
    let sign = if raw.starts_with('-') { "-" } else { "" };
    let raw = raw.trim_start_matches('-');
    if raw.bytes().all(|byte| byte.is_ascii_digit()) {
        let mut result = String::new();
        for (index, character) in raw.chars().enumerate() {
            if index > 0 && (raw.len() - index) % 3 == 0 {
                result.push(',');
            }
            result.push(character);
        }
        format!("{sign}{result}")
    } else {
        format!("{sign}{raw}")
    }
}
pub fn view(s: &AppState, k: &Kit) -> El {
    let state = &s.models_config;
    let provider = string(&state.selection, "providerId");
    let oauth = state.selection["type"] == "oauth";
    let entry = state.providers[if oauth {
        "oauthProviders"
    } else {
        "apiKeyProviders"
    }]
    .as_array()
    .into_iter()
    .flatten()
    .find(|entry| entry["id"] == provider);
    let Some(entry) = entry else {
        return label(tr("i18n.selectProviderModel"), k);
    };
    let name = entry[if oauth { "name" } else { "displayName" }]
        .as_str()
        .unwrap_or(provider);
    let configured = entry[if oauth { "loggedIn" } else { "configured" }] == true;
    let mut heading = row()
        .w_full()
        .gap(12.0)
        .center_y()
        .pb(24.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(crate::provider_icons::view(provider, 36.0, k))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(4.0)
                .child(label(name, k).font(rune::TextStyle::new(20.0, 600.0)))
                .child(
                    label(
                        if oauth {
                            format!("{} · OAuth", tr("i18n.subscription"))
                        } else {
                            "API Key".into()
                        },
                        k,
                    )
                    .color(k.c.text_muted),
                ),
        );
    if oauth {
        heading = heading.child(crate::auth_login::controls(s, k, configured));
    }
    if !oauth {
        heading = heading
            .child(
                row()
                    .gap(8.0)
                    .center_y()
                    .child(label("●", k).color(if configured {
                        k.c.text_accent
                    } else {
                        k.c.text_muted
                    }))
                    .child(
                        label(
                            tr(if configured {
                                "i18n.configured"
                            } else {
                                "i18n.notConfigured"
                            }),
                            k,
                        )
                        .color(k.c.text_muted),
                    ),
            )
            .child(
                button(
                    "i18n.disconnect",
                    |s| s.auth_models_action("remove-credential"),
                    k,
                )
                .fill(rune::Color::TRANSPARENT)
                .border(1.0, k.c.danger.fg.alpha(0.3))
                .disabled(s.settings.busy || !configured)
                .key("auth-key-remove"),
            );
    }
    let mut body = col().w_full().gap(24.0).child(heading);
    if oauth {
        body = body.child(crate::auth_login::view(s, k, configured, name));
    } else {
        body = body.child(
            row()
                .w_full()
                .gap(12.0)
                .center_y()
                .child(
                    TextInput::new(&state.fields["credential"])
                        .width(None)
                        .height(40.0)
                        .plain()
                        .secure()
                        .text_style(k.ty.mono)
                        .label("API Key")
                        .placeholder(if configured {
                            tr("message.replaceKey")
                        } else {
                            "sk-…".into()
                        })
                        .on_edit(|s: &mut AppState| {
                            s.models_config.notice.clear();
                            s.models_config.error.clear();
                            s.models_config.fields.get_mut("credential").unwrap()
                        })
                        .build(k)
                        .grow(1.0)
                        .min_w(0.0)
                        .px(12.0)
                        .radius(8.0)
                        .fill(k.c.layer_01)
                        .border(1.0, k.c.border_weak)
                        .focus_within_ring(2.0, 2.0, k.c.text_accent)
                        .disabled(s.settings.busy)
                        .key("models-field-credential"),
                )
                .child(
                    button("i18n.save", |s| s.auth_models_action("credential"), k)
                        .disabled(
                            s.settings.busy || state.fields["credential"].text.trim().is_empty(),
                        )
                        .key("auth-key-save"),
                ),
        );
    }
    body = body.child(crate::provider_usage::view(s, k, configured));
    let models = state.catalog["providers"][provider]["models"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let ids = selected_ids(s, provider);
    let selected_count = models
        .iter()
        .filter(|model| ids.iter().any(|id| model["id"] == *id))
        .count();
    let mut manager = col()
        .w_full()
        .gap(24.0)
        .pt(24.0)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(
            row()
                .w_full()
                .gap(12.0)
                .center_y()
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(6.0)
                        .child(label(tr("authModels.title"), k).font(k.ty.ui_medium))
                        .child(label(tr("authModels.description"), k).color(k.c.text_muted)),
                )
                .child(
                    label(
                        tr("authModels.count")
                            .replace("{selected}", &selected_count.to_string())
                            .replace("{total}", &models.len().to_string()),
                        k,
                    )
                    .color(k.c.text_muted),
                )
                .child(
                    button(
                        if s.settings.busy {
                            "authModels.fetchingNew"
                        } else {
                            "authModels.fetchNew"
                        },
                        |s| s.auth_models_action("refresh"),
                        k,
                    )
                    .disabled(s.settings.busy)
                    .key("auth-models-refresh"),
                ),
        );
    if !state.catalog_error.is_empty() {
        return body.child(
            manager
                .child(label(tr("authModels.loadFailed"), k).color(k.c.danger.fg))
                .child(
                    button("authModels.retry", |s| s.auth_models_action("retry"), k)
                        .disabled(s.settings.busy)
                        .key("auth-models-retry"),
                ),
        );
    }
    if models.is_empty() {
        return body.child(manager.child(label(tr("authModels.empty"), k)));
    }
    let shown_models = models
        .iter()
        .filter(|model| shown(model, &state.auth_query.text))
        .collect::<Vec<_>>();
    let all = shown_models
        .iter()
        .all(|model| ids.iter().any(|id| model["id"] == *id));
    let any = shown_models
        .iter()
        .any(|model| ids.iter().any(|id| model["id"] == *id));
    let select = provider.to_owned();
    let clear = provider.to_owned();
    let mut toolbar = row().w_full().gap(12.0).center_y().child(
        row()
            .grow(1.0)
            .min_w(0.0)
            .h(40.0)
            .px(12.0)
            .gap(8.0)
            .center_y()
            .radius(8.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(rune::icon(&crate::icons::SEARCH, 14.0).color(k.c.text_muted))
            .child(
                TextInput::new(&state.auth_query)
                    .width(None)
                    .height(40.0)
                    .plain()
                    .label(tr("authModels.search"))
                    .placeholder(tr("authModels.search"))
                    .on_edit(|s: &mut AppState| &mut s.models_config.auth_query)
                    .build(k)
                    .grow(1.0)
                    .min_w(0.0)
                    .key("auth-models-search"),
            ),
    );
    for (enable, target, title, disabled, key) in [
        (
            true,
            select,
            if state.auth_query.text.trim().is_empty() {
                "authModels.selectAll"
            } else {
                "authModels.selectResults"
            },
            all,
            "auth-models-select-all",
        ),
        (
            false,
            clear,
            if state.auth_query.text.trim().is_empty() {
                "authModels.clearAll"
            } else {
                "authModels.clearResults"
            },
            !any,
            "auth-models-clear-all",
        ),
    ] {
        toolbar = toolbar.child(
            Button::new(tr(title))
                .variant(ButtonVariant::GhostMuted)
                .on_press(move |s: &mut AppState| s.auth_model_bulk(target.clone(), enable))
                .build(k)
                .h(40.0)
                .disabled(s.settings.busy || disabled || shown_models.is_empty())
                .key(key),
        );
    }
    manager = manager.child(toolbar);
    let wide = s.workspace.viewport[0] - 320.0 > 560.0;
    let mut rows = col().w_full();
    if wide {
        let mut header = row().w_full().min_h(52.0).fill(k.c.layer_01).center_y();
        for (title, weight) in [
            ("authModels.whitelist", 30.0),
            ("ID", 28.0),
            ("authModels.context", 27.0),
            ("authModels.reset", 15.0),
        ] {
            header = header.child(
                label(tr(title), k)
                    .font(k.ty.ui_medium)
                    .color(k.c.text_muted)
                    .w(0.0)
                    .grow(weight)
                    .min_w(0.0)
                    .px(8.0),
            );
        }
        rows = rows.child(header);
    }
    if shown_models.is_empty() {
        manager = manager.child(label(tr("authModels.noResults"), k).color(k.c.text_muted));
    }
    for model in shown_models {
        let id = string(model, "id").to_owned();
        let name = model["name"]
            .as_str()
            .filter(|name| !name.is_empty())
            .unwrap_or(&id);
        let enabled = ids.contains(&id);
        let toggle = provider.to_owned();
        let target = id.clone();
        let key = context_key(provider, &id);
        let name_cell = row()
            .gap(8.0)
            .min_w(0.0)
            .center_y()
            .hit()
            .focusable(true)
            .role("checkbox")
            .checked(enabled)
            .label(tr("authModels.include").replace("{model}", name))
            .disabled(s.settings.busy)
            .on_press(move |s: &mut AppState| s.auth_model_toggle(toggle.clone(), target.clone()))
            .child(label(if enabled { "☑" } else { "☐" }, k).color(if enabled {
                k.c.text_accent
            } else {
                k.c.text_muted
            }))
            .child(label(name, k).font(k.ty.ui_medium).grow(1.0).min_w(0.0));
        let mut line = if wide {
            row()
                .w_full()
                .py(16.0)
                .center_y()
                .child(name_cell.w(0.0).grow(30.0).px(8.0))
                .child(
                    label(&id, k)
                        .font(k.ty.mono)
                        .color(k.c.text_muted)
                        .w(0.0)
                        .grow(28.0)
                        .min_w(0.0)
                        .px(8.0),
                )
        } else {
            col()
                .w_full()
                .gap(12.0)
                .py(16.0)
                .child(name_cell.w_full())
                .child(label(&id, k).font(k.ty.mono).color(k.c.text_muted))
        };
        if let Some(input) = state.contexts.get(&key) {
            let edit = key.clone();
            let reset = key.clone();
            let context = col()
                .gap(4.0)
                .child(
                    TextInput::new(input)
                        .width(None)
                        .height(40.0)
                        .plain()
                        .label(tr("authModels.contextFor").replace("{model}", name))
                        .placeholder(tr("authModels.followDefault"))
                        .on_edit(move |s: &mut AppState| {
                            s.models_config.notice.clear();
                            s.models_config.contexts.get_mut(&edit).unwrap()
                        })
                        .build(k)
                        .w_full()
                        .px(10.0)
                        .radius(8.0)
                        .border(1.0, k.c.border_weak)
                        .disabled(s.settings.busy)
                        .key(format!("auth-context-{key}")),
                )
                .child(
                    label(
                        if valid_context(&input.text) {
                            tr("authModels.current")
                                .replace("{value}", &grouped(&model["contextWindow"]))
                        } else {
                            tr("authModels.invalidContext")
                        },
                        k,
                    )
                    .font(k.ty.small)
                    .color(if valid_context(&input.text) {
                        k.c.text_muted
                    } else {
                        k.c.danger.fg
                    }),
                );
            let reset = row()
                .min_h(40.0)
                .center()
                .hit()
                .focusable(true)
                .role("button")
                .label(tr("authModels.resetFor").replace("{model}", name))
                .disabled(s.settings.busy || input.text.is_empty())
                .on_press(move |s: &mut AppState| {
                    s.models_config
                        .contexts
                        .get_mut(&reset)
                        .unwrap()
                        .replace_text("");
                })
                .child(
                    label(tr("authModels.reset"), k).color(if input.text.is_empty() {
                        k.c.text_muted.alpha(0.5)
                    } else {
                        k.c.text_muted
                    }),
                )
                .key(format!("auth-reset-{key}"));
            line = if wide {
                line.child(context.w(0.0).grow(27.0).min_w(0.0).px(8.0))
                    .child(reset.w(0.0).grow(15.0).min_w(0.0).px(8.0))
            } else {
                line.child(context.w_full()).child(reset.w_full())
            };
        }
        rows = rows.child(line.border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak));
    }
    manager = manager.child(rows);
    if selected_count == 0 {
        manager = manager.child(label(tr("authModels.noneSelected"), k).color(k.c.warning.fg));
    }
    let notes = state.groups.contains("auth-notes");
    manager = manager.child(
        Button::new(tr("authModels.scopeTitle"))
            .variant(ButtonVariant::Ghost)
            .on_press(|s: &mut AppState| {
                if !s.models_config.groups.remove("auth-notes") {
                    s.models_config.groups.insert("auth-notes");
                }
            })
            .build(k)
            .key("auth-models-notes"),
    );
    if notes {
        manager = manager
            .child(label(tr("authModels.contextHelp"), k).color(k.c.text_muted))
            .child(label(tr("authModels.scopeHelp"), k).color(k.c.text_muted));
    }
    body.child(manager)
}
fn provider_card(
    title: &str,
    subtitle: &str,
    provider: &str,
    action: impl Fn(&mut AppState) + Send + Sync + 'static,
    k: &Kit,
) -> El {
    row()
        .w_full()
        .min_h(78.0)
        .padding(16.0)
        .gap(12.0)
        .center_y()
        .radius(8.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .hover_fill(k.c.hover)
        .hit()
        .focusable(true)
        .role("button")
        .label(title)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .on_press(action)
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(4.0)
                .child(label(title, k).font(k.ty.ui_medium).truncate())
                .child(label(subtitle, k).color(k.c.text_muted)),
        )
        .child(crate::provider_icons::view(provider, 28.0, k))
}
fn provider_grid(cards: Vec<El>) -> El {
    let mut grid = col().w_full().gap(16.0);
    let mut cells = cards.into_iter();
    while let Some(first) = cells.next() {
        let mut line = row()
            .w_full()
            .gap(16.0)
            .child(first.w(0.0).grow(1.0).min_w(0.0));
        line = if let Some(second) = cells.next() {
            line.child(second.w(0.0).grow(1.0).min_w(0.0))
        } else {
            line.child(row().w(0.0).grow(1.0))
        };
        grid = grid.child(line);
    }
    grid
}
pub fn overlays(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.models_config.add || s.settings.section != crate::settings::Section::Models {
        return;
    }
    let mut list = col().w_full().gap(16.0);
    let query = s.models_config.add_query.text.trim().to_lowercase();
    let mut count = 0;
    if query.is_empty() || "custom openai-compatible anthropic-compatible".contains(&query) {
        list = list
            .child(
                label(tr("i18n.custom"), k)
                    .font(k.ty.ui_medium)
                    .color(k.c.text_muted),
            )
            .child(provider_grid(vec![
                provider_card(
                    &tr("message.apiCompatible"),
                    &tr("i18n.customEndpoint"),
                    "+",
                    |s| {
                        s.models_config.add = false;
                        s.model_config_edit_action("add-provider");
                    },
                    k,
                )
                .key("models-add-custom"),
            ]));
        count += 1;
    }
    for (kind, entries, title) in [
        ("oauth", "oauthProviders", tr("i18n.subscriptions")),
        ("apikey", "apiKeyProviders", "API Key".into()),
    ] {
        let mut cards = Vec::new();
        for entry in s.models_config.providers[entries]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|entry| {
                entry[if kind == "oauth" {
                    "loggedIn"
                } else {
                    "configured"
                }] != true
            })
            .filter(|entry| {
                format!(
                    "{} {} {}",
                    string(entry, "id"),
                    string(entry, "name"),
                    string(entry, "displayName")
                )
                .to_lowercase()
                .contains(&query)
            })
        {
            let provider = string(entry, "id").to_owned();
            let name = entry[if kind == "oauth" {
                "name"
            } else {
                "displayName"
            }]
            .as_str()
            .unwrap_or(&provider);
            let subtitle = if kind == "oauth" {
                "OAuth".into()
            } else {
                tr("message.modelsCount").replace("{count}", &entry["modelCount"].to_string())
            };
            let target = provider.clone();
            cards.push(
                provider_card(
                    name,
                    &subtitle,
                    &provider,
                    move |s| s.auth_models_select(target.clone(), kind),
                    k,
                )
                .key(format!("models-connect-{kind}-{provider}")),
            );
        }
        if !cards.is_empty() {
            count += cards.len();
            list = list
                .child(label(title, k).font(k.ty.ui_medium).color(k.c.text_muted))
                .child(provider_grid(cards));
        }
    }
    if count == 0 {
        list = list.child(label(tr("i18n.noProviders"), k).padding(20.0));
    }
    let panel = col()
        .w_full()
        .max_w(820.0)
        .h((s.workspace.viewport[1] * 0.8).max(200.0))
        .min_h(0.0)
        .radius(8.0)
        .clip_rounded(8.0)
        .fill(k.c.bg_base)
        .border(1.0, k.c.border_weak)
        .modal(true, |s: &mut AppState| s.models_config.add = false)
        .modal_click_outside(true)
        .child(
            row()
                .w_full()
                .h(64.0)
                .px(24.0)
                .gap(16.0)
                .center_y()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    label(tr("i18n.addProvider"), k)
                        .font(rune::TextStyle::new(20.0, 600.0))
                        .grow(1.0)
                        .min_w(0.0),
                )
                .child(
                    Button::new("×")
                        .variant(ButtonVariant::GhostMuted)
                        .on_press(|s: &mut AppState| s.models_config.add = false)
                        .build(k)
                        .key("models-provider-picker-close"),
                ),
        )
        .child(
            row()
                .w_full()
                .px(24.0)
                .py(16.0)
                .gap(10.0)
                .center_y()
                .child(rune::icon(&crate::icons::SEARCH, 14.0).color(k.c.text_muted))
                .child(
                    TextInput::new(&s.models_config.add_query)
                        .width(None)
                        .height(40.0)
                        .plain()
                        .label(tr("i18n.searchProviders"))
                        .placeholder(tr("i18n.searchProviders"))
                        .on_edit(|s: &mut AppState| &mut s.models_config.add_query)
                        .build(k)
                        .grow(1.0)
                        .min_w(0.0)
                        .key("models-provider-search"),
                ),
        )
        .child(
            list.padding(24.0)
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("models-provider-picker-scroll"),
        );
    layers.push(
        col()
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .fill(rune::Color::BLACK.alpha(0.4))
            .a11y_hidden(),
    );
    layers.push(
        col()
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .padding(16.0)
            .center()
            .child(k.elevate(panel, &k.elevation.overlay))
            .key("models-provider-picker-layer"),
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filtered_whitelist_keeps_hidden_models_and_dirty_contexts_survive_new_catalog() {
        let mut s = AppState::new();
        s.models_config.catalog = json!({"providers":{"fixture":{"selectedIds":["one","hidden"],"models":[{"id":"one","name":"One"},{"id":"two","name":"Two"},{"id":"hidden","name":"Hidden"}]}}});
        s.models_config.auth_query = TextEdit::new("One");
        s.auth_model_bulk("fixture".into(), false);
        assert_eq!(selected_ids(&s, "fixture"), vec!["hidden"]);
        s.models_config.selection = json!({"type":"apikey","providerId":"fixture"});
        s.models_config.config =
            json!({"providers":{"fixture":{"modelOverrides":{"one":{"contextWindow":42}}}}});
        s.ensure_auth_contexts();
        let key = context_key("fixture", "one");
        s.models_config
            .contexts
            .get_mut(&key)
            .unwrap()
            .replace_text("invalid");
        s.ensure_auth_contexts();
        assert_eq!(s.models_config.contexts[&key].text, "invalid");
        assert_eq!(context_text(&json!(100000.0)), "100000");
    }
    #[test]
    fn context_validation_matches_original_integer_contract() {
        for raw in ["", "1", "00020", "9007199254740991"] {
            assert!(valid_context(raw));
        }
        for raw in ["0", "-1", "+2", "2.0", " 3", "9007199254740992", "1e3"] {
            assert!(!valid_context(raw));
        }
        assert_ne!(context_key("a/b", "c"), context_key("a", "b/c"));
    }
}
