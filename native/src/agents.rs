use crate::{
    bridge::encode_path,
    i18n::t as tr,
    settings::Section,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Dialog, Kit, Select, TextArea, TextInput};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

const TOOLS: [&str; 7] = ["read", "bash", "edit", "write", "grep", "find", "ls"];
const FIELDS: [&str; 7] = [
    "name",
    "displayName",
    "description",
    "systemPrompt",
    "maxTurns",
    "extensionTools",
    "color",
];
#[derive(Default)]
pub struct Agents {
    pub ready: bool,
    pub runtime: crate::agent_runtime::Runtime,
    pub selected: String,
    pub draft: Value,
    pub fields: HashMap<&'static str, TextEdit>,
    pub creating: bool,
    pub scope: String,
    pub groups: HashSet<&'static str>,
    pub select: Option<&'static str>,
    pub remove: bool,
    pub reload: bool,
    pub error: String,
    pub notice: String,
    context: String,
}
pub struct Changed {
    pub request: u64,
    pub operation: &'static str,
    pub result: Result<Value, String>,
    pub refreshed: Option<Result<Value, String>>,
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value["profiles"].as_array().into_iter().flatten()
}
fn key(value: &Value) -> String {
    format!(
        "{}:{}",
        string(value, "scope"),
        value["filePath"].as_str().unwrap_or(string(value, "name"))
    )
}
fn valid_name(name: &str) -> bool {
    let mut bytes = name.bytes();
    bytes
        .next()
        .is_some_and(|byte| byte.is_ascii_alphanumeric())
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}
fn writable(value: &Value) -> bool {
    ["builtin", "global", "project"].contains(&string(value, "scope"))
        && valid_name(string(value, "name"))
}
fn empty() -> Value {
    json!({"name":"custom-agent","displayName":"Custom agent","description":"","systemPrompt":"","tools":TOOLS,"loadSkills":true,"loadExtensions":true,"promptMode":"replace","inheritContext":false,"runInBackground":true,"fallbackModel":"","enabled":true})
}
fn copy_name(name: &str, profiles: &Value) -> String {
    let base = format!(
        "{}-copy",
        if valid_name(name) {
            name
        } else {
            "custom-agent"
        }
    );
    let mut candidate = base.clone();
    let mut suffix = 2;
    while items(profiles).any(|item| string(item, "name").eq_ignore_ascii_case(&candidate)) {
        candidate = format!("{base}-{suffix}");
        suffix += 1;
    }
    candidate
}
impl Agents {
    pub fn loading(&mut self, cwd: &str) {
        if self.context != cwd {
            *self = Self::default();
            self.context = cwd.into();
        }
        self.ready = false;
    }
    fn edit(&mut self, profile: &Value) {
        self.draft = profile.clone();
        self.fields.clear();
        for field in FIELDS {
            let value = if field == "extensionTools" {
                profile[field]
                    .as_array()
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join(",")
                    })
                    .unwrap_or_default()
            } else if field == "maxTurns" {
                profile[field]
                    .as_u64()
                    .map(|value| value.to_string())
                    .unwrap_or_default()
            } else {
                string(profile, field).to_owned()
            };
            self.fields.insert(field, TextEdit::new(value));
        }
        self.scope = profile["scope"]
            .as_str()
            .filter(|scope| ["builtin", "global", "project"].contains(scope))
            .unwrap_or("global")
            .into();
        self.error.clear();
        self.notice.clear();
        self.select = None;
        self.remove = false;
    }
    pub fn loaded(&mut self, cwd: &str, value: &Value, remembered: Option<&str>) {
        if self.context != cwd {
            *self = Self::default();
            self.context = cwd.into();
        }
        let preferred = remembered.unwrap_or(&self.selected);
        let chosen = items(value)
            .find(|item| key(item) == preferred)
            .or_else(|| {
                ["builtin", "project", "workspace", "global"]
                    .into_iter()
                    .find_map(|scope| items(value).find(|item| item["scope"] == scope))
            })
            .or_else(|| items(value).next());
        self.ready = true;
        self.creating = false;
        if let Some(profile) = chosen {
            self.selected = key(profile);
            self.edit(profile);
        } else {
            self.selected.clear();
            self.draft = Value::Null;
        }
    }
    fn profile(&self) -> Result<Value, String> {
        let mut value = self.draft.clone();
        for field in ["name", "displayName", "description", "systemPrompt"] {
            value[field] = if field == "name" {
                self.fields[field].text.trim().to_owned().into()
            } else {
                self.fields[field].text.clone().into()
            };
        }
        let turns = self.fields["maxTurns"].text.trim();
        if turns.is_empty() {
            value.as_object_mut().unwrap().remove("maxTurns");
        } else {
            value["maxTurns"] = turns
                .parse::<u64>()
                .map_err(|_| tr("agents.maxTurns"))?
                .into();
        }
        value["extensionTools"] = self.fields["extensionTools"]
            .text
            .split(',')
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(Value::from)
            .collect();
        let color = &self.fields["color"].text;
        if color.is_empty() {
            value.as_object_mut().unwrap().remove("color");
        } else {
            value["color"] = color.clone().into();
        }
        if !valid_name(string(&value, "name")) {
            return Err(tr("agents.nameRules"));
        }
        value.as_object_mut().unwrap().remove("scope");
        Ok(value)
    }
}
impl AppState {
    pub fn agent_select(&mut self, index: usize) {
        if !self.agents.ready || self.settings.busy {
            return;
        }
        self.picker.target = None;
        self.agents.runtime.close();
        if let Some(profile) = self.settings.value["profiles"]
            .as_array()
            .and_then(|items| items.get(index))
        {
            self.agents.selected = key(profile);
            self.agents.creating = false;
            self.agents.edit(profile);
        }
    }
    pub fn agent_create(&mut self, duplicate: bool) {
        if !self.agents.ready || self.settings.busy || self.settings.loading {
            return;
        }
        self.picker.target = None;
        self.agents.runtime.close();
        let mut profile = if duplicate {
            self.settings.value["profiles"]
                .as_array()
                .and_then(|items| items.iter().find(|item| key(item) == self.agents.selected))
                .cloned()
                .unwrap_or_else(empty)
        } else {
            empty()
        };
        let name = if duplicate {
            copy_name(string(&profile, "name"), &self.settings.value)
        } else {
            let mut value = "custom-agent".to_owned();
            let mut suffix = 2;
            while items(&self.settings.value).any(|item| item["name"] == value) {
                value = format!("custom-agent-{suffix}");
                suffix += 1;
            }
            value
        };
        profile["name"] = name.clone().into();
        profile["displayName"] = if duplicate {
            tr("agents.copyName")
                .replace("{name}", string(&profile, "displayName"))
                .into()
        } else {
            name.into()
        };
        profile.as_object_mut().unwrap().remove("filePath");
        if !duplicate {
            profile["scope"] = "builtin".into();
        } else if !["builtin", "global", "project"].contains(&string(&profile, "scope")) {
            profile["scope"] = "builtin".into();
        }
        self.agents.edit(&profile);
        self.agents.selected.clear();
        self.agents.creating = true;
    }
    pub fn agent_action(&mut self, operation: &'static str) {
        if self.settings.section != Section::Agents
            || !self.settings_open
            || self.settings.busy
            || self.settings.loading
            || self.client.is_none()
            || (!self.agents.ready && operation != "reload")
        {
            return;
        }
        let source = items(&self.settings.value)
            .find(|item| key(item) == self.agents.selected)
            .cloned();
        let mut body = json!({"cwd":self.cwd.text,"scope":self.agents.scope});
        let method = match operation {
            "save" => {
                match self.agents.profile() {
                    Ok(profile) => body["profile"] = profile,
                    Err(error) => {
                        self.agents.error = error;
                        return;
                    }
                }
                body["createOnly"] = self.agents.creating.into();
                if !self.agents.creating {
                    if let Some(source) = &source {
                        if source["scope"] == self.agents.scope {
                            body["originalName"] = source["name"].clone();
                        }
                    }
                }
                "PUT"
            }
            "toggle" => {
                if self.agents.creating {
                    self.agents.draft["enabled"] = (self.agents.draft["enabled"] == false).into();
                    return;
                }
                let Some(mut profile) = source else {
                    return;
                };
                if !writable(&profile) {
                    return;
                }
                profile["enabled"] = (profile["enabled"] == false).into();
                body["profile"] = profile;
                "PUT"
            }
            "remove" => {
                if !self.agents.remove {
                    return;
                }
                let Some(source) = source else {
                    return;
                };
                if !writable(&source) {
                    return;
                }
                body["scope"] = source["scope"].clone();
                body["name"] = source["name"].clone();
                if source["filePath"].is_string() {
                    body["filePath"] = source["filePath"].clone();
                }
                "DELETE"
            }
            "reload" => {
                if self.selected.is_empty() {
                    return;
                }
                "POST"
            }
            _ => return,
        };
        self.settings.busy = true;
        self.settings.request += 1;
        let request = self.settings.request;
        self.agents.error.clear();
        self.agents.notice.clear();
        self.agents.remove = false;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        self.worker(move |client, emitter| {
            let result = if operation == "reload" {
                client.http(
                    &format!("/api/agent/{}/command", encode_path(&session)),
                    Some(json!({"type":"reload"})),
                )
            } else {
                client.http_method(method, "/api/subagents/profiles", Some(body))
            };
            let refreshed = result.as_ref().ok().map(|_| {
                client.http(
                    &format!("/api/subagents/profiles?cwd={}", encode_path(&cwd)),
                    None,
                )
            });
            emitter.send(Event::AgentSettings(Changed {
                request,
                operation,
                result,
                refreshed,
            }));
        });
    }
    pub fn agent_changed(&mut self, event: Changed) {
        if event.request != self.settings.request || self.settings.section != Section::Agents {
            return;
        }
        self.settings.busy = false;
        match event.result {
            Err(error) => self.agents.error = error,
            Ok(result) => {
                self.agents.reload = event.operation != "reload" && !self.selected.is_empty();
                let preferred = if event.operation == "remove" {
                    None
                } else {
                    result
                        .get("profile")
                        .map(key)
                        .or_else(|| Some(self.agents.selected.clone()))
                };
                if let Some(refreshed) = event.refreshed {
                    match refreshed {
                        Ok(value) => {
                            if event.operation == "toggle" {
                                let draft = self.agents.draft.clone();
                                let fields = std::mem::take(&mut self.agents.fields);
                                self.agents
                                    .loaded(&self.cwd.text, &value, preferred.as_deref());
                                self.agents.draft = draft;
                                self.agents.draft["enabled"] = result["profile"]["enabled"].clone();
                                self.agents.draft["filePath"] =
                                    result["profile"]["filePath"].clone();
                                self.agents.fields = fields;
                            } else {
                                self.agents
                                    .loaded(&self.cwd.text, &value, preferred.as_deref());
                            }
                            self.settings.value = value;
                            self.agents.notice = tr("i18n.saved");
                        }
                        Err(error) => {
                            self.agents.ready = false;
                            self.agents.error = error;
                            self.agents.notice = tr("i18n.saved");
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
fn button(label_key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    Button::new(tr(label_key))
        .variant(if label_key == "agents.delete" {
            ButtonVariant::Danger
        } else {
            ButtonVariant::Outline
        })
        .on_press(action)
        .build(k)
        .h(40.0)
        .px(14.0)
}
fn field(name: &'static str, label_key: &str, s: &AppState, k: &Kit, disabled: bool) -> El {
    let input = TextInput::new(&s.agents.fields[name])
        .width(None)
        .height(40.0)
        .plain()
        .text_style(k.ty.ui)
        .label(tr(label_key))
        .on_edit(move |s: &mut AppState| s.agents.fields.get_mut(name).unwrap())
        .build(k)
        .w_full()
        .disabled(disabled)
        .key(format!("agent-field-{name}"));
    col()
        .w_full()
        .gap(8.0)
        .child(label(tr(label_key), k))
        .child(
            row()
                .w_full()
                .h(40.0)
                .px(12.0)
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(if disabled { k.c.layer_02 } else { k.c.bg_base })
                .child(input),
        )
}
fn toggle(name: &'static str, label_key: &str, s: &AppState, k: &Kit, disabled: bool) -> El {
    let active = s.agents.draft[name] == true;
    row()
        .gap(8.0)
        .center_y()
        .hit()
        .focusable(true)
        .role("checkbox")
        .checked(active)
        .label(tr(label_key))
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .disabled(disabled)
        .on_press(move |s: &mut AppState| {
            s.agents.draft[name] = (s.agents.draft[name] != true).into()
        })
        .child(label(if active { "☑" } else { "☐" }, k).color(if active {
            k.c.text_accent
        } else {
            k.c.text_muted
        }))
        .child(label(tr(label_key), k))
        .key(format!("agent-toggle-{name}"))
}
fn choice(
    name: &'static str,
    label_key: &str,
    options: Vec<(String, String)>,
    s: &AppState,
    k: &Kit,
    layers: &mut Vec<El>,
    disabled: bool,
) -> El {
    let labels: Vec<_> = options.iter().map(|(_, label)| label.clone()).collect();
    let current = if name == "persistSession" {
        s.agents.draft[name]
            .as_bool()
            .map(|value| value.to_string())
            .unwrap_or_default()
    } else {
        string(&s.agents.draft, name).to_owned()
    };
    let current = options
        .iter()
        .find(|(value, _)| value == &current)
        .map(|(_, label)| label.as_str());
    let select = Select::new(format!("agent-select-{name}"), &labels)
        .appearance(rune_kit::SelectAppearance::Field)
        .fill()
        .label(tr(label_key))
        .current(current)
        .open(s.agents.select == Some(name))
        .disabled(disabled)
        .on_toggle(move |s: &mut AppState| {
            s.agents.select = if s.agents.select == Some(name) {
                None
            } else {
                Some(name)
            }
        })
        .on_close(|s: &mut AppState| s.agents.select = None)
        .on_choose(move |s: &mut AppState, selected, _| {
            if let Some((value, _)) = options.iter().find(|(_, label)| label == selected) {
                let value = value.clone();
                if value.is_empty() {
                    if let Some(object) = s.agents.draft.as_object_mut() {
                        object.remove(name);
                        if name == "model" || name == "fallbackModel" {
                            object.remove(&format!("{name}IdentityVersion"));
                        }
                    }
                } else if name == "persistSession" {
                    s.agents.draft[name] = (value == "true").into();
                } else {
                    s.agents.draft[name] = value.into();
                    if name == "model" || name == "fallbackModel" {
                        s.agents.draft[format!("{name}IdentityVersion")] = 1.into();
                    }
                }
            }
            s.agents.select = None;
        })
        .build(k, layers)
        .w_full()
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .h(40.0);
    col()
        .w_full()
        .gap(8.0)
        .child(label(tr(label_key), k))
        .child(select)
}
fn options(values: &[(&str, &str)]) -> Vec<(String, String)> {
    values
        .iter()
        .map(|(value, label)| (value.to_string(), tr(label)))
        .collect()
}
fn group(name: &'static str, label_key: &str, s: &AppState, k: &Kit, body: El) -> El {
    let open = s.agents.groups.contains(name);
    let mut view = col()
        .w_full()
        .border(1.0, k.c.border_weak)
        .radius(8.0)
        .child(
            row()
                .w_full()
                .h(40.0)
                .px(12.0)
                .gap(8.0)
                .center_y()
                .hit()
                .focusable(true)
                .focus_ring(2.0, -2.0, k.c.text_accent)
                .on_press(move |s: &mut AppState| {
                    if !s.agents.groups.remove(name) {
                        s.agents.groups.insert(name);
                    }
                })
                .child(label(if open { "▾" } else { "▸" }, k))
                .child(label(tr(label_key), k))
                .key(format!("agent-group-{name}")),
        );
    if open {
        view = view.child(body.padding(16.0));
    }
    view
}
fn display_profile_path(profile:&Value,cwd:&str)->Option<String>{
    let path=profile["filePath"].as_str().filter(|path|!path.is_empty())?;
    if matches!(string(profile,"scope"),"project"|"workspace") && path.starts_with(cwd){let relative=path.strip_prefix(cwd).unwrap();return Some(format!("./{}",relative.strip_prefix('/').or_else(||relative.strip_prefix('\\')).unwrap_or(relative)));}
    for prefix in ["/Users/","/home/"]{if let Some(rest)=path.strip_prefix(prefix).filter(|rest|!rest.is_empty()&&!rest.starts_with('/')){return Some(format!("~{}",rest.find('/').map(|at|&rest[at..]).unwrap_or("")));}}
    Some(path.into())
}
fn agent_displayed_path(s:&AppState)->String{
    let editing_builtin=!s.agents.creating&&s.agents.draft["scope"]=="builtin";
    if (s.agents.creating||editing_builtin)&&string(&s.agents.draft,"filePath").is_empty(){let name=s.agents.fields.get("name").map(|edit|edit.text.as_str()).filter(|name|!name.is_empty()).unwrap_or("...");return match s.agents.scope.as_str(){"builtin"=>format!("~/.pi/agent/desktop-agents/{name}.md"),"global"=>format!("~/.pi/agent/agents/{name}.md"),_=>format!("./.pi/agents/{name}.md")};}
    display_profile_path(&s.agents.draft,&s.cwd.text).unwrap_or_else(||tr("agents.builtinPath"))
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let disabled = !s.agents.ready
        || s.settings.busy
        || s.settings.loading
        || (!s.agents.creating && !writable(&s.agents.draft));
    let mut list = col().w_full().gap(6.0).child(
        button("agents.runtime.title", AppState::agent_runtime_open, k)
            .w_full()
            .disabled(s.settings.busy)
            .fill(if s.agents.runtime.open {
                k.c.text_accent.alpha(0.08)
            } else {
                rune::Color::TRANSPARENT
            })
            .key("agent-runtime-open"),
    );
    for scope in ["builtin", "project", "workspace", "global"] {
        let entries: Vec<_> = items(&s.settings.value)
            .enumerate()
            .filter(|(_, item)| item["scope"] == scope)
            .collect();
        if entries.is_empty() {
            continue;
        }
        list = list.child(
            label(tr(&format!("agents.scope.{scope}")), k)
                .color(k.c.text_muted)
                .font(k.ty.ui_medium)
                .px(12.0)
                .py(14.0),
        );
        for (index, item) in entries {
            let selected =
                key(item) == s.agents.selected && !s.agents.creating && !s.agents.runtime.open;
            list = list.child(
                row()
                    .w_full()
                    .min_h(38.0)
                    .px(12.0)
                    .gap(8.0)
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
                    .focus_ring(2.0, -2.0, k.c.text_accent)
                    .disabled(s.settings.busy)
                    .on_press(move |s: &mut AppState| s.agent_select(index))
                    .child(
                        label("●", k)
                            .font(k.ty.small)
                            .color(if item["enabled"] != false {
                                k.c.text_accent
                            } else {
                                k.c.text_muted
                            }),
                    )
                    .child(
                        label(string(item, "displayName"), k)
                            .color(if selected {
                                k.c.text_accent
                            } else if item["enabled"] == false {
                                k.c.text_muted
                            } else {
                                k.c.text_base
                            })
                            .font(if selected { k.ty.ui_medium } else { k.ty.ui })
                            .grow(1.0)
                            .min_w(0.0),
                    )
                    .child(if item["effective"] == false {
                        label(tr("agents.overridden"), k)
                            .font(k.ty.small)
                            .color(k.c.text_muted)
                    } else {
                        rune::el()
                    })
                    .key(format!("agent-item-{index}")),
            );
        }
    }
    let sidebar = col()
        .w(248.0)
        .min_w(248.0)
        .h_full()
        .min_h(0.0)
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .child(
            list.padding(12.0)
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("agent-list-scroll"),
        )
        .child(
            col()
                .w_full()
                .padding(16.0)
                .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
                .child(
                    button("agents.new", |s| s.agent_create(false), k)
                        .disabled(s.settings.busy || s.settings.loading)
                        .w_full()
                        .h(40.0)
                        .fill(k.c.bg_base)
                        .key("agent-create"),
                ),
        );
    let mut detail = if s.agents.runtime.open {
        crate::agent_runtime::view(s, k, layers)
    } else {
        col().w_full().gap(20.0)
    };
    if !s.agents.runtime.open && s.agents.draft.is_object() {
        let mut actions = row().gap(8.0).center_y();
        if !s.agents.creating {
            actions = actions.child(
                button("agents.duplicate", |s| s.agent_create(true), k)
                    .disabled(s.settings.busy)
                    .key("agent-duplicate"),
            );
            if writable(&s.agents.draft) {
                actions = actions.child(
                    button("agents.delete", |s| s.agents.remove = true, k)
                        .disabled(disabled)
                        .key("agent-delete"),
                );
            }
        }
        actions = actions.child(
            crate::general::switch(
                s.agents.draft["enabled"] != false,
                if s.agents.draft["enabled"] != false {
                    "agents.disable"
                } else {
                    "agents.enable"
                },
                k,
            )
            .disabled(disabled)
            .on_press(|s: &mut AppState| s.agent_action("toggle"))
            .key("agent-enabled"),
        );
        let mut heading=col().grow(1.0).min_w(0.0).gap(6.0).child(label(if s.agents.creating{&s.agents.fields["displayName"].text}else{string(&s.agents.draft,"displayName")},k).font(rune::TextStyle::new(22.0,600.0).lh(30.8)));
        let description = if s.agents.creating {
            &s.agents.fields["description"].text
        } else {
            string(&s.agents.draft, "description")
        };
        if !description.is_empty() {
            heading=heading.child(label(description,k).color(k.c.text_muted));
        }
        detail=detail.child(row().w_full().gap(12.0).child(heading).child(actions));
        let displayed_path=agent_displayed_path(s);let full_path=string(&s.agents.draft,"filePath");
        detail = detail.child(
            row()
                .w_full()
                .gap(12.0)
                .center_y()
                .child(
                    label(tr(&format!("agents.scope.{}", if s.agents.creating||s.agents.draft["scope"]=="builtin"{s.agents.scope.as_str()}else{string(&s.agents.draft,"scope")})), k)
                        .font(k.ty.small)
                        .color(k.c.text_muted)
                        .px(5.0)
                        .py(2.0)
                        .radius(4.0)
                        .fill(k.c.layer_02),
                )
                .child(
                    label(&displayed_path, k).help(if full_path.is_empty(){displayed_path.clone()}else{full_path.into()}).key("agent-source-path")
                        .font(k.ty.mono)
                        .color(k.c.text_muted)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate(),
                ),
        );
        if !s.agents.creating {
            let effective = items(&s.settings.value)
                .find(|item| item["name"] == s.agents.draft["name"] && item["effective"] == true);
            let status = if let Some(effective) = effective {
                tr("agents.effectiveSource").replace("{source}", &display_profile_path(effective,&s.cwd.text).unwrap_or_else(||tr("agents.builtinPath")))
                    + " · "
                    + &tr(if effective["enabled"] == false {
                        "agents.modeDisabled"
                    } else if effective["runInBackground"] == true {
                        "agents.modeBackground"
                    } else {
                        "agents.modeForeground"
                    })
            } else {
                tr("agents.noEffectiveSource")
            };
            detail = detail.child(
                label(status + " · " + &tr("agents.callModeOverride"), k)
                    .font(k.ty.small)
                    .color(k.c.text_muted),
            );
        }
        if !s.agents.creating && s.agents.draft["scope"]=="builtin"{detail=detail.child(label(tr("agents.builtinEditHint"),k).font(k.ty.small).color(k.c.text_muted).key("agent-builtin-edit-hint"));}
        if s.agents.creating {
            let mut scopes = row().gap(8.0);
            for scope in ["builtin", "global", "project"] {
                scopes = scopes.child(
                    button(
                        &format!("agents.scope.{scope}"),
                        move |s| {
                            s.agents.scope = scope.into();
                            s.agents.draft.as_object_mut().unwrap().remove("filePath");
                        },
                        k,
                    )
                    .disabled(disabled)
                    .fill(if s.agents.scope == scope {
                        k.c.text_accent.alpha(0.08)
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .key(format!("agent-scope-{scope}")),
                );
            }
            detail = detail.child(
                col()
                    .w_full()
                    .gap(8.0)
                    .child(label(tr("agents.saveScope"), k))
                    .child(scopes),
            );
        }
        detail = detail
            .child(
                (if s.workspace.viewport[0] - 48.0 - 248.0 - 48.0 <= 600.0 {
                    col()
                } else {
                    row()
                })
                .w_full()
                .gap(20.0)
                .child(
                    field("name", "agents.name", s, k, disabled)
                        .grow(1.0)
                        .min_w(0.0),
                )
                .child(
                    field("displayName", "agents.displayName", s, k, disabled)
                        .grow(1.0)
                        .min_w(0.0),
                ),
            )
            .child(field("description", "agents.description", s, k, disabled));
        let prompt = TextArea::new(&s.agents.fields["systemPrompt"])
            .width(None)
            .rows(10)
            .plain()
            .label(tr("agents.prompt"))
            .on_edit(|s: &mut AppState| s.agents.fields.get_mut("systemPrompt").unwrap())
            .build(k)
            .w_full()
            .h(236.0)
            .disabled(disabled)
            .key("agent-field-systemPrompt");
        detail = detail.child(
            col()
                .w_full()
                .gap(8.0)
                .child(label(tr("agents.prompt"), k))
                .child(
                    col()
                        .w_full()
                        .h(260.0)
                        .padding(12.0)
                        .radius(8.0)
                        .border(1.0, k.c.border_weak)
                        .fill(k.c.bg_base)
                        .child(prompt),
                ),
        );
        let mut tool_rows = col().w_full().gap(12.0);
        for chunk in TOOLS.chunks(4) {
            let mut line = row().gap(14.0);
            for tool in chunk {
                let tool = *tool;
                let active = s.agents.draft["tools"]
                    .as_array()
                    .is_some_and(|items| items.iter().any(|item| item == tool));
                line = line.child(
                    row()
                        .gap(6.0)
                        .center_y()
                        .hit()
                        .focusable(true)
                        .role("checkbox")
                        .checked(active)
                        .label(tool)
                        .disabled(disabled)
                        .on_press(move |s: &mut AppState| {
                            let mut values = s.agents.draft["tools"]
                                .as_array()
                                .cloned()
                                .unwrap_or_default();
                            if active {
                                values.retain(|value| value != tool);
                            } else {
                                values.push(tool.into());
                            }
                            s.agents.draft["tools"] = values.into();
                        })
                        .child(label(if active { "☑" } else { "☐" }, k))
                        .child(label(tool, k))
                        .key(format!("agent-tool-{tool}")),
                );
            }
            tool_rows = tool_rows.child(line);
        }
        tool_rows = tool_rows
            .child(toggle("loadSkills", "agents.loadSkills", s, k, disabled))
            .child(toggle(
                "loadExtensions",
                "agents.loadExtensions",
                s,
                k,
                disabled,
            ));
        detail = detail.child(group("tools", "agents.tools", s, k, tool_rows));
        let mut model_body = col().w_full().gap(16.0);
        for name in ["model", "fallbackModel"] {
            model_body = model_body.child(
                col()
                    .w_full()
                    .gap(8.0)
                    .child(label(
                        tr(if name == "model" {
                            "agents.model"
                        } else {
                            "agents.fallbackModel"
                        }),
                        k,
                    ))
                    .child(crate::model_picker::view(
                        s,
                        k,
                        layers,
                        crate::model_picker::Target::Agent(name),
                        disabled,
                    )),
            );
        }
        let thinking = options(&[
            ("", "agents.inherit"),
            ("off", "off"),
            ("minimal", "minimal"),
            ("low", "low"),
            ("medium", "medium"),
            ("high", "high"),
            ("xhigh", "xhigh"),
            ("max", "max"),
        ]);
        model_body = model_body
            .child(choice(
                "thinking",
                "agents.thinking",
                thinking,
                s,
                k,
                layers,
                disabled,
            ))
            .child(field("maxTurns", "agents.maxTurns", s, k, disabled));
        detail = detail.child(group("model", "agents.model", s, k, model_body));
        detail = detail
            .child(toggle(
                "inheritContext",
                "agents.inheritContext",
                s,
                k,
                disabled,
            ))
            .child(toggle(
                "runInBackground",
                "agents.background",
                s,
                k,
                disabled,
            ));
        let advanced = col()
            .w_full()
            .gap(16.0)
            .child(choice(
                "promptMode",
                "agents.promptMode",
                options(&[
                    ("append", "agents.promptAppend"),
                    ("replace", "agents.promptReplace"),
                    ("agents-only", "agents.promptAgentsOnly"),
                ]),
                s,
                k,
                layers,
                disabled,
            ))
            .child(choice(
                "isolation",
                "agents.isolation",
                options(&[
                    ("", "agents.callerDefault"),
                    ("off", "agents.isolationOff"),
                    ("worktree", "agents.isolationWorktree"),
                ]),
                s,
                k,
                layers,
                disabled,
            ))
            .child(choice(
                "persistSession",
                "agents.persistSession",
                options(&[
                    ("", "agents.runtimeDefault"),
                    ("true", "agents.persistSessionOn"),
                    ("false", "agents.persistSessionOff"),
                ]),
                s,
                k,
                layers,
                disabled,
            ))
            .child(field(
                "extensionTools",
                "agents.extensionTools",
                s,
                k,
                disabled,
            ))
            .child(field("color", "agents.color", s, k, disabled));
        detail = detail.child(group("advanced", "agents.advanced", s, k, advanced));
    } else if !s.agents.runtime.open {
        detail = detail.child(label(tr("agents.empty"), k));
    }
    let detail = detail
        .padding(24.0)
        .grow(1.0)
        .min_w(0.0)
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .fill(k.c.bg_base)
        .key("agent-detail-scroll");
    let detail = if s.agents.runtime.open {
        col()
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .min_h(0.0)
            .child(detail)
            .child(crate::agent_runtime::footer(s, k))
    } else {
        detail.h_full()
    };
    let split = row()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(sidebar)
        .child(detail);
    let mut feature = row()
        .w_full()
        .min_h(68.0)
        .padding(20.0)
        .gap(20.0)
        .center_y()
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base)
        .child(
            label(tr("common.agents"), k)
                .font(rune::TextStyle::new(15.0, 600.0))
                .grow(1.0)
                .min_w(0.0),
        );
    if !s.agents.ready && !s.settings.loading {
        feature = feature.child(
            button(
                "agents.refreshProfiles",
                |s| s.show_settings(Section::Agents),
                k,
            )
            .disabled(s.settings.busy)
            .key("agent-refresh"),
        );
    }
    if s.agents.reload {
        feature = feature.child(
            button("agents.reloadSession", |s| s.agent_action("reload"), k)
                .disabled(s.settings.busy)
                .key("agent-feature-reload"),
        );
    }
    col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .child(col().w_full().px(24.0).py(20.0).child(feature))
        .child(split)
}
pub fn overlays(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if s.settings.section != Section::Agents || !s.agents.remove {
        return;
    }
    let body = col()
        .w_full()
        .gap(20.0)
        .child(label(
            tr("agents.deleteConfirm").replace("{name}", string(&s.agents.draft, "displayName")),
            k,
        ))
        .child(
            row()
                .w_full()
                .gap(10.0)
                .child(
                    button("i18n.cancel", |s| s.agents.remove = false, k)
                        .key("agent-delete-cancel"),
                )
                .child(
                    Button::new(tr("agents.delete"))
                        .variant(ButtonVariant::Danger)
                        .on_press(|s: &mut AppState| s.agent_action("remove"))
                        .build(k)
                        .key("agent-delete-confirm"),
                ),
        );
    Dialog::new("agent-delete-dialog", tr("agents.delete"))
        .open(true)
        .fit()
        .width(480.0)
        .click_outside(false)
        .close_label(tr("i18n.cancel"))
        .on_close(|s: &mut AppState| s.agents.remove = false)
        .child(body)
        .build(k, layers);
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    if s.agents.runtime.open {
        return crate::agent_runtime::footer(s, k);
    }
    let mut footer = row()
        .w_full()
        .min_h(72.0)
        .px(24.0)
        .py(12.0)
        .gap(12.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .fill(k.c.bg_base);
    let status = if !s.agents.error.is_empty() {
        s.agents.error.clone()
    } else if s.agents.reload {
        tr("agents.reloadRequired")
    } else {
        s.agents.notice.clone()
    };
    footer = footer.child(
        label(status, k)
            .color(if s.agents.error.is_empty() {
                k.c.text_muted
            } else {
                k.c.danger.fg
            })
            .grow(1.0)
            .min_w(0.0),
    );
    if s.agents.reload {
        footer = footer.child(
            button("agents.reloadSession", |s| s.agent_action("reload"), k)
                .disabled(s.settings.busy)
                .key("agent-reload"),
        );
    }
    if s.agents.creating || writable(&s.agents.draft) {
        footer = footer.child(
            Button::new(tr(if s.settings.busy {
                "agents.saving"
            } else {
                "agents.save"
            }))
            .variant(ButtonVariant::Submit)
            .on_press(|s: &mut AppState| s.agent_action("save"))
            .build(k)
            .h(40.0)
            .disabled(
                !s.agents.ready
                    || s.settings.busy
                    || s.settings.loading
                    || s.agents
                        .fields
                        .get("name")
                        .is_none_or(|field| field.text.trim().is_empty()),
            )
            .min_w(96.0)
            .radius(8.0)
            .fill(k.c.text_accent)
            .key("agent-save"),
        );
    }
    footer
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profile_paths_match_original_builtin_creation_relative_and_unix_home_rules(){
        let mut s=AppState::new();s.agents.edit(&json!({"scope":"builtin","name":"plan"}));assert_eq!(agent_displayed_path(&s),"~/.pi/agent/desktop-agents/plan.md");
        s.agents.creating=true;s.agents.scope="project".into();s.agents.fields.get_mut("name").unwrap().clear();assert_eq!(agent_displayed_path(&s),"./.pi/agents/....md");
        for (scope,path,cwd,expected)in[("project","C:/中文/a.md","C:/中文","./a.md"),("workspace","C:\\中文\\a.md","C:\\中文","./a.md"),("global","/home/user/.pi/a.md","","~/.pi/a.md"),("global","/Users/alice/a.md","","~/a.md"),("global","/Users/","","/Users/"),("global","C:/Users/alice/a.md","","C:/Users/alice/a.md")] {assert_eq!(display_profile_path(&json!({"scope":scope,"filePath":path}),cwd).as_deref(),Some(expected));}
        assert_eq!(display_profile_path(&json!({"scope":"builtin"}),"C:/p"),None);
    }
    #[test]
    fn profile_load_and_refresh_failures_keep_draft_locked_until_retry() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = Section::Agents;
        state.settings.request = 9;
        state.agents.ready = true;
        state.agents.edit(&empty());
        state
            .agents
            .fields
            .get_mut("description")
            .unwrap()
            .replace_text("preserved draft");
        state.agent_changed(Changed {
            request: 8,
            operation: "save",
            result: Ok(json!({"profile":empty()})),
            refreshed: Some(Err("old failure".into())),
        });
        assert!(state.agents.ready);
        state.agent_changed(Changed {
            request: 9,
            operation: "save",
            result: Ok(json!({"profile":empty()})),
            refreshed: Some(Err("read failed".into())),
        });
        assert!(!state.agents.ready);
        state.agent_create(false);
        assert_eq!(state.agents.fields["description"].text, "preserved draft");
        state.agents.loading("other-project");
        assert!(!state.agents.ready);
        assert!(state.agents.fields.is_empty());
        state
            .agents
            .loaded("other-project", &json!({"profiles":[empty()]}), None);
        assert!(state.agents.ready);
        assert!(!writable(&json!({"scope":"workspace","name":"agent"})));
        assert!(!writable(&json!({"scope":"global","name":"../unsafe"})));
    }
    #[test]
    fn names_and_duplicates_match_source_rules() {
        assert!(valid_name("agent-中文") == false);
        assert!(valid_name("A.a_1-2"));
        assert!(!valid_name("../agent"));
        assert!(!valid_name(""));
        assert_eq!(
            copy_name(
                "Agent",
                &json!({"profiles":[{"name":"agent-copy"},{"name":"Agent-copy-2"}]})
            ),
            "Agent-copy-3"
        );
    }
    #[test]
    fn drafts_preserve_hidden_fields_and_validate_without_mutating() {
        let mut state = Agents::default();
        let mut value = empty();
        value["modelIdentityVersion"] = 1.into();
        value["customField"] = "keep".into();
        state.edit(&value);
        state
            .fields
            .get_mut("name")
            .unwrap()
            .replace_text("changed");
        state.fields.get_mut("maxTurns").unwrap().replace_text("0");
        state
            .fields
            .get_mut("extensionTools")
            .unwrap()
            .replace_text(" one, ,two ");
        let saved = state.profile().unwrap();
        assert_eq!(saved["customField"], "keep");
        assert_eq!(saved["modelIdentityVersion"], 1);
        assert_eq!(saved["maxTurns"], 0);
        assert_eq!(saved["extensionTools"], json!(["one", "two"]));
        state.fields.get_mut("maxTurns").unwrap().replace_text("-1");
        assert!(state.profile().is_err());
        assert_eq!(state.draft["name"], "custom-agent");
    }
}
