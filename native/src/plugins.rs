use crate::{
    bridge::{Client, encode_path},
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Dialog, Kit, TextField};
use serde_json::{Value, json};
use std::collections::HashMap;

#[derive(Default)]
pub struct Plugins {
    pub cwd: String,
    pub selected: String,
    pub query: TextEdit,
    pub source: TextEdit,
    pub project: bool,
    pub add: bool,
    pub updates: HashMap<String, Value>,
    pub reload_pending: bool,
    pub remove: Option<Value>,
    pub operation: String,
    pub error: String,
    pub notice: String,
}
pub struct Changed {
    pub request: u64,
    pub operation: String,
    pub target: String,
    pub snapshot: Option<Value>,
    pub result: Result<Value, String>,
}
fn string<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn key(v: &Value) -> String {
    if v["kind"] == "extension" {
        format!("extension\0{}", string(v, "path"))
    } else {
        format!("{}\0{}", string(v, "scope"), string(v, "source"))
    }
}
fn title(v: &Value) -> String {
    ["displayName", "packageName", "name", "source"]
        .iter()
        .find_map(|key| v[*key].as_str())
        .unwrap_or("")
        .into()
}
fn items(data: &Value) -> impl Iterator<Item = &Value> {
    data["packages"].as_array().into_iter().flatten().chain(
        data["standaloneExtensions"]
            .as_array()
            .into_iter()
            .flatten(),
    )
}
fn normalized(value: &str) -> String {
    let original = value.trim();
    let words = original
        .strip_prefix('$')
        .unwrap_or(original)
        .split_whitespace()
        .collect::<Vec<_>>();
    if words.len() == 3 && words[0] == "pi" && words[1] == "install" {
        words[2].into()
    } else {
        original.into()
    }
}
fn validate(data: Value) -> Result<Value, String> {
    if !data["packages"].is_array()
        || !data["standaloneExtensions"].is_array()
        || !data["diagnostics"].is_array()
    {
        return Err("Invalid plugins response".into());
    }
    Ok(data)
}
pub fn runtime(client: &Client, session: &str) -> Value {
    if session.is_empty() {
        return Value::Null;
    }
    client
        .http(
            &format!("/api/agent/{}", encode_path(session)),
            Some(json!({"type":"get_state"})),
        )
        .map(|data| data["data"]["extensionRuntime"].clone())
        .unwrap_or(Value::Null)
}
pub fn load(client: &Client, cwd: &str, session: &str) -> Result<Value, String> {
    let mut data = validate(client.http(&format!("/api/plugins?cwd={}", encode_path(cwd)), None)?)?;
    data["projectTrust"] = client.http(
        &format!("/api/project-trust?cwd={}", encode_path(cwd)),
        None,
    )?;
    data["nativeRuntime"] = runtime(client, session);
    Ok(data)
}
impl Plugins {
    pub fn restore_selection(&mut self, data: &Value, target: &str) {
        if items(data).any(|value| key(value) == target) {
            self.selected = target.into();
        }
    }
    pub fn loaded(&mut self, cwd: &str, data: &Value) {
        if self.cwd != cwd {
            *self = Self::default();
            self.cwd = cwd.into();
        }
        if !items(data).any(|value| key(value) == self.selected) {
            self.selected = items(data).next().map(key).unwrap_or_default();
        }
        if data["projectResourcesLoaded"] == false {
            self.project = false;
        }
    }
}
fn runtime_state(pkg: &Value, runtime: &Value) -> &'static str {
    if runtime.is_null() {
        return "unknown";
    }
    let paths = pkg["resources"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|resource| resource["kind"] == "extension")
        .map(|resource| {
            string(resource, "path")
                .replace('\\', "/")
                .trim_end_matches('/')
                .to_lowercase()
        })
        .collect::<Vec<_>>();
    let same = |value: &str| {
        paths.contains(
            &value
                .replace('\\', "/")
                .trim_end_matches('/')
                .to_lowercase(),
        )
    };
    if runtime["errors"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|entry| same(string(entry, "path")))
    {
        return "error";
    }
    if !paths.is_empty()
        && paths.iter().all(|path| {
            runtime["loaded"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|entry| {
                    ["path", "resolvedPath"].iter().any(|field| {
                        entry[*field].as_str().is_some_and(|value| {
                            value
                                .replace('\\', "/")
                                .trim_end_matches('/')
                                .to_lowercase()
                                == *path
                        })
                    })
                })
        })
    {
        "loaded"
    } else {
        "pending"
    }
}
impl AppState {
    pub fn plugins_select(&mut self, target: String) {
        if self.settings.busy {
            return;
        }
        self.plugins.selected = target;
        self.plugins.add = false;
        self.plugins.error.clear();
        self.plugins.notice.clear();
    }
    pub fn plugin_action(&mut self, operation: &'static str) {
        if self.settings.busy
            || self.settings.loading
            || self.client.is_none()
            || self.settings.section != crate::settings::Section::Plugins
        {
            return;
        }
        let target = items(&self.settings.value)
            .find(|value| key(value) == self.plugins.selected)
            .cloned();
        if operation == "install"
            && (normalized(&self.plugins.source.text).is_empty()
                || (self.plugins.project && self.settings.value["projectResourcesLoaded"] == false))
        {
            return;
        }
        if ["enable", "disable", "update", "remove", "check"].contains(&operation)
            && target.is_none()
        {
            return;
        }
        if let Some(pkg) = &target {
            if operation == "remove" && pkg["kind"] == "official" {
                return;
            }
            if ["update", "check"].contains(&operation) && pkg["kind"] != "npm" {
                return;
            }
            if operation == "check" && pkg["canCheckForUpdates"] != true {
                return;
            }
        }
        if operation == "remove" {
            self.plugins.remove = target;
            return;
        }
        self.run_plugin_action(operation, target);
    }
    pub fn confirm_plugin_remove(&mut self) {
        if let Some(target) = self.plugins.remove.take() {
            self.run_plugin_action("remove", Some(target))
        }
    }
    fn run_plugin_action(&mut self, operation: &'static str, target: Option<Value>) {
        if self.settings.busy || self.client.is_none() {
            return;
        }
        if operation == "reload"
            && (self.selected.is_empty() || self.phase == crate::state::Phase::Running)
        {
            return;
        }
        self.settings.busy = true;
        self.settings.error.clear();
        self.plugins.operation = operation.into();
        self.plugins.error.clear();
        self.plugins.notice.clear();
        self.settings.request += 1;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let source = normalized(&self.plugins.source.text);
        let scope = if self.plugins.project {
            "project"
        } else {
            "global"
        };
        let package_list = self.settings.value["packages"].clone();
        let target_key = target.as_ref().map(key).unwrap_or_default();
        self.worker(move |client, emitter| {
            let result = (|| {
                if ["check", "check-all"].contains(&operation) {
                    let mut body = json!({"cwd":cwd});
                    if operation == "check" {
                        let pkg = target.as_ref().unwrap();
                        body["source"] = pkg["source"].clone();
                        body["scope"] = pkg["scope"].clone();
                    }
                    let data = client.http("/api/plugins/check", Some(body))?;
                    if !data["updates"].is_array() {
                        return Err("Invalid plugins update response".into());
                    }
                    return Ok(data);
                }
                if operation == "reload" {
                    client.http(
                        &format!("/api/agent/{}", encode_path(&session)),
                        Some(json!({"type":"reload"})),
                    )?;
                } else if operation == "update-all" {
                    let mut scopes = Vec::new();
                    for pkg in package_list
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|pkg| pkg["kind"] == "npm")
                    {
                        let scope = string(pkg, "scope");
                        if !scopes.contains(&scope) {
                            scopes.push(scope);
                        }
                    }
                    for scope in scopes {
                        client.http(
                            "/api/plugins",
                            Some(json!({"action":"update","cwd":cwd,"scope":scope})),
                        )?;
                    }
                } else {
                    let mut body = json!({"action":operation,"cwd":cwd});
                    if operation == "install" {
                        body["source"] = source.clone().into();
                        body["scope"] = scope.into();
                    } else if let Some(pkg) = target.as_ref() {
                        body["source"] = if pkg["kind"] == "extension" {
                            body["action"] = "remove-extension".into();
                            pkg["path"].clone()
                        } else {
                            pkg["source"].clone()
                        };
                        body["scope"] = pkg["scope"].clone();
                    }
                    client.http("/api/plugins", Some(body))?;
                }
                load(&client, &cwd, &session)
            })();
            let snapshot = if result.is_err() && !operation.starts_with("check") {
                load(&client, &cwd, &session).ok()
            } else {
                None
            };
            emitter.send(Event::Plugin(Changed {
                request,
                operation: operation.into(),
                target: target_key,
                snapshot,
                result,
            }));
        });
    }
    pub fn plugin_changed(&mut self, event: Changed) {
        if event.request != self.settings.request
            || self.settings.section != crate::settings::Section::Plugins
            || !self.settings_open
        {
            return;
        }
        self.settings.busy = false;
        self.plugins.operation.clear();
        if let Some(data) = event.snapshot {
            if event.operation != "reload" && event.operation != "dismiss-migration" {
                self.plugins.reload_pending = true;
            }
            self.plugins.loaded(&self.cwd.text, &data);
            self.settings.value = data;
        }
        match event.result {
            Err(error) => self.plugins.error = error,
            Ok(data) => {
                if event.operation.starts_with("check") {
                    for update in data["updates"].as_array().into_iter().flatten() {
                        self.plugins.updates.insert(key(update), update.clone());
                    }
                    return;
                }
                self.settings.value = data;
                self.plugins.loaded(&self.cwd.text, &self.settings.value);
                if event.operation == "reload" {
                    self.plugins.reload_pending = false;
                } else if event.operation != "dismiss-migration" {
                    self.plugins.reload_pending = true;
                }
                if event.operation == "install" {
                    let source = normalized(&self.plugins.source.text);
                    let path = std::path::Path::new(&source);
                    let absolute = if path.is_absolute() {
                        path.to_path_buf()
                    } else {
                        std::path::Path::new(&self.cwd.text).join(path)
                    };
                    let installed = absolute.canonicalize().ok();
                    if let Some(pkg) = items(&self.settings.value).find(|pkg| {
                        string(pkg, "scope")
                            == if self.plugins.project {
                                "project"
                            } else {
                                "global"
                            }
                            && (string(pkg, "source") == source
                                || string(pkg, "source") == format!("npm:{source}")
                                || string(pkg, "source").ends_with(&source)
                                || installed.as_ref().is_some_and(|path| {
                                    std::path::Path::new(string(pkg, "installedPath"))
                                        .canonicalize()
                                        .as_ref()
                                        .ok()
                                        == Some(path)
                                }))
                    }) {
                        self.plugins.selected = key(pkg);
                    }
                    self.plugins.source = TextEdit::default();
                    self.plugins.add = false;
                }
                if event.operation == "remove" {
                    self.plugins.updates.remove(&event.target);
                    self.plugins.add = self.plugins.selected.is_empty();
                }
                if event.operation == "update" {
                    self.plugins.updates.remove(&event.target);
                }
                if event.operation == "update-all" {
                    self.plugins.updates.clear();
                }
                self.plugins.notice = match event.operation.as_str() {
                    "install" => "i18n.packageInstalled",
                    "remove" => "i18n.packageRemoved",
                    "update" | "update-all" => "i18n.packagesUpdated",
                    "enable" => "i18n.packageEnabled",
                    "disable" => "i18n.packageDisabled",
                    "reload" => "i18n.sessionReloaded",
                    _ => "settingsUi.saved",
                }
                .into();
            }
        }
    }
}
fn button(
    label: &str,
    key: &str,
    primary: bool,
    s: &AppState,
    k: &Kit,
    action: impl Fn(&mut AppState) + 'static,
) -> El {
    let danger = label == "i18n.remove";
    let ink = if primary {
        k.c.text_contrast
    } else if danger {
        k.c.danger.fg
    } else {
        k.c.text_muted
    };
    row()
        .h(40.0)
        .px(12.0)
        .center()
        .radius(8.0)
        .fill(if primary {
            k.c.text_accent
        } else if danger {
            k.c.danger.fg.alpha(0.06)
        } else {
            rune::Color::TRANSPARENT
        })
        .border(
            1.0,
            if primary {
                k.c.text_accent
            } else if danger {
                k.c.danger.fg.alpha(0.35)
            } else {
                k.c.border_weak
            },
        )
        .hover_fill(if primary {
            k.c.text_accent.alpha(0.9)
        } else {
            k.c.hover
        })
        .role("button")
        .label(tr(label))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .hit()
        .on_press(action)
        .disabled(s.settings.busy || s.settings.loading)
        .child(
            text(tr(label))
                .font(rune::TextStyle::new(14.0, if primary { 600.0 } else { 400.0 }).lh(14.0))
                .color(ink),
        )
        .key(key.to_owned())
}
fn muted(value: impl Into<String>, k: &Kit) -> El {
    text(value.into())
        .font(rune::TextStyle::new(14.0, 400.0).lh(22.4))
        .color(k.c.text_muted)
        .wrap()
        .w_full()
}
fn section(label: &str, k: &Kit) -> El {
    text(tr(label))
        .font(rune::TextStyle::new(14.0, 600.0).lh(19.0))
        .color(k.c.text_base)
}
fn info(label: &str, value: impl Into<String>, k: &Kit) -> El {
    col()
        .w_full()
        .gap(8.0)
        .child(text(tr(label)).font(k.ty.ui).color(k.c.text_muted))
        .child(
            text(value.into())
                .font(rune::TextStyle::new(14.0, 400.0).lh(22.4))
                .color(k.c.text_base)
                .wrap()
                .w_full()
                .selectable(true),
        )
}
fn scope_label(value: &Value) -> String {
    tr(if value["scope"] == "project" {
        "skills.scope.project"
    } else {
        "skills.scope.global"
    })
}
fn status(pkg: &Value) -> &'static str {
    match string(pkg, "status") {
        "disabled" => "i18n.disabled",
        "missing" => "i18n.notFound",
        "installed" => "i18n.installed",
        _ => "i18n.configured",
    }
}
fn summary(pkg: &Value) -> String {
    if pkg["disabled"] == true {
        return tr("i18n.disabled");
    }
    let labels = [
        ("extensions", "i18n.extensionShort"),
        ("skills", "i18n.skillShort"),
        ("prompts", "i18n.promptShort"),
        ("themes", "i18n.themeShort"),
    ];
    let pieces = labels
        .into_iter()
        .filter_map(|(field, label)| {
            pkg["counts"][field]
                .as_u64()
                .filter(|count| *count > 0)
                .map(|count| format!("{count} {}", tr(label)))
        })
        .collect::<Vec<_>>();
    if pieces.is_empty() {
        tr("i18n.noResources")
    } else {
        pieces.join(" · ")
    }
}
fn badge(value: String, k: &Kit) -> El {
    row()
        .px(8.0)
        .py(3.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_deep)
        .child(text(value).font(k.ty.small).color(k.c.text_muted))
}
fn card(k: &Kit) -> El {
    col()
        .w_full()
        .padding(20.0)
        .gap(12.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak.alpha(0.55))
        .fill(k.c.bg_base)
}
fn path_row(value: &str, id: &str, k: &Kit) -> El {
    let path = value.to_owned();
    let token = id.to_owned();
    row()
        .w_full()
        .gap(8.0)
        .center_y()
        .child(
            text(path.clone())
                .font(
                    rune::TextStyle::new(14.0, 400.0)
                        .lh(22.4)
                        .family(k.ty.mono.family),
                )
                .color(k.c.text_muted)
                .truncate()
                .grow(1.0)
                .min_w(0.0)
                .help(path.clone()),
        )
        .child(
            row()
                .size(38.0, 38.0)
                .center()
                .radius(8.0)
                .hover_fill(k.c.hover)
                .role("button")
                .label(tr("i18n.copy"))
                .focusable(true)
                .focus_ring(2.0, 2.0, k.c.text_accent)
                .hit()
                .on_press_tx(move |_: &mut AppState, tx| {
                    tx.copy_then(path.clone(), |s: &mut AppState, result, _| match result {
                        Ok(()) => s.plugins.notice = "i18n.copied".into(),
                        Err(error) => s.plugins.error = error.to_string(),
                    });
                })
                .child(rune::icon(&crate::icons::COPY, 16.0).color(k.c.text_muted))
                .key(format!("plugin-copy-{token}")),
        )
}
fn detail(s: &AppState, k: &Kit) -> El {
    let Some(pkg) = items(&s.settings.value).find(|pkg| key(pkg) == s.plugins.selected) else {
        return muted(tr("i18n.selectPackage"), k);
    };
    let standalone = pkg["kind"] == "extension";
    let enabled = if standalone {
        pkg["enabled"] == true
    } else {
        pkg["disabled"] != true
    };
    let mut tags = row()
        .w_full()
        .gap(8.0)
        .flex_wrap()
        .center_y()
        .child(badge(scope_label(pkg), k))
        .child(badge(
            tr(if standalone {
                "i18n.extensions"
            } else {
                match string(pkg, "kind") {
                    "official" => "plugins.kind.official",
                    "npm" => "plugins.kind.npm",
                    _ => "plugins.kind.local",
                }
            }),
            k,
        ));
    tags = tags.child(
        row()
            .gap(8.0)
            .center_y()
            .child(row().size(6.0, 6.0).radius(3.0).fill(if !enabled {
                k.c.text_faint
            } else if pkg["status"] == "missing" {
                k.c.danger.fg
            } else {
                k.c.text_accent
            }))
            .child(
                text(tr(if standalone && !enabled {
                    "i18n.disabled"
                } else {
                    status(pkg)
                }))
                .font(k.ty.ui)
                .color(if enabled {
                    k.c.text_accent
                } else {
                    k.c.text_muted
                }),
            ),
    );
    if pkg["filtered"] == true {
        tags = tags.child(badge(tr("i18n.filtered"), k));
    }
    let header = row()
        .w_full()
        .gap(16.0)
        .center_y()
        .child(
            row()
                .size(48.0, 48.0)
                .center()
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.bg_deep)
                .child(rune::icon(&crate::icons::PLUG, 24.0).color(k.c.text_accent)),
        )
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(8.0)
                .child(
                    text(title(pkg))
                        .font(rune::TextStyle::new(20.0, 600.0).lh(28.0))
                        .color(k.c.text_base)
                        .wrap()
                        .w_full(),
                )
                .child(tags),
        )
        .child(if standalone {
            col()
        } else {
            crate::general::switch(
                enabled,
                if enabled {
                    "i18n.disablePackage"
                } else {
                    "i18n.enablePackage"
                },
                k,
            )
            .disabled(s.settings.busy)
            .key("plugin-enabled")
            .on_press(move |s: &mut AppState| {
                s.plugin_action(if enabled { "disable" } else { "enable" })
            })
        });
    let mut heading = card(k).padding(24.0).child(header);
    if !standalone {
        heading = heading.child(muted(summary(pkg), k));
    }
    let mut actions = row().w_full().gap(8.0).flex_wrap();
    if pkg["kind"] == "npm" {
        let update = s.plugins.updates.get(&key(pkg));
        let available = update.is_some_and(|v| v["state"] == "update-available");
        let check = pkg["canCheckForUpdates"] == true;
        actions = actions.child(button(
            if available || !check {
                "i18n.update"
            } else {
                "i18n.check"
            },
            "plugin-update",
            available,
            s,
            k,
            move |s| {
                s.plugin_action(if available || !check {
                    "update"
                } else {
                    "check"
                })
            },
        ));
    }
    if !standalone {
        actions = actions.child(
            button("i18n.reloadSession", "plugin-reload", false, s, k, |s| {
                s.plugin_action("reload")
            })
            .disabled(
                s.settings.busy
                    || s.settings.loading
                    || s.selected.is_empty()
                    || s.phase == crate::state::Phase::Running,
            ).opacity(if s.settings.busy || s.settings.loading || s.selected.is_empty() || s.phase==crate::state::Phase::Running{0.45}else{1.0}),
        );
    }
    if pkg["kind"] != "official" {
        actions = actions.child(button("i18n.remove", "plugin-remove", false, s, k, |s| {
            s.plugin_action("remove")
        }));
    }
    heading = heading.child(actions);
    let mut basic = card(k).child(section("mcp.basicInfo", k)).child(
        row()
            .w_full()
            .gap(24.0)
            .child(
                info(
                    if standalone {
                        "i18n.status"
                    } else {
                        "i18n.package"
                    },
                    if standalone {
                        tr(if enabled {
                            "i18n.configured"
                        } else {
                            "i18n.disabled"
                        })
                    } else {
                        pkg["packageName"].as_str().unwrap_or("—").into()
                    },
                    k,
                )
                .w(0.0)
                .grow(1.0),
            )
            .child(info("mcp.scope", scope_label(pkg), k).w(0.0).grow(1.0)),
    );
    if !standalone {
        basic = basic
            .child(
                col()
                    .w_full()
                    .gap(8.0)
                    .child(
                        text(tr("automode.effectiveSource"))
                            .font(k.ty.ui)
                            .color(k.c.text_muted),
                    )
                    .child(path_row(string(pkg, "source"), "source", k)),
            )
            .child(
                row()
                    .w_full()
                    .gap(24.0)
                    .child(
                        info(
                            "i18n.version",
                            format!(
                                "{}{}",
                                pkg["version"].as_str().unwrap_or("—"),
                                pkg["configuredVersion"]
                                    .as_str()
                                    .map(|v| format!(" · {v}"))
                                    .unwrap_or_default()
                            ),
                            k,
                        )
                        .w(0.0)
                        .grow(1.0),
                    )
                    .child(info("i18n.resources", summary(pkg), k).w(0.0).grow(1.0)),
            );
        if let Some(update) = s.plugins.updates.get(&key(pkg)) {
            basic = basic.child(muted(
                match string(update, "state") {
                    "update-available" => tr("i18n.updateAvailable"),
                    "up-to-date" => tr("i18n.upToDate"),
                    "unsupported" => tr("i18n.automaticChecksUnavailable"),
                    _ => string(update, "message").to_owned(),
                },
                k,
            ));
        }
    }
    let installed = if standalone {
        string(pkg, "path")
    } else {
        pkg["installedPath"].as_str().unwrap_or("—")
    };
    let mut content = col().w_full().gap(24.0).child(heading).child(basic).child(
        card(k)
            .child(section("i18n.installedPath", k))
            .child(path_row(installed, "installed", k)),
    );
    if !standalone {
        content = content
            .child(
                card(k)
                    .child(section("i18n.cwd", k))
                    .child(path_row(&s.cwd.text, "cwd", k)),
            )
            .child(
                card(k).child(section("plugins.runtime.title", k)).child(
                    row()
                        .w_full()
                        .gap(24.0)
                        .child(
                            info(
                                "plugins.runtime.enabled",
                                tr(if enabled {
                                    "plugins.local.enabled"
                                } else {
                                    "i18n.disabled"
                                }),
                                k,
                            )
                            .w(0.0)
                            .grow(1.0),
                        )
                        .child(
                            info(
                                "plugins.runtime.session",
                                tr(format!(
                                    "plugins.runtime.{}",
                                    runtime_state(pkg, &s.settings.value["nativeRuntime"])
                                )),
                                k,
                            )
                            .w(0.0)
                            .grow(1.0),
                        ),
                ),
            );
        let mut resources = card(k).child(section("i18n.resolvedResources", k));
        let mut found = false;
        for (kind, label) in [
            ("extension", "i18n.extensions"),
            ("skill", "i18n.skills"),
            ("prompt", "i18n.prompts"),
            ("theme", "i18n.themes"),
        ] {
            let group = pkg["resources"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|v| v["kind"] == kind)
                .collect::<Vec<_>>();
            if group.is_empty() {
                continue;
            }
            found = true;
            resources = resources.child(
                text(format!("{} {}", tr(label), group.len()))
                    .font(k.ty.small)
                    .color(k.c.text_muted),
            );
            for (i, resource) in group.into_iter().enumerate() {
                resources = resources.child(
                    col()
                        .w_full()
                        .gap(8.0)
                        .child(
                            text(string(resource, "name"))
                                .font(k.ty.ui_medium)
                                .color(k.c.text_base)
                                .wrap()
                                .w_full(),
                        )
                        .child(path_row(
                            string(resource, "path"),
                            &format!("resource-{kind}-{i}"),
                            k,
                        )),
                );
            }
        }
        if !found {
            resources = resources.child(muted(
                tr(if enabled {
                    "i18n.noResolvedResources"
                } else {
                    "i18n.packageDisabled"
                }),
                k,
            ));
        }
        content = content.child(resources);
    }
    content
}
pub fn view(s: &AppState, k: &Kit) -> El {
    let mut list = col().w_full().gap(0.0).px(12.0).py(8.0);
    let search = s.plugins.query.text.trim().to_lowercase();
    let mut count = 0;
    if !s.settings.loading {
        for (kind, label) in [
            ("official", "plugins.kind.official"),
            ("local", "plugins.kind.local"),
            ("npm", "plugins.kind.npm"),
        ] {
            let group = items(&s.settings.value)
                .enumerate()
                .filter(|(_, pkg)| {
                    (pkg["kind"] == kind || (kind == "local" && pkg["kind"] == "extension"))
                        && (search.is_empty()
                            || [
                                "displayName",
                                "packageName",
                                "source",
                                "installedPath",
                                "name",
                                "path",
                            ]
                            .iter()
                            .any(|field| string(pkg, field).to_lowercase().contains(&search)))
                })
                .collect::<Vec<_>>();
            if group.is_empty() {
                continue;
            }
            count += group.len();
            list = list.child(
                text(format!("{} ({})", tr(label), group.len()))
                    .font(rune::TextStyle::new(12.0, 600.0).lh(18.0))
                    .color(k.c.text_muted)
                    .padding(8.0),
            );
            for (_index, pkg) in group {
                let target = key(pkg);
                let selected = !s.plugins.add && target == s.plugins.selected;
                let disabled = if pkg["kind"] == "extension" {
                    pkg["enabled"] != true
                } else {
                    pkg["disabled"] == true
                };
                list = list.child(
                    row()
                        .w_full()
                        .h(38.0)
                        .px(8.0)
                        .gap(8.0)
                        .center_y()
                        .radius(8.0)
                        .fill(if selected {
                            crate::general::surface(s, k).mix(k.c.text_accent, 0.09)
                        } else {
                            k.c.bg_deep.alpha(0.0)
                        })
                        .hover_fill(k.c.hover)
                        .focusable(true)
                        .focus_ring(2.0, -2.0, k.c.text_accent)
                        .role("button")
                        .label(title(pkg))
                        .hit()
                        .disabled(s.settings.busy)
                        .on_press(move |s: &mut AppState| s.plugins_select(target.clone()))
                        .child(row().size(6.0, 6.0).radius(3.0).fill(if disabled {
                            k.c.text_faint
                        } else if pkg["status"] == "missing" {
                            k.c.danger.fg
                        } else {
                            k.c.text_accent
                        }))
                        .child(
                            text(title(pkg))
                                .font(k.ty.ui)
                                .color(if disabled {
                                    k.c.text_muted
                                } else {
                                    k.c.text_base
                                })
                                .truncate()
                                .grow(1.0)
                                .min_w(0.0),
                        )
                        .child(badge(scope_label(pkg), k))
                        .key(format!("plugin-{}", encode_path(&key(pkg)))),
                );
            }
        }
    }
    if s.settings.loading {
        list = list.child(muted(tr("i18n.loading"), k));
    } else if count == 0 {
        list = list.child(muted(
            tr(if search.is_empty() {
                "i18n.noPlugins"
            } else {
                "i18n.noResults"
            }),
            k,
        ));
    }
    let sidebar =
        col()
            .w(240.0)
            .h_full()
            .min_h(0.0)
            .fill(k.c.bg_deep)
            .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
            .child(
                TextField::new(
                    format!("{} {}", tr("i18n.search"), tr("common.plugins")),
                    &s.plugins.query,
                )
                .hide_label()
                .placeholder(tr("i18n.search"))
                .on_edit(|s: &mut AppState| &mut s.plugins.query)
                .build(k)
                .w_full()
                .px(12.0)
                .pt(16.0)
                .pb(8.0)
                .key("plugin-search"),
            )
            .child(
                col()
                    .w_full()
                    .grow(1.0)
                    .min_h(0.0)
                    .scroll(ScrollSpec::default())
                    .child(list)
                    .key("plugin-list-scroll"),
            )
            .child(
                col()
                    .w_full()
                    .padding(6.0)
                    .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
                    .child(
                        row()
                            .w_full()
                            .h(44.0)
                            .px(10.0)
                            .gap(8.0)
                            .center_y()
                            .radius(8.0)
                            .fill(if s.plugins.add {
                                k.c.text_accent.alpha(0.09)
                            } else {
                                rune::Color::TRANSPARENT
                            })
                            .hover_fill(k.c.hover)
                            .role("button")
                            .label(tr("i18n.addPlugin"))
                            .focusable(true)
                            .hit()
                            .disabled(s.settings.busy)
                            .on_press_tx(|s: &mut AppState, tx| {
                                s.plugins.add = true;
                                s.plugins.error.clear();
                                s.plugins.notice.clear();
                                tx.focus("plugin-source", false);
                            })
                            .child(
                                rune::icon(&crate::icons::PLUS, 14.0).color(if s.plugins.add {
                                    k.c.text_accent
                                } else {
                                    k.c.text_muted
                                }),
                            )
                            .child(text(tr("i18n.addPlugin")).font(k.ty.ui).color(
                                if s.plugins.add {
                                    k.c.text_accent
                                } else {
                                    k.c.text_muted
                                },
                            ))
                            .key("plugin-add"),
                    ),
            );
    let content = if s.plugins.add {
        let mut body = col()
            .w_full()
            .gap(24.0)
            .child(
                row()
                    .w_full()
                    .gap(8.0)
                    .center_y()
                    .child(
                        text(tr("i18n.addPlugin"))
                            .font(rune::TextStyle::new(20.0, 600.0).lh(28.0))
                            .color(k.c.text_base)
                            .grow(1.0),
                    )
                    .child(
                        text("pi.dev/packages ↗")
                            .font(k.ty.ui)
                            .color(k.c.text_accent)
                            .role("link")
                            .label("pi.dev/packages")
                            .focusable(true)
                            .hit()
                            .on_press_tx(|_: &mut AppState, tx| {
                                let _ = tx.open_url("https://pi.dev/packages");
                            }),
                    ),
            )
            .child(muted(
                if s.plugins.project {
                    format!("{}/.pi/npm", s.cwd.text)
                } else {
                    "~/.pi/agent/npm".into()
                },
                k,
            ))
            .child(
                col()
                    .w_full()
                    .gap(4.0)
                    .child(
                        text(tr("automode.effectiveSource"))
                            .font(k.ty.ui)
                            .color(k.c.text_muted),
                    )
                    .child(
                        TextField::new(tr("automode.effectiveSource"), &s.plugins.source)
                            .hide_label()
                            .placeholder("npm:@scope/package")
                            .on_edit(|s: &mut AppState| &mut s.plugins.source)
                            .on_submit(|s: &mut AppState, _| s.plugin_action("install"))
                            .build(k)
                            .w_full()
                            .disabled(s.settings.busy)
                            .key("plugin-source"),
                    ),
            );
        let mut scopes = row()
            .h(40.0)
            .radius(8.0)
            .clip_rounded(8.0)
            .border(1.0, k.c.border_weak);
        for project in [false, true] {
            let selected = s.plugins.project == project;
            let label = tr(if project {
                "skills.scope.project"
            } else {
                "skills.scope.global"
            });
            scopes = scopes.child(
                row()
                    .h(40.0)
                    .px(14.0)
                    .center()
                    .fill(if selected {
                        k.c.text_accent.alpha(0.09)
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .hover_fill(k.c.hover)
                    .role("button")
                    .label(label.clone())
                    .role("radio")
                    .checked(selected)
                    .focusable(true)
                    .hit()
                    .disabled(
                        s.settings.busy
                            || project && s.settings.value["projectResourcesLoaded"] == false,
                    )
                    .on_press(move |s: &mut AppState| s.plugins.project = project)
                    .child(
                        text(label)
                            .font(rune::TextStyle::new(
                                14.0,
                                if selected { 600.0 } else { 400.0 },
                            ))
                            .color(k.c.text_muted),
                    )
                    .key(if project {
                        "plugin-scope-project"
                    } else {
                        "plugin-scope-global"
                    }),
            );
        }
        body = body.child(
            row()
                .w_full()
                .gap(12.0)
                .center_y()
                .child(scopes)
                .child(row().grow(1.0))
                .child(
                    button("i18n.install", "plugin-install", true, s, k, |s| {
                        s.plugin_action("install")
                    })
                    .h(40.0)
                    .disabled(
                        s.settings.busy
                            || s.settings.loading
                            || s.plugins.source.text.trim().is_empty(),
                    ),
                ),
        );
        for example in [
            "npm:@scope/pi-plugin",
            "git:https://github.com/user/repo",
            "/absolute/path/to/plugin",
        ] {
            body = body.child(
                row()
                    .w_full()
                    .min_h(38.0)
                    .px(12.0)
                    .py(10.0)
                    .radius(8.0)
                    .border(1.0, k.c.border_weak)
                    .hover_fill(k.c.hover)
                    .role("button")
                    .label(example)
                    .focusable(true)
                    .hit()
                    .disabled(s.settings.busy)
                    .on_press(move |s: &mut AppState| s.plugins.source = TextEdit::new(example))
                    .child(
                        text(example)
                            .font(rune::TextStyle::new(14.0, 400.0).mono().lh(16.8))
                            .color(k.c.text_muted)
                            .wrap()
                            .w_full(),
                    ),
            );
        }
        body
    } else if s.settings.loading {
        col()
    } else {
        detail(s, k)
    };
    let mut layout = col().w_full().grow(1.0).min_h(0.0).fill(k.c.bg_deep).child(
        row().w_full().grow(1.0).min_h(0.0).child(sidebar).child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .h_full()
                .scroll(ScrollSpec::default())
                .padding(24.0)
                .child(content)
                .key("plugin-detail-scroll"),
        ),
    );
    if let Some(errors) = s.settings.value["nativeRuntime"]["errors"]
        .as_array()
        .filter(|v| !v.is_empty())
    {
        let mut messages = col().w_full().gap(4.0);
        for failure in errors {
            messages = messages.child(
                text(format!(
                    "{}\n{}",
                    string(failure, "path"),
                    string(failure, "error")
                ))
                .font(k.ty.small)
                .color(k.c.danger.fg)
                .wrap()
                .w_full()
                .selectable(true),
            );
        }
        layout = layout.child(
            col()
                .w_full()
                .max_h(80.0)
                .scroll(ScrollSpec::default())
                .padding(8.0)
                .role("alert")
                .child(messages),
        );
    }
    layout
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let error = if !s.plugins.error.is_empty() {
        &s.plugins.error
    } else {
        &s.settings.error
    };
    let mut info = if !error.is_empty() {
        text(error.clone())
            .font(k.ty.small)
            .color(k.c.danger.fg)
            .wrap()
            .role("alert")
    } else if s.settings.loading || s.settings.busy {
        text(tr(if s.settings.loading {
            "i18n.loading"
        } else {
            match s.plugins.operation.as_str() {
                "reload" => "i18n.reloading",
                "install" => "i18n.installing",
                "remove" => "i18n.removing",
                "update" | "update-all" => "i18n.updating",
                "check" | "check-all" => "i18n.checking",
                _ => "i18n.saving",
            }
        }))
        .font(k.ty.small)
        .color(k.c.text_muted)
        .role("status")
    } else if !s.plugins.notice.is_empty() {
        muted(tr(&s.plugins.notice), k)
    } else {
        let totals = &s.settings.value["totals"];
        muted(
            format!(
                "{} ext · {} skills · {} prompts · {} themes",
                totals["extensions"].as_u64().unwrap_or(0),
                totals["skills"].as_u64().unwrap_or(0),
                totals["prompts"].as_u64().unwrap_or(0),
                totals["themes"].as_u64().unwrap_or(0)
            ),
            k,
        )
    };
    let available = s
        .plugins
        .updates
        .values()
        .filter(|v| v["state"] == "update-available")
        .count();
    let mut actions = row().gap(8.0).flex_wrap();
    if s.plugins.reload_pending && !s.selected.is_empty() {
        actions = actions.child(
            button("i18n.reloadSession", "plugins-reload", false, s, k, |s| {
                s.plugin_action("reload")
            })
            .disabled(
                s.settings.busy || s.settings.loading || s.phase == crate::state::Phase::Running,
            ),
        );
    }
    let selected = items(&s.settings.value).find(|pkg| key(pkg) == s.plugins.selected);
    if selected.is_some_and(|pkg| pkg["kind"] == "npm")
        && items(&s.settings.value).any(|pkg| pkg["canCheckForUpdates"] == true)
    {
        actions = actions.child(button(
            if available > 0 {
                "i18n.updateAllPlugins"
            } else {
                "i18n.checkUpdates"
            },
            "plugins-check-all",
            available > 0,
            s,
            k,
            move |s| {
                s.plugin_action(if available > 0 {
                    "update-all"
                } else {
                    "check-all"
                })
            },
        ));
    }
    if s.settings.value["migrationNotice"].is_string() {
        info = muted(tr("plugins.migration"), k);
        actions = actions.child(button("common.ok", "plugins-dismiss", false, s, k, |s| {
            s.plugin_action("dismiss-migration")
        }));
    }
    if error.is_empty() && !s.settings.busy && s.plugins.notice.is_empty() {
        if let Some(diagnostics) = s.settings.value["diagnostics"]
            .as_array()
            .filter(|values| !values.is_empty())
        {
            info = text(crate::i18n::format(
                "message.diagnostics",
                &[("count", &diagnostics.len().to_string())],
            ))
            .font(k.ty.small)
            .color(k.c.text_muted)
            .help(
                diagnostics
                    .iter()
                    .map(|entry| string(entry, "message"))
                    .collect::<Vec<_>>()
                    .join("\n"),
            );
        }
    }
    let actions = actions.child(button(
        "i18n.refresh",
        "settings-refresh",
        false,
        s,
        k,
        |s| s.show_settings(crate::settings::Section::Plugins),
    ));
    row()
        .w_full()
        .min_h(72.0)
        .padding(14.0)
        .gap(16.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .fill(crate::general::surface(s, k))
        .child(col().grow(1.0).min_w(0.0).child(info))
        .child(actions)
}
pub fn confirmation(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let Some(pkg) = &s.plugins.remove else { return };
    let body = col()
        .w_full()
        .gap(16.0)
        .child(muted(
            format!(
                "{} {}?\n{}",
                tr("i18n.remove"),
                title(pkg),
                tr(if pkg["kind"] == "npm" {
                    "plugins.remove.npm"
                } else {
                    "plugins.remove.local"
                })
            ),
            k,
        ))
        .child(
            row()
                .w_full()
                .gap(8.0)
                .child(button(
                    "i18n.cancel",
                    "plugin-remove-cancel",
                    false,
                    s,
                    k,
                    |s| s.plugins.remove = None,
                ))
                .child(button(
                    "i18n.remove",
                    "plugin-remove-confirm",
                    true,
                    s,
                    k,
                    AppState::confirm_plugin_remove,
                )),
        );
    Dialog::new("plugin-remove-dialog", tr("i18n.remove"))
        .open(true)
        .fit()
        .width(440.0)
        .click_outside(false)
        .close_label(tr("i18n.cancel"))
        .on_close(|s: &mut AppState| s.plugins.remove = None)
        .child(body)
        .build(k, layers);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pasted_install_commands_only_normalize_exact_sources() {
        assert_eq!(normalized("$ pi install npm:@scope/pkg"), "npm:@scope/pkg");
        assert_eq!(
            normalized("pi install /path with spaces"),
            "pi install /path with spaces"
        );
        assert_eq!(normalized("  C:/中文插件  "), "C:/中文插件");
    }
    #[test]
    fn plugin_runtime_matches_windows_paths_and_keeps_failure_priority() {
        let pkg = json!({"resources":[{"kind":"extension","path":"C:\\Tools\\A.ts"}]});
        let mut rt = json!({"loaded":[{"path":"c:/tools/a.ts"}],"errors":[]});
        assert_eq!(runtime_state(&pkg, &rt), "loaded");
        rt["errors"] = json!([{"path":"C:/tools/a.ts","error":"fixture"}]);
        assert_eq!(runtime_state(&pkg, &rt), "error");
        assert_eq!(runtime_state(&pkg, &Value::Null), "unknown");
    }
    #[test]
    fn stale_plugin_actions_cannot_unlock_or_overwrite_new_settings() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = crate::settings::Section::Plugins;
        state.settings.request = 5;
        state.settings.busy = true;
        state.plugin_changed(Changed {
            request: 4,
            operation: "disable".into(),
            target: "".into(),
            snapshot: None,
            result: Ok(json!({"packages":[]})),
        });
        assert!(state.settings.busy);
        assert!(state.settings.value.is_null());
    }
    #[test]
    fn plugin_detail_and_footer_stay_visible_at_both_window_sizes() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = crate::state::Phase::Idle;
            state.workspace.viewport = [width, 650.0];
            state.settings_open = true;
            state.settings.section = crate::settings::Section::Plugins;
            state.settings.value = json!({"packages":[{"kind":"local","source":"C:/fixture/plugin","scope":"global","packageName":"fixture-plugin","resources":[],"counts":{},"status":"installed"}],"standaloneExtensions":[],"diagnostics":[],"projectResourcesLoaded":true,"totals":{}});
            state.plugins.loaded("C:/fixture", &state.settings.value);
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
            for element in ["plugin-enabled", "plugin-add", "settings-refresh"] {
                let (rect, _) = runtime.presented(element).expect(element);
                assert!(
                    rect[0] >= 0.0
                        && rect[1] >= 88.0
                        && rect[0] + rect[2] <= width
                        && rect[1] + rect[3] <= 634.0,
                    "{element}: {rect:?}"
                );
            }
        }
    }
    #[test]
    fn plugin_detail_real_wheel_moves_while_sidebar_search_has_focus(){
        for width in [900.0,1100.0]{
            let mut state=AppState::new();state.phase=crate::state::Phase::Idle;state.workspace.viewport=[width,650.0];state.settings_open=true;state.settings.section=crate::settings::Section::Plugins;
            state.settings.value=json!({"packages":[{"kind":"npm","source":"npm:registry-fixture","scope":"global","packageName":"registry-fixture","version":"1.1.0","canCheckForUpdates":true,"installedPath":"C:/fixture/npm/node_modules/registry-fixture","resources":[],"counts":{"skills":1},"status":"installed"}],"standaloneExtensions":[],"diagnostics":[],"projectResourcesLoaded":true,"totals":{}});state.plugins.loaded("C:/fixture",&state.settings.value);
            let pkg=items(&state.settings.value).next().unwrap();state.plugins.updates.insert(key(pkg),json!({"source":"npm:registry-fixture","scope":"global","state":"error","message":format!("E503\n{}","registry failure detail\n".repeat(30))}));
            let mut runtime=rune::Runtime::new(state,crate::view::view,(width,650.0),rune::Env::new(false,1.0));for _ in 0..5{runtime.frame(1.0/60.0);}
            runtime.update(|_,tx|tx.focus("plugin-search",true));runtime.frame(0.0);let before=runtime.presented("plugin-update").unwrap().0;let area=runtime.presented("plugin-detail-scroll").unwrap().0;let(x,y)=(area[0]+area[2]*0.75,area[1]+area[3]*0.65);runtime.pointer_move(x,y);runtime.pointer_down(x,y);runtime.pointer_up(x,y);runtime.frame(0.0);runtime.wheel(x,y,-720.0);for _ in 0..90{runtime.frame(1.0/60.0);}
            let after=runtime.presented("plugin-update").map(|value|value.0);assert!(after.is_none_or(|rect|rect[1]<before[1]-30.0),"width={width}, before={before:?}, after={after:?}, area={area:?}");
        }
    }
    #[test]
    fn failed_mutation_keeps_installer_text_and_refreshes_partial_state() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = crate::settings::Section::Plugins;
        state.settings.request = 8;
        state.settings.busy = true;
        state.plugins.cwd = state.cwd.text.clone();
        state.plugins.source = TextEdit::new("npm:fixture");
        state.plugins.add = true;
        state.plugin_changed(Changed {
            request: 8,
            operation: "install".into(),
            target: "".into(),
            snapshot: Some(json!({"packages":[],"standaloneExtensions":[],"diagnostics":[]})),
            result: Err("fixture failed".into()),
        });
        assert!(!state.settings.busy);
        assert_eq!(state.plugins.source.text, "npm:fixture");
        assert!(state.plugins.add);
        assert_eq!(state.plugins.error, "fixture failed");
        assert!(state.plugins.reload_pending);
    }
    #[test]
    fn malformed_list_does_not_look_like_an_empty_success() {
        assert!(validate(json!({"packages":[]})).is_err());
    }
}
