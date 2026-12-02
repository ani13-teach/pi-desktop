use crate::{
    bridge::encode_path,
    i18n::t as tr,
    settings::Section,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Kit, TextInput};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub struct Skills {
    pub query: TextEdit,
    pub search: TextEdit,
    pub selected: String,
    pub add: bool,
    pub project: bool,
    pub results: Vec<Value>,
    pub updates: HashMap<String, Value>,
    pub installed: HashSet<String>,
    pub error: String,
    pub notice: String,
    context: String,
}
pub struct Changed {
    pub request: u64,
    pub operation: &'static str,
    pub target: Value,
    pub result: Result<Value, String>,
    pub refreshed: Option<Result<Value, String>>,
}
fn string<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn items(data: &Value) -> impl Iterator<Item = &Value> {
    data["skills"].as_array().into_iter().flatten()
}
fn scope(item: &Value) -> &'static str {
    let declared = item["install"]["scope"]
        .as_str()
        .or_else(|| item["sourceInfo"]["scope"].as_str())
        .unwrap_or("");
    let source = string(&item["sourceInfo"], "source");
    if declared == "project" || source == "project" {
        "project"
    } else if ["global", "user"].contains(&declared) || ["global", "user"].contains(&source) {
        "global"
    } else {
        "path"
    }
}
fn update_key(item: &Value) -> String {
    format!(
        "{}\0{}",
        string(&item["install"], "scope"),
        string(&item["install"], "package")
    )
}
fn source(item: &Value) -> &str {
    if item["install"]["skillsShUrl"].is_string() {
        "skills.sh"
    } else {
        item["install"]["sourceType"]
            .as_str()
            .or_else(|| item["sourceInfo"]["source"].as_str())
            .filter(|value| !["user", "project", "global", "path"].contains(value))
            .unwrap_or("")
    }
}
fn matches(item: &Value, query: &str) -> bool {
    let query = query.trim().to_lowercase();
    query.is_empty()
        || [
            string(item, "name"),
            string(item, "description"),
            string(item, "filePath"),
            string(&item["sourceInfo"], "source"),
            string(&item["install"], "package"),
        ]
        .iter()
        .any(|value| value.to_lowercase().contains(&query))
}
impl Skills {
    pub fn loaded(&mut self, cwd: &str, value: &Value) {
        if self.context != cwd {
            *self = Self::default();
            self.context = cwd.into();
        }
        if !items(value).any(|item| string(item, "filePath") == self.selected) {
            self.selected = items(value)
                .find(|item| item["disableModelInvocation"] != true)
                .or_else(|| items(value).next())
                .map(|item| string(item, "filePath").to_owned())
                .unwrap_or_default();
        }
    }
}
impl AppState {
    pub fn skill_action(&mut self, operation: &'static str, target: Value) {
        if self.settings.section != Section::Skills
            || !self.settings_open
            || self.settings.loading
            || self.settings.busy
            || self.client.is_none()
        {
            return;
        }
        let mut body = json!({"cwd":self.cwd.text});
        let (method, url) = match operation {
            "search" => {
                let query = self.skills.search.text.trim();
                if query.is_empty() {
                    return;
                }
                body = json!({"query":query});
                ("POST", "/api/skills/search")
            }
            "install" => {
                let package = target.as_str().unwrap_or("");
                if package.is_empty()
                    || self.skills.project && self.settings.value["projectResourcesLoaded"] == false
                {
                    return;
                }
                body["package"] = package.into();
                body["scope"] = if self.skills.project {
                    "project"
                } else {
                    "global"
                }
                .into();
                ("POST", "/api/skills/install")
            }
            "toggle" => {
                if string(&target, "filePath").is_empty() {
                    return;
                }
                body = json!({"filePath":target["filePath"],"disableModelInvocation":target["disableModelInvocation"]!=true});
                ("PATCH", "/api/skills")
            }
            "check" | "update" => {
                if target.is_object() {
                    if !target["install"].is_object() {
                        return;
                    }
                    body["package"] = target["install"]["package"].clone();
                    body["scope"] = target["install"]["scope"].clone();
                } else if operation == "update" {
                    return;
                }
                if operation == "check" {
                    ("POST", "/api/skills/check")
                } else {
                    ("POST", "/api/skills/update")
                }
            }
            _ => return,
        };
        self.settings.busy = true;
        self.settings.request += 1;
        let request = self.settings.request;
        self.skills.error.clear();
        self.skills.notice = match operation {
            "search" => "i18n.searching",
            "install" => "i18n.installing",
            "toggle" => "i18n.saving",
            "check" => "i18n.checking",
            _ => "i18n.updating",
        }
        .into();
        if operation == "search" {
            self.skills.results.clear();
        }
        let cwd = self.cwd.text.clone();
        self.worker(move |client, emitter| {
            let result = client
                .http_method(method, url, Some(body))
                .and_then(|value| {
                    let valid = match operation {
                        "search" => value["results"].is_array(),
                        "check" => value["updates"].is_array(),
                        _ => value["success"] == true,
                    };
                    if valid {
                        Ok(value)
                    } else {
                        Err("Invalid skill response".into())
                    }
                });
            let refreshed =
                if result.is_ok() && ["install", "update", "toggle"].contains(&operation) {
                    Some(client.http(&format!("/api/skills?cwd={}", encode_path(&cwd)), None))
                } else {
                    None
                };
            emitter.send(Event::Skill(Changed {
                request,
                operation,
                target,
                result,
                refreshed,
            }));
        });
    }
    pub fn skill_changed(&mut self, event: Changed) {
        if event.request != self.settings.request
            || self.settings.section != Section::Skills
            || !self.settings_open
        {
            return;
        }
        self.settings.busy = false;
        self.skills.notice.clear();
        match event.result {
            Err(error) => self.skills.error = error,
            Ok(value) => {
                match event.operation {
                    "search" => {
                        self.skills.results =
                            value["results"].as_array().cloned().unwrap_or_default();
                        if self.skills.results.is_empty() {
                            self.skills.notice = "i18n.noSkills".into();
                        }
                    }
                    "check" => {
                        for update in value["updates"].as_array().into_iter().flatten() {
                            self.skills.updates.insert(
                                format!(
                                    "{}\0{}",
                                    string(update, "scope"),
                                    string(update, "package")
                                ),
                                update.clone(),
                            );
                        }
                    }
                    "install" => {
                        self.skills.installed.insert(format!(
                            "{}:{}",
                            if self.skills.project {
                                "project"
                            } else {
                                "global"
                            },
                            event.target.as_str().unwrap_or("")
                        ));
                        self.skills.notice = "i18n.installed".into();
                    }
                    "toggle" => self.skills.notice = "i18n.saved".into(),
                    "update" => {
                        let version = value["skill"]["install"]["versionHash"].clone();
                        let install = &event.target["install"];
                        self.skills.updates.insert(update_key(&event.target),json!({"package":install["package"],"scope":install["scope"],"state":"up-to-date","currentVersion":version,"latestVersion":version}));
                    }
                    _ => {}
                }
                if let Some(refreshed) = event.refreshed {
                    match refreshed {
                        Ok(mut value) if value["skills"].is_array() => {
                            value["projectTrust"] = self.settings.value["projectTrust"].clone();
                            self.skills.loaded(&self.cwd.text, &value);
                            self.settings.value = value;
                        }
                        Ok(_) => self.skills.error = "Invalid skills response".into(),
                        Err(error) => self.skills.error = error,
                    }
                }
            }
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value.into())
        .font(rune::TextStyle::new(14.0, 400.0).lh(22.4))
        .color(k.c.text_muted)
        .wrap()
}
fn title(value: &str, k: &Kit) -> El {
    text(tr(value))
        .font(rune::TextStyle::new(14.0, 600.0).lh(19.0))
        .color(k.c.text_base)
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
fn button(
    label_key: &str,
    id: impl Into<String>,
    s: &AppState,
    k: &Kit,
    primary: bool,
    action: impl Fn(&mut AppState) + 'static,
) -> El {
    row()
        .min_h(40.0)
        .px(12.0)
        .center()
        .radius(8.0)
        .fill(if primary {
            k.c.text_accent
        } else {
            rune::Color::TRANSPARENT
        })
        .border(
            1.0,
            if primary {
                k.c.text_accent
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
        .label(tr(label_key))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .hit()
        .disabled(s.settings.busy || s.settings.loading)
        .on_press(action)
        .child(
            text(tr(label_key))
                .font(rune::TextStyle::new(
                    14.0,
                    if primary { 600.0 } else { 400.0 },
                ))
                .color(if primary {
                    k.c.text_contrast
                } else {
                    k.c.text_muted
                }),
        )
        .key(id.into())
}
fn display_path(value: &str, cwd: &str, project: bool) -> String {
    if project && (value == cwd || value.strip_prefix(cwd).is_some_and(|tail| tail.starts_with(['/', '\\']))) {
        return format!("./{}", value[cwd.len()..].trim_start_matches(['/', '\\']));
    }
    let bytes=value.as_bytes();
    let start=if value.starts_with("/Users/"){Some(7)}else if value.starts_with("/home/"){Some(6)}else if bytes.len()>=9 && bytes[0].is_ascii_alphabetic() && bytes[1]==b':' && matches!(bytes[2],b'/'|b'\\') && value[3..].get(..6).is_some_and(|prefix|prefix.eq_ignore_ascii_case("Users/") || prefix.eq_ignore_ascii_case("Users\\")){Some(9)}else{None};
    if let Some(start)=start {
        let end=value[start..].find(['/', '\\']).map(|offset|start+offset).unwrap_or(value.len());
        if end>start{return format!("~{}", &value[end..]);}
    }
    value.into()
}
fn path(value: &str, id: &str, s: &AppState, item: &Value, k: &Kit) -> El {
    let display=display_path(value,&s.cwd.text,scope(item)=="project");
    let value = value.to_owned();
    row()
        .w_full()
        .gap(8.0)
        .center_y()
        .child(
            text(display)
                .font(rune::TextStyle::new(14.0, 400.0).mono().lh(22.4))
                .color(k.c.text_muted)
                .truncate()
                .grow(1.0)
                .min_w(0.0)
                .help(value.clone()),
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
                    tx.copy_then(value.clone(), |s: &mut AppState, result, _| match result {
                        Ok(()) => s.skills.notice = "i18n.copied".into(),
                        Err(error) => s.skills.error = error.to_string(),
                    })
                })
                .child(rune::icon(&crate::icons::COPY, 16.0).color(k.c.text_muted))
                .key(format!("skill-copy-{id}")),
        )
}
fn info(name: &str, value: impl Into<String>, k: &Kit) -> El {
    col()
        .w_full()
        .gap(8.0)
        .child(
            text(tr(name))
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(k.c.text_muted),
        )
        .child(
            label(value, k)
                .color(k.c.text_base)
                .w_full()
                .selectable(true),
        )
}
fn link(url: &str, k: &Kit) -> El {
    link_label(url, &format!("{} ↗", url.trim_start_matches("https://")), k)
}
fn link_label(url: &str, display: &str, k: &Kit) -> El {
    let url = url.to_owned();
    let valid = url::Url::parse(&url).is_ok_and(|value| matches!(value.scheme(), "http" | "https"));
    text(display)
        .font(rune::TextStyle::new(14.0, 400.0))
        .color(k.c.text_accent)
        .truncate()
        .w_full()
        .help(url.clone())
        .role("link")
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .hit()
        .disabled(!valid)
        .on_press_tx(move |_: &mut AppState, tx| {
            let _ = tx.open_url(&url);
        })
}
fn detail(s: &AppState, k: &Kit) -> El {
    let Some(item) =
        items(&s.settings.value).find(|item| string(item, "filePath") == s.skills.selected)
    else {
        return label(tr("i18n.selectSkill"), k);
    };
    let enabled = item["disableModelInvocation"] != true;
    let target = item.clone();
    let heading = row()
        .w_full()
        .gap(12.0)
        .center_y()
        .child(
            row()
                .size(48.0, 48.0)
                .radius(10.0)
                .fill(k.c.hover)
                .center()
                .child(rune::icon(&crate::icons::SKILL, 24.0).color(k.c.text_accent)),
        )
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(6.0)
                .child(
                    text(string(item, "name"))
                        .font(rune::TextStyle::new(18.0, 600.0).lh(24.0))
                        .color(k.c.text_base)
                        .wrap(),
                )
                .child(
                    row()
                        .gap(8.0)
                        .center_y()
                        .child(
                            row()
                                .px(8.0)
                                .py(3.0)
                                .radius(8.0)
                                .border(1.0, k.c.border_weak)
                                .fill(k.c.bg_deep)
                                .child(label(tr(&format!("skills.scope.{}", scope(item))), k)),
                        )
                        .child(
                            label(
                                format!(
                                    "● {}",
                                    tr(if enabled {
                                        "agents.runtime.enabled"
                                    } else {
                                        "i18n.hiddenButInvocable"
                                    })
                                ),
                                k,
                            )
                            .color(if enabled {
                                k.c.text_accent
                            } else {
                                k.c.text_muted
                            }),
                        ),
                ),
        )
        .child(
            crate::general::switch(
                enabled,
                if enabled {
                    "i18n.visibleInPrompt"
                } else {
                    "i18n.hiddenFromPrompt"
                },
                k,
            )
            .disabled(s.settings.busy || s.settings.loading)
            .on_press(move |s: &mut AppState| s.skill_action("toggle", target.clone()))
            .key(format!(
                "skill-toggle-{}",
                items(&s.settings.value)
                    .position(|value| string(value, "filePath") == s.skills.selected)
                    .unwrap_or(0)
            )),
        );
    let mut body = col()
        .w_full()
        .gap(24.0)
        .child(card(k).padding(24.0).child(heading).child(path(
            string(item, "filePath"),
            "file",
            s,
            item,
            k,
        )))
        .child(
            card(k).child(title("agents.description", k)).child(
                label(
                    item["description"]
                        .as_str()
                        .filter(|value| !value.is_empty())
                        .unwrap_or(&tr("models.notProvided")),
                    k,
                )
                .w_full(),
            ),
        );
    let mut origin = card(k).child(title("automode.effectiveSource", k)).child(
        row()
            .w_full()
            .gap(24.0)
            .child(
                info("mcp.scope", tr(&format!("skills.scope.{}", scope(item))), k)
                    .grow(1.0)
                    .min_w(0.0),
            )
            .child(
                info(
                    "automode.effectiveSource",
                    item["install"]["source"]
                        .as_str()
                        .or_else(|| item["sourceInfo"]["source"].as_str())
                        .unwrap_or(""),
                    k,
                )
                .grow(1.0)
                .min_w(0.0),
            ),
    );
    if item["install"].is_object() {
        origin = origin.child(
            row().w_full().gap(24.0)
                .child(info("i18n.package", string(&item["install"], "package"), k).grow(1.0).min_w(0.0))
                .child(info("i18n.provider", string(&item["install"], "sourceType"), k).grow(1.0).min_w(0.0)),
        );
    }
    if let Some(url) = item["install"]["skillsShUrl"].as_str() {
        origin = origin.child(link(url, k));
    }
    let mut basic=card(k)
        .child(title("mcp.basicInfo", k))
        .child(col().w_full().gap(8.0).child(label(tr("i18n.installedPath"),k)).child(path(string(item,"baseDir"),"directory",s,item,k)));
    if let Some(value)=item["install"]["ref"].as_str(){basic=basic.child(info("Ref",value,k));}
    if let Some(value)=item["install"]["skillPath"].as_str(){basic=basic.child(col().w_full().gap(8.0).child(label(tr("skills.scope.path"),k)).child(path(value,"installed",s,item,k)));}
    body=body.child(origin).child(basic);
    if item["install"].is_object() {
        let install = &item["install"];
        let status = s.skills.updates.get(&update_key(item));
        let version = status
            .and_then(|value| value["currentVersion"].as_str())
            .or_else(|| install["versionHash"].as_str())
            .unwrap_or("unknown");
        let mut versions=row().w_full().gap(10.0).center_y().flex_wrap()
            .child(text(version.chars().take(8).collect::<String>()).font(rune::TextStyle::new(14.0,400.0).mono().lh(22.4)).color(k.c.text_muted).help(version));
        if install["canCheckForUpdates"] == true {
            let target = item.clone();
            versions = versions.child(button("i18n.check", "skill-check", s, k, false, move |s| {
                    s.skill_action("check", target.clone())
                }).min_h(36.0));
        }
        let checking=s.settings.busy && s.skills.notice=="i18n.checking";
        if checking {versions=versions.child(label(tr("i18n.checking"),k).color(k.c.text_accent).key("skill-version-status"));}
        if let Some(status) = status.filter(|_| !checking) {
            let state = string(status, "state");
            let message = match state {
                "up-to-date" => tr("i18n.upToDate"),
                "unsupported" => tr("i18n.automaticChecksUnavailable"),
                "update-available" => string(status, "latestVersion").chars().take(8).collect::<String>(),
                _ => status["message"]
                    .as_str()
                    .unwrap_or(&tr("i18n.checkFailed"))
                    .to_owned(),
            };
            versions=versions.child(label(message,k)
                .color(match state{"error"=>rune::color::hex("#ef4444").unwrap(),"up-to-date"=>rune::color::hex("#16a34a").unwrap(),"update-available"=>k.c.text_accent,_=>k.c.text_faint})
                .help(string(status,"latestVersion")).key("skill-version-status"));
            if state == "update-available" {
                let target = item.clone();
                versions = versions.child(button(
                    "i18n.update",
                    "skill-update",
                    s,
                    k,
                    true,
                    move |s| s.skill_action("update", target.clone()),
                ).min_h(36.0));
            }
        }
        body = body.child(card(k).child(title("i18n.version", k)).child(versions));
    }
    body
}
fn add(s: &AppState, k: &Kit) -> El {
    let mut body = col()
        .w_full()
        .gap(20.0)
        .child(
            text(tr("i18n.addSkill"))
                .font(rune::TextStyle::new(20.0, 600.0).lh(28.0))
                .color(k.c.text_base),
        )
        .child(
            row()
                .w_full()
                .gap(12.0)
                .center_y()
                .child(
                    TextInput::new(&s.skills.search)
                        .plain()
                        .width(None)
                        .label(tr("i18n.search"))
                        .placeholder(tr("i18n.skillSearchPlaceholder"))
                        .height(40.0)
                        .text_style(rune::TextStyle::new(14.0, 400.0).lh(22.4))
                        .on_edit(|s: &mut AppState| &mut s.skills.search)
                        .on_submit(|s: &mut AppState, _| s.skill_action("search", Value::Null))
                        .build(k)
                        .radius(8.0)
                        .border(1.0, k.c.border_weak)
                        .fill(k.c.bg_deep)
                        .focus_within_ring(2.0, 2.0, k.c.text_accent)
                        .grow(1.0)
                        .min_w(0.0)
                        .disabled(s.settings.busy)
                        .key("skill-search"),
                )
                .child(
                    button("i18n.search", "skill-search-submit", s, k, true, |s| {
                        s.skill_action("search", Value::Null)
                    })
                    .disabled(s.settings.busy || s.skills.search.text.trim().is_empty()),
                ),
        );
    let mut scopes = row()
        .radius(8.0)
        .clip_rounded(8.0)
        .border(1.0, k.c.border_weak);
    for project in [false, true] {
        let selected = s.skills.project == project;
        let label = tr(if project {
            "skills.scope.project"
        } else {
            "skills.scope.global"
        });
        scopes = scopes.child(
            row()
                .min_h(40.0)
                .px(12.0)
                .center()
                .fill(if selected {
                    k.c.text_accent.alpha(0.09)
                } else {
                    k.c.bg_base
                })
                .role("radio")
                .label(&label)
                .checked(selected)
                .focusable(true)
                .focus_ring(2.0, 2.0, k.c.text_accent)
                .hit()
                .disabled(
                    s.settings.busy
                        || project && s.settings.value["projectResourcesLoaded"] == false,
                )
                .on_press(move |s: &mut AppState| s.skills.project = project)
                .child(
                    text(label)
                        .font(rune::TextStyle::new(14.0, 400.0))
                        .color(k.c.text_muted),
                )
                .key(if project {
                    "skill-scope-project"
                } else {
                    "skill-scope-global"
                }),
        );
    }
    body = body.child(
        card(k)
            .child(title("mcp.scope", k))
            .child(scopes.self_start())
            .child(label(
                if s.skills.project {
                    format!("{}/.pi/skills/", s.cwd.text)
                } else {
                    "~/.pi/agent/skills/".into()
                },
                k,
            )),
    );
    for (index, result) in s.skills.results.iter().enumerate() {
        let package = string(result, "package");
        let (repository, name) = package.split_once('@').unwrap_or((package, package));
        let installed = s.skills.installed.contains(&format!(
            "{}:{package}",
            if s.skills.project {
                "project"
            } else {
                "global"
            }
        )) || items(&s.settings.value).any(|item| {
            string(&item["install"], "package") == package
                && string(&item["install"], "scope")
                    == if s.skills.project {
                        "project"
                    } else {
                        "global"
                    }
        });
        let target = Value::String(package.to_owned());
        let mut meta = row()
            .w_full()
            .gap(12.0)
            .flex_wrap()
            .center_y()
            .child(label(repository, k))
            .child(label(string(result, "installs"), k));
        if let Some(url) = result["url"].as_str().filter(|value| !value.is_empty()) {
            meta = meta.child(link_label(url, "skills.sh ↗", k).w(90.0));
        }
        let copy = col()
            .grow(1.0)
            .min_w(0.0)
            .gap(8.0)
            .child(title(name, k))
            .child(meta);
        body = body.child(
            col()
                .w_full()
                .py(16.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    row().w_full().gap(16.0).center_y().child(copy).child(
                        button(
                            if installed {
                                "i18n.installed"
                            } else {
                                "i18n.install"
                            },
                            format!("skill-install-{index}"),
                            s,
                            k,
                            false,
                            move |s| s.skill_action("install", target.clone()),
                        )
                        .disabled(
                            installed
                                || s.settings.busy
                                || s.skills.project
                                    && s.settings.value["projectResourcesLoaded"] == false,
                        ),
                    ),
                ),
        );
    }
    if s.skills.results.is_empty() && !s.settings.busy && s.skills.error.is_empty() {
        body = body.child(link("https://skills.sh", k));
    }
    body
}
pub fn view(s: &AppState, k: &Kit) -> El {
    let mut list = col().w_full().gap(0.0).px(12.0).py(8.0);
    for group in ["project", "global", "path"] {
        let mut sources: Vec<&str> = items(&s.settings.value)
            .filter(|item| scope(item) == group && matches(item, &s.skills.query.text))
            .map(source)
            .collect();
        sources.sort_unstable();
        sources.dedup();
        for source_name in sources {
            list = list.child(
                label(
                    format!(
                        "{}{}",
                        tr(&format!("skills.scope.{group}")),
                        if source_name.is_empty() {
                            String::new()
                        } else {
                            format!(" / {source_name}")
                        }
                    ),
                    k,
                )
                .font(rune::TextStyle::new(12.0, 600.0).lh(18.0))
                .padding(8.0),
            );
            for disabled in [false, true] {
                for (index, item) in items(&s.settings.value).enumerate().filter(|(_, item)| {
                    scope(item) == group
                        && source(item) == source_name
                        && matches(item, &s.skills.query.text)
                        && (item["disableModelInvocation"] == true) == disabled
                }) {
                    let path = string(item, "filePath").to_owned();
                    let selected = !s.skills.add && s.skills.selected == path;
                    list = list.child(
                        row()
                            .w_full()
                            .min_h(38.0)
                            .px(12.0)
                            .gap(8.0)
                            .center_y()
                            .radius(8.0)
                            .fill(if selected {
                                k.c.text_accent.alpha(0.09)
                            } else {
                                rune::Color::TRANSPARENT
                            })
                            .hover_fill(k.c.hover)
                            .role("button")
                            .label(string(item, "name"))
                            .help(path.clone())
                            .focusable(true)
                            .focus_ring(2.0, 2.0, k.c.text_accent)
                            .hit()
                            .disabled(s.settings.busy)
                            .on_press(move |s: &mut AppState| {
                                s.skills.selected = path.clone();
                                s.skills.add = false;
                                s.skills.notice.clear();
                            })
                            .child(text("●").font(rune::TextStyle::new(8.0, 400.0)).color(
                                if disabled {
                                    k.c.text_muted
                                } else {
                                    k.c.text_accent
                                },
                            ))
                            .child(
                                text(string(item, "name"))
                                    .font(rune::TextStyle::new(
                                        14.0,
                                        if selected { 600.0 } else { 400.0 },
                                    ))
                                    .color(if selected {
                                        k.c.text_accent
                                    } else if disabled {
                                        k.c.text_muted
                                    } else {
                                        k.c.text_base
                                    })
                                    .truncate()
                                    .grow(1.0)
                                    .min_w(0.0),
                            )
                            .child(
                                if s.skills
                                    .updates
                                    .get(&update_key(item))
                                    .is_some_and(|update| update["state"] == "update-available")
                                {
                                    text("↑").color(k.c.text_accent)
                                } else {
                                    col()
                                },
                            )
                            .key(format!("skill-item-{index}")),
                    );
                }
            }
        }
    }
    if !items(&s.settings.value).any(|item| matches(item, &s.skills.query.text)) {
        list = list.child(
            label(
                tr(if s.settings.loading {
                    "i18n.loading"
                } else if s.skills.query.text.trim().is_empty() {
                    "i18n.noSkills"
                } else {
                    "i18n.noResults"
                }),
                k,
            )
            .padding(12.0),
        );
    }
    let sidebar = col()
        .w(240.0)
        .h_full()
        .min_h(0.0)
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .child(
            col().w_full().padding(12.0).child(
                TextInput::new(&s.skills.query)
                    .plain()
                    .width(None)
                    .label(tr("i18n.search"))
                    .placeholder(tr("i18n.search"))
                    .height(40.0)
                    .text_style(rune::TextStyle::new(14.0, 400.0).lh(22.4))
                    .on_edit(|s: &mut AppState| &mut s.skills.query)
                    .build(k)
                    .radius(8.0)
                    .border(1.0, k.c.border_weak)
                    .fill(k.c.bg_deep)
                    .focus_within_ring(2.0, 2.0, k.c.text_accent)
                    .disabled(s.settings.busy)
                    .key("skill-list-search"),
            ),
        )
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .child(list)
                .key("skill-list-scroll"),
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
                        .fill(if s.skills.add {
                            k.c.text_accent.alpha(0.09)
                        } else {
                            rune::Color::TRANSPARENT
                        })
                        .hover_fill(k.c.hover)
                        .role("button")
                        .label(tr("i18n.addSkill"))
                        .focusable(true)
                        .focus_ring(2.0, 2.0, k.c.text_accent)
                        .hit()
                        .disabled(s.settings.busy)
                        .on_press_tx(|s: &mut AppState, tx| {
                            s.skills.add = true;
                            s.skills.error.clear();
                            s.skills.notice.clear();
                            tx.focus("skill-search", false);
                        })
                        .child(rune::icon(&crate::icons::PLUS, 14.0).color(k.c.text_accent))
                        .child(label(tr("i18n.addSkill"), k).color(if s.skills.add {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        }))
                        .key("skill-add"),
                ),
        );
    row()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .clip_rounded(0.0)
        .fill(k.c.bg_deep)
        .child(sidebar)
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .h_full()
                .scroll(ScrollSpec::default())
                .padding(24.0)
                .child(if s.skills.add {
                    add(s, k)
                } else if s.settings.loading {
                    col()
                } else {
                    detail(s, k)
                })
                .key("skill-detail-scroll"),
        )
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let error = if !s.skills.error.is_empty() {
        &s.skills.error
    } else {
        &s.settings.error
    };
    let count = items(&s.settings.value).count();
    let notice = if !error.is_empty() {
        error.clone()
    } else if !s.skills.notice.is_empty() {
        tr(&s.skills.notice)
    } else {
        format!("{count} {}", tr("common.skills"))
    };
    let mut bar = row()
        .w_full()
        .min_h(72.0)
        .px(24.0)
        .py(14.0)
        .gap(12.0)
        .center_y()
        .fill(k.c.bg_base)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(
            label(notice, k)
                .color(if error.is_empty() {
                    k.c.text_muted
                } else {
                    k.c.danger.fg
                })
                .grow(1.0)
                .min_w(0.0),
        );
    if items(&s.settings.value).any(|item| item["install"].is_object()) {
        bar = bar.child(button(
            "i18n.checkUpdates",
            "skill-check-all",
            s,
            k,
            false,
            |s| s.skill_action("check", Value::Null),
        ));
    }
    bar
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn displayed_paths_follow_original_home_and_project_rules() {
        for (value,cwd,project,want) in [
            (r"C:\Users\中文\.agents\skills", "", false, r"~\.agents\skills"),
            ("c:/users/Name/skills", "", false, "~/skills"),
            ("/home/user/skills", "", false, "~/skills"),
            ("/Users/name/skills", "", false, "~/skills"),
            ("C:/project/.agents/SKILL.md", "C:/project", true, "./.agents/SKILL.md"),
            ("C:/project-other/SKILL.md", "C:/project", true, "C:/project-other/SKILL.md"),
            ("C:/project", "C:/project", true, "./"),
        ] {assert_eq!(display_path(value,cwd,project),want);}
    }
    #[test]
    fn grouping_and_search_keep_installed_scope_and_source() {
        let value = json!({"name":"中文 skill","description":"test","filePath":"C:/路径/SKILL.md","sourceInfo":{"scope":"user","source":"user"},"install":{"scope":"project","package":"owner/repo@sample","skillsShUrl":"https://skills.sh/sample"}});
        assert_eq!(scope(&value), "project");
        assert_eq!(source(&value), "skills.sh");
        assert!(matches(&value, "OWNER/repo"));
        assert!(matches(&value, "路径"));
        assert!(!matches(&value, "missing"));
    }
    #[test]
    fn stale_actions_keep_new_settings_locked_and_successful_install_keeps_refresh_error() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = Section::Skills;
        state.settings.request = 8;
        state.settings.busy = true;
        state.skills.search = TextEdit::new("保留 search");
        state.skills.context = state.cwd.text.clone();
        state.settings.value = json!({"skills":[],"projectTrust":{"trusted":false}});
        state.skill_changed(Changed {
            request: 7,
            operation: "search",
            target: Value::Null,
            result: Ok(json!({"results":[]})),
            refreshed: None,
        });
        assert!(state.settings.busy);
        assert_eq!(state.skills.search.text, "保留 search");
        state.skill_changed(Changed {
            request: 8,
            operation: "install",
            target: json!("owner/repo@skill"),
            result: Ok(json!({"success":true})),
            refreshed: Some(Err("refresh failed".into())),
        });
        assert!(!state.settings.busy);
        assert!(state.skills.installed.contains("global:owner/repo@skill"));
        assert_eq!(state.skills.error, "refresh failed");
        assert_eq!(state.skills.search.text, "保留 search");
    }
    #[test]
    fn skill_catalog_and_installer_keep_primary_controls_visible() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = crate::state::Phase::Idle;
            state.workspace.viewport = [width, 650.0];
            state.settings_open = true;
            state.settings.section = Section::Skills;
            state.settings.value = json!({"skills":[{"name":"fixture","description":"中文说明","filePath":"C:/fixture/SKILL.md","baseDir":"C:/fixture","sourceInfo":{"source":"user"},"install":{"scope":"global","package":"owner/repo@fixture","sourceType":"local"}}],"projectResourcesLoaded":false});
            state.skills.loaded("C:/fixture", &state.settings.value);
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
            let (search, _) = runtime.presented("skill-list-search").unwrap();
            assert!(search[2] <= 216.1, "sidebar search {search:?}");
            for id in [
                "skill-toggle-0",
                "skill-add",
                "skill-check-all",
                "skill-copy-file",
            ] {
                let (rect, _) = runtime.presented(id).expect(id);
                assert!(
                    rect[0] >= 0.0
                        && rect[1] >= 88.0
                        && rect[0] + rect[2] <= width
                        && rect[1] + rect[3] <= 634.0,
                    "{id}: {rect:?}"
                );
            }
            runtime.update(|s, _| {
                s.skills.add = true;
                s.skills.results =
                    vec![json!({"package":"owner/repo@sample","installs":"1K installs"})];
            });
            for _ in 0..5 {
                runtime.frame(1.0 / 60.0);
            }
            for id in [
                "skill-search",
                "skill-search-submit",
                "skill-scope-project",
                "skill-install-0",
            ] {
                let (rect, _) = runtime.presented(id).expect(id);
                assert!(
                    rect[0] >= 0.0
                        && rect[1] >= 88.0
                        && rect[0] + rect[2] <= width
                        && rect[1] + rect[3] <= 634.0,
                    "{id}: {rect:?}"
                );
            }
        }
    }
    #[test]
    fn skill_checks_keep_detail_scroll_while_busy() {
        for width in [900.0,1100.0] {
            let mut state=AppState::new();state.phase=crate::state::Phase::Idle;state.workspace.viewport=[width,650.0];state.settings_open=true;state.settings.section=Section::Skills;
            state.settings.value=json!({"skills":[{"name":"fixture","description":"description", "filePath":"C:/fixture/SKILL.md","baseDir":"C:/fixture","install":{"scope":"global","package":"owner/repo@fixture","sourceType":"github","versionHash":"0123456789abcdef","skillPath":"skills/fixture/SKILL.md","canCheckForUpdates":true}}],"projectResourcesLoaded":false,"projectTrust":{"requiresTrust":true,"trusted":false}});state.skills.loaded("C:/fixture",&state.settings.value);
            let mut rt=rune::Runtime::new(state,crate::view::view,(width,650.0),rune::Env::new(false,1.0));for _ in 0..5{rt.frame(1.0/60.0);}
            let area=rt.presented("skill-detail-scroll").unwrap().0;let(x,y)=(area[0]+area[2]*0.75,area[1]+area[3]*0.65);rt.pointer_move(x,y);rt.wheel(x,y,-1440.0);for _ in 0..90{rt.frame(1.0/60.0);}
            let before=rt.presented("skill-check").unwrap().0;
            rt.update(|s,_|s.settings.busy=true);for _ in 0..5{rt.frame(1.0/60.0);}let busy=rt.presented("skill-check").unwrap().0;
            rt.update(|s,_|s.settings.busy=false);for _ in 0..5{rt.frame(1.0/60.0);}let after=rt.presented("skill-check").unwrap().0;
            assert!((before[1]-busy[1]).abs()<1.0 && (before[1]-after[1]).abs()<1.0,"width={width}, before={before:?}, busy={busy:?}, after={after:?}");
        }
    }
    #[test]
    fn new_context_resets_install_search_and_keeps_available_selection() {
        let mut state = Skills::default();
        let value = json!({"skills":[{"filePath":"disabled","disableModelInvocation":true},{"filePath":"enabled"}]});
        state.loaded("first", &value);
        assert_eq!(state.selected, "enabled");
        state.search = TextEdit::new("keep");
        state.loaded("first", &value);
        assert_eq!(state.search.text, "keep");
        state.loaded("second", &value);
        assert!(state.search.text.is_empty());
    }
}
