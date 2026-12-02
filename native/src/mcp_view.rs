use crate::{
    i18n::t as tr,
    mcp_config::{Intent, REDACTED, ready, string},
    state::AppState,
};
use rune::{El, ScrollSpec, TextEdit, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Select, TextArea, TextInput};
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value)
        .font(k.ty.ui)
        .color(k.c.text_base)
        .wrap()
        .min_w(0.0)
}
fn hint(key: &str, k: &Kit) -> El {
    label(tr(key), k).font(k.ty.small).color(k.c.text_muted)
}
fn button(key: &str, action: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    let title = tr(key);
    let shown = title.clone();
    let primary = key == "mcp.apply" || key == "mcp.saveApply";
    let action_key = key.to_owned();
    Button::new(title)
        .label_with(move |_, ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(ink)
        })
        .variant(if primary {
            ButtonVariant::Submit
        } else {
            ButtonVariant::Ghost
        })
        .on_press(move |s: &mut AppState| {
            if s.mcp.working {
                return;
            }
            let allowed = match action_key.as_str() {
                "mcp.add" | "mcp.delete" | "mcp.addEnv" => s.mcp.editable(),
                "mcp.check" => {
                    s.mcp.data["session"]["runtimeActive"] == true
                        && s.mcp.data["session"]["provider"] == "plugin"
                }
                _ => true,
            };
            if allowed {
                action(s);
            }
        })
        .build(k)
        .h(38.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.layer_01)
}
fn section(key: &str, content: El, k: &Kit) -> El {
    col()
        .w_full()
        .min_w(0.0)
        .padding(20.0)
        .gap(20.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .child(
            row()
                .gap(10.0)
                .center_y()
                .child(
                    rune::icon(
                        if key == "mcp.availability" || key == "mcp.advanced" {
                            &crate::icons::GEAR
                        } else {
                            &crate::icons::MCP_CUBE
                        },
                        20.0,
                    )
                    .color(k.c.text_base),
                )
                .child(label(tr(key), k).font(k.ty.ui_medium)),
        )
        .child(content)
}
fn get_field<'a>(s: &'a AppState, key: &str) -> &'a TextEdit {
    let d = s.mcp.draft.as_ref().unwrap();
    match key {
        "name" => &d.name,
        "endpoint" => &d.endpoint,
        "args" => &d.args,
        "advanced" => &d.advanced,
        "env-name" => &d.env_name,
        _ => &d.env_value,
    }
}
fn edit_field<'a>(s: &'a mut AppState, key: &str) -> &'a mut TextEdit {
    let d = s.mcp.draft.as_mut().unwrap();
    match key {
        "name" => &mut d.name,
        "endpoint" => &mut d.endpoint,
        "args" => &mut d.args,
        "advanced" => &mut d.advanced,
        "env-name" => &mut d.env_name,
        _ => &mut d.env_value,
    }
}
fn input(
    key: &'static str,
    title: &str,
    secure: bool,
    multiline: bool,
    s: &AppState,
    k: &Kit,
) -> El {
    let d = s.mcp.draft.as_ref().unwrap();
    let placeholder =
        if key == "endpoint" && d.redacted(&d.transport) || key == "args" && d.redacted("args") {
            tr("mcp.secretPlaceholder")
        } else {
            String::new()
        };
    let disabled = !s.mcp.editable() || key == "name" && d.original.is_some();
    let name = tr(title);
    let editor = if multiline {
        TextArea::new(get_field(s, key))
            .width(None)
            .rows(if key == "advanced" { 12 } else { 3 })
            .plain()
            .disabled(disabled)
            .label(name.clone())
            .on_edit(move |s: &mut AppState| edit_field(s, key))
            .build(k)
            .h(if key == "advanced" { 280.0 } else { 72.0 })
    } else {
        let field = TextInput::new(get_field(s, key))
            .width(None)
            .height(38.0)
            .plain()
            .disabled(disabled)
            .label(name.clone())
            .placeholder(placeholder)
            .on_edit(move |s: &mut AppState| edit_field(s, key));
        let field = if secure { field.secure() } else { field };
        field.build(k)
    };
    col()
        .w_full()
        .min_w(0.0)
        .gap(8.0)
        .child(label(name, k))
        .child(
            col()
                .w_full()
                .min_w(0.0)
                .px(12.0)
                .py(if multiline { 8.0 } else { 0.0 })
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.layer_01)
                .child(
                    editor
                        .w_full()
                        .key(format!("mcp-field-{key}"))
                        .disabled(disabled),
                )
                .focus_within_ring(2.0, 2.0, k.c.text_accent),
        )
}
fn choice(
    key: &'static str,
    title: &str,
    options: Vec<(String, String)>,
    s: &AppState,
    k: &Kit,
    layers: &mut Vec<El>,
) -> El {
    let draft = s.mcp.draft.as_ref().unwrap();
    let current = if key == "transport" {
        &draft.transport
    } else {
        &draft.exposure
    };
    let current = options.iter().position(|(id, _)| id == current);
    let labels: Vec<String> = options.iter().map(|(_, title)| title.clone()).collect();
    let current = current
        .and_then(|index| labels.get(index))
        .map(String::as_str);
    col().w_full().gap(8.0).child(label(tr(title), k)).child(
        Select::new(format!("mcp-choice-{key}"), &labels)
            .appearance(rune_kit::SelectAppearance::Field)
            .fill()
            .label(tr(title))
            .current(current)
            .open(s.mcp.select.as_deref() == Some(key))
            .disabled(!s.mcp.editable() || key == "transport" && draft.original.is_some())
            .on_toggle(move |s: &mut AppState| {
                s.mcp.select = if s.mcp.select.as_deref() == Some(key) {
                    None
                } else {
                    Some(key.into())
                }
            })
            .on_close(|s: &mut AppState| s.mcp.select = None)
            .on_choose(move |s: &mut AppState, value, _| {
                let Some((value, _)) = options.iter().find(|(_, title)| title == value) else {
                    return;
                };
                let value = value.as_str();
                if let Some(d) = &mut s.mcp.draft {
                    if key == "transport" {
                        d.transport = value.into();
                        d.endpoint = TextEdit::new("");
                    } else {
                        d.exposure = value.into();
                    }
                }
                s.mcp.select = None;
            })
            .build(k, layers)
            .w_full()
            .h(40.0)
            .radius(8.0)
            .border(1.0, k.c.border_weak),
    )
}
fn sidebar(s: &AppState, k: &Kit) -> El {
    let m = &s.mcp;
    let mut scope = row()
        .w_full()
        .padding(4.0)
        .gap(4.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base);
    for (value, title) in [("global", "mcp.global"), ("project", "mcp.project")] {
        scope = scope.child(
            Button::new(tr(title)).variant(ButtonVariant::Ghost)
                .label_with({let title=tr(title);let active=m.scope==value;let color=if active{k.c.text_accent}else{k.c.text_muted};move|_,_|text(title).font(rune::TextStyle::new(14.0,if active{600.0}else{400.0})).color(color).min_w(0.0).truncate()})
                .on_press(move|s:&mut AppState|{if !s.mcp.working{s.mcp_intent(Intent::Scope(value.into()));}}).build(k).h(38.0).radius(8.0)
                .key(format!("mcp-scope-{value}"))
                .grow(1.0).min_w(0.0).px(8.0).help(tr(title))
                .disabled(m.working || value == "project" && m.data["config"]["project"].is_null())
                .fill(if m.scope == value {
                    k.c.text_accent.alpha(0.09)
                } else {
                    k.c.bg_base
                })
                .border(0.0, k.c.border_weak),
        );
    }
    let search = TextInput::new(&m.search)
        .width(None)
        .height(36.0)
        .plain()
        .label(tr("mcp.search"))
        .placeholder(tr("mcp.search"))
        .on_edit(|s: &mut AppState| &mut s.mcp.search)
        .build(k)
        .w_full()
        .key("mcp-search");
    let query = m.search.text.to_lowercase();
    let mut list = col().w_full().gap(8.0).child(hint("mcp.configured", k));
    let mut matches = 0;
    for entry in m.view()["servers"].as_array().into_iter().flatten() {
        let name = string(entry, "name");
        if !name.to_lowercase().contains(&query) {
            continue;
        }
        matches += 1;
        let target = name.to_owned();
        let state = if entry["config"]["enabled"] == false {
            tr("mcp.state.disabled")
        } else {
            m.data["session"]["snapshot"]["servers"]
                .as_array()
                .and_then(|items| items.iter().find(|v| v["name"] == name))
                .map(|v| tr(format!("mcp.state.{}", string(v, "state"))))
                .unwrap_or(tr("mcp.configOnly"))
        };
        let active = m
            .draft
            .as_ref()
            .is_some_and(|d| d.original_name() == Some(name));
        list = list.child(
            row()
                .w_full()
                .min_h(64.0)
                .padding(12.0)
                .gap(10.0)
                .center_y()
                .radius(8.0)
                .border(
                    1.0,
                    if active {
                        k.c.text_accent.alpha(0.16)
                    } else {
                        k.c.layer_01.alpha(0.0)
                    },
                )
                .fill(if active {
                    k.c.text_accent.alpha(0.07)
                } else {
                    k.c.layer_01.alpha(0.0)
                })
                .child(
                    row()
                        .w(36.0)
                        .h(36.0)
                        .center()
                        .radius(8.0)
                        .border(1.0, k.c.border_weak)
                        .fill(k.c.bg_base)
                        .child(rune::icon(&crate::icons::MCP_CUBE, 20.0).color(if active {
                            k.c.text_accent
                        } else {
                            k.c.text_base
                        })),
                )
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(4.0)
                        .child(label(name, k).font(k.ty.ui_medium).color(if active {
                            k.c.text_accent
                        } else {
                            k.c.text_base
                        }))
                        .child(label(state, k).font(k.ty.small).color(k.c.text_muted)),
                )
                .child(label("›", k).color(if active {
                    k.c.text_accent
                } else {
                    k.c.text_muted
                }))
                .on_press(move |s: &mut AppState| {
                    s.mcp_intent(Intent::Select(Some(target.clone()), false))
                })
                .disabled(m.working)
                .role("button")
                .key(format!("mcp-entry-{}-{name}", m.scope)),
        );
    }
    if matches == 0 {
        list = list.child(hint(
            if query.is_empty() {
                "mcp.noServers"
            } else {
                "mcp.noResults"
            },
            k,
        ));
    }
    let runtime: Vec<_> = m.data["session"]["snapshot"]["servers"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|server| {
            !m.view()["servers"]
                .as_array()
                .is_some_and(|items| items.iter().any(|item| item["name"] == server["name"]))
                && string(server, "name").to_lowercase().contains(&query)
        })
        .collect();
    if !runtime.is_empty() {
        list = list.child(hint("mcp.runtimeEntries", k));
        for server in runtime {
            let name = string(server, "name").to_owned();
            let target = name.clone();
            list = list.child(
                col()
                    .w_full()
                    .padding(12.0)
                    .radius(8.0)
                    .fill(if m.runtime == name {
                        k.c.text_accent.alpha(0.07)
                    } else {
                        k.c.layer_01.alpha(0.0)
                    })
                    .child(label(name.clone(), k))
                    .child(hint(&format!("mcp.state.{}", string(server, "state")), k))
                    .on_press(move |s: &mut AppState| {
                        s.mcp_intent(Intent::Select(Some(target.clone()), true))
                    })
                    .disabled(m.working)
                    .role("button")
                    .key(format!("mcp-runtime-{name}")),
            );
        }
    }
    col()
        .w(if s.workspace.viewport[0] <= 900.0 {
            208.0
        } else {
            248.0
        })
        .h_full()
        .min_h(0.0)
        .fill(k.c.layer_02)
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .child(
            col().w_full().padding(16.0).gap(16.0).child(scope).child(
                row()
                    .w_full()
                    .h(40.0)
                    .px(12.0)
                    .gap(8.0)
                    .center_y()
                    .radius(8.0)
                    .border(1.0, k.c.border_weak)
                    .fill(k.c.layer_01)
                    .child(rune::icon(&crate::icons::SEARCH, 16.0).color(k.c.text_muted))
                    .child(search.grow(1.0).min_w(0.0)),
            ),
        )
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("mcp-list-scroll")
                .padding(12.0)
                .child(list),
        )
        .child(
            col()
                .w_full()
                .padding(16.0)
                .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
                .child(
                    button("mcp.add", |s| s.mcp_intent(Intent::Select(None, false)), k)
                        .w_full()
                        .h(40.0)
                        .disabled(!m.editable())
                        .key("mcp-add"),
                ),
        )
}
fn tools(s: &AppState, k: &Kit) -> El {
    let server = s.mcp.server();
    if server.is_null() {
        return hint("mcp.notLoaded", k);
    }
    let count = server["tools"].as_array().map_or(0, Vec::len);
    let mut list = col().w_full().gap(12.0).child(
        label(tr("mcp.tools").replace("{count}", &count.to_string()), k).font(k.ty.ui_medium),
    );
    for tool in server["tools"].as_array().into_iter().flatten() {
        list = list.child(
            row()
                .w_full()
                .gap(12.0)
                .child(label(string(tool, "name"), k).grow(1.0))
                .child(hint(
                    &format!("mcp.exposure.{}", string(tool, "exposure")),
                    k,
                )),
        );
    }
    col()
        .w_full()
        .gap(12.0)
        .child(
            col()
                .w_full()
                .max_h(240.0)
                .scroll(ScrollSpec::default())
                .child(list),
        )
        .child(hint(
            if ready(server, &s.mcp.data["session"]) {
                "mcp.ready"
            } else {
                "mcp.notReady"
            },
            k,
        ))
}
fn basic(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let d = s.mcp.draft.as_ref().unwrap();
    let info = section(
        "mcp.basicInfo",
        col()
            .w_full()
            .gap(20.0)
            .child(input("name", "mcp.nameLabel", false, false, s, k))
            .child(choice(
                "transport",
                "mcp.transport",
                [
                    ("command", "mcp.commandTransport"),
                    ("url", "mcp.urlTransport"),
                ]
                .into_iter()
                .map(|(v, t)| (v.into(), tr(t)))
                .collect(),
                s,
                k,
                layers,
            ))
            .child(
                if d.original
                    .as_ref()
                    .is_some_and(|v| v["overrideOnly"] == true)
                {
                    hint("mcp.overrideOnly", k)
                } else {
                    row()
                },
            ),
        k,
    );
    let mut launch = col().w_full().gap(20.0).child(input(
        "endpoint",
        if d.transport == "command" {
            "mcp.command"
        } else {
            "mcp.url"
        },
        false,
        false,
        s,
        k,
    ));
    if d.transport == "command" {
        launch = launch.child(input("args", "mcp.argsLabel", false, true, s, k));
    }
    let left = col()
        .w_full()
        .min_w(0.0)
        .gap(20.0)
        .child(info)
        .child(section(
            if d.transport == "command" {
                "mcp.launchConfig"
            } else {
                "mcp.remoteConfig"
            },
            launch,
            k,
        ));
    let mut env = col().w_full().gap(12.0).child(
        row()
            .w_full()
            .gap(12.0)
            .child(hint("mcp.variableName", k).grow(1.0))
            .child(hint("mcp.variableValue", k).grow(1.0)),
    );
    if !d.env_valid {
        env = env.child(hint("mcp.envInvalid", k));
    } else {
        if d.env.is_empty() {
            env = env.child(hint("mcp.envEmpty", k));
        }
        for (index, (name, value)) in d.env.iter().enumerate() {
            let placeholder = if d
                .original
                .as_ref()
                .is_some_and(|v| v["config"]["env"][name] == REDACTED)
            {
                tr("mcp.secretPlaceholder")
            } else {
                String::new()
            };
            env = env.child(
                row()
                    .w_full()
                    .gap(12.0)
                    .center_y()
                    .child(
                        label(name, k)
                            .grow(0.85)
                            .padding(10.0)
                            .radius(8.0)
                            .fill(k.c.layer_02),
                    )
                    .child(
                        TextInput::new(value)
                            .disabled(!s.mcp.editable())
                            .secure()
                            .width(None)
                            .height(40.0)
                            .label(format!("{} {name}", tr("mcp.variableValue")))
                            .placeholder(placeholder)
                            .on_edit(move |s: &mut AppState| {
                                &mut s.mcp.draft.as_mut().unwrap().env[index].1
                            })
                            .build(k)
                            .grow(1.15)
                            .min_w(0.0)
                            .disabled(!s.mcp.editable())
                            .key(format!("mcp-env-{name}")),
                    ),
            );
        }
        env = env
            .child(
                row()
                    .w_full()
                    .gap(12.0)
                    .child(input("env-name", "mcp.variableName", false, false, s, k).grow(0.85))
                    .child(input("env-value", "mcp.variableValue", true, false, s, k).grow(1.15)),
            )
            .child(
                button(
                    "mcp.addEnv",
                    |s| {
                        if let Some(d) = s.mcp.draft.as_mut() {
                            d.add_env();
                        }
                    },
                    k,
                )
                .disabled(
                    !s.mcp.editable()
                        || !crate::mcp_config::valid_env(&d.env_name.text)
                        || d.env.iter().any(|(name, _)| name == &d.env_name.text),
                )
                .key("mcp-env-add"),
            );
    }
    env = env.child(hint(
        if d.env_name.text.is_empty() && d.env_value.text.is_empty() {
            "mcp.envHint"
        } else {
            "mcp.envPending"
        },
        k,
    ));
    let avail = col()
        .w_full()
        .gap(16.0)
        .child(
            row()
                .w_full()
                .center_y()
                .child(label(tr("mcp.enabled"), k).grow(1.0))
                .child(
                    Button::new(if d.enabled { "✓" } else { "○" })
                        .variant(ButtonVariant::Ghost)
                        .disabled(!s.mcp.editable())
                        .on_press(|s: &mut AppState| {
                            if !s.mcp.editable() {
                                return;
                            }
                            if let Some(d) = &mut s.mcp.draft {
                                d.enabled = !d.enabled;
                            }
                        })
                        .build(k)
                        .disabled(!s.mcp.editable())
                        .key("mcp-enabled"),
                ),
        )
        .child(choice(
            "exposure",
            "mcp.exposure",
            ["codemode", "deferred", "direct", "hidden"]
                .into_iter()
                .map(|v| (v.into(), tr(format!("mcp.exposure.{v}"))))
                .collect(),
            s,
            k,
            layers,
        ))
        .child(hint("mcp.enabledHint", k))
        .child(tools(s, k));
    let right = col()
        .w_full()
        .min_w(0.0)
        .gap(20.0)
        .child(section("mcp.env", env, k))
        .child(section("mcp.availability", avail, k));
    let width = s.workspace.viewport[0]
        - if s.workspace.viewport[0] <= 900.0 {
            280.0
        } else {
            344.0
        };
    if width > 680.0 {
        row()
            .w_full()
            .gap(20.0)
            .child(left.grow(1.0))
            .child(right.grow(1.0))
    } else {
        col().w_full().gap(20.0).child(left).child(right)
    }
}
fn runtime(s: &AppState, k: &Kit) -> El {
    let m = &s.mcp;
    let session = &m.data["session"];
    let server = m.server();
    let mut content = col().w_full().gap(16.0).child(hint(
        if session.is_null() {
            "mcp.noSession"
        } else {
            match string(session, "provider") {
                "plugin" => "mcp.provider.plugin",
                "external" => "mcp.provider.external",
                "disabled" => "mcp.provider.disabled",
                _ => "mcp.provider.unloaded",
            }
        },
        k,
    ));
    if server.is_null() {
        content = content.child(hint("mcp.notLoaded", k));
    } else {
        let target = string(session, "id").to_owned();
        let name = string(server, "name").to_owned();
        let mut fields = col()
            .w_full()
            .gap(12.0)
            .child(hint(&format!("mcp.source.{}", string(server, "scope")), k))
            .child(hint(&format!("mcp.state.{}", string(server, "state")), k))
            .child(tools(s, k))
            .child(hint(
                if server["lastCall"].is_null() {
                    "mcp.lastCall.unverified"
                } else if server["lastCall"]["success"] == true {
                    "mcp.lastCall.success"
                } else {
                    "mcp.lastCall.failure"
                },
                k,
            ));
        if server["hasResources"] == true {
            fields = fields.child(hint("mcp.resources", k));
        }
        if server.get("error").is_some() {
            fields = fields.child(hint("mcp.runtimeError", k));
        }
        if server["state"] == "needs-auth" {
            fields = fields.child(hint("mcp.loginHint", k));
        }
        fields = fields.child(
            button(
                "mcp.retry",
                move |s| s.mcp_intent(Intent::Retry(target.clone(), name.clone())),
                k,
            )
            .disabled(
                m.working
                    || session["runtimeActive"] != true
                    || session["provider"] != "plugin"
                    || server["enabled"] != true
                    || server["state"] == "disabled",
            )
            .key("mcp-retry"),
        );
        content = content.child(section("mcp.connection", fields, k));
    }
    content = content.child(hint("mcp.checkHint", k));
    if !session.is_null() {
        content = content.child(hint(
            &format!("mcp.applyState.{}", string(session, "applyState")),
            k,
        ));
    }
    if session.get("error").is_some()
        || session["snapshot"]["errors"]
            .as_array()
            .is_some_and(|v| !v.is_empty())
    {
        content = content.child(hint("mcp.runtimeError", k));
    }
    if let Some(items) = m.data["affectedSessions"]
        .as_array()
        .filter(|v| !v.is_empty())
    {
        content = content.child(
            button(
                &tr("mcp.affected").replace("{count}", &items.len().to_string()),
                |s| s.mcp.affected_open = !s.mcp.affected_open,
                k,
            )
            .key("mcp-affected"),
        );
        if m.affected_open {
            for item in items {
                let target = string(item, "id").to_owned();
                let shown = target.clone();
                content = content.child(
                    row()
                        .w_full()
                        .gap(8.0)
                        .child(label(shown, k).grow(1.0))
                        .child(hint(
                            if item["pending"] == true {
                                "mcp.pending"
                            } else {
                                "mcp.applied"
                            },
                            k,
                        ))
                        .child(
                            button(
                                "mcp.applyThis",
                                move |s| s.mcp_intent(Intent::Apply(target.clone())),
                                k,
                            )
                            .disabled(m.working),
                        ),
                );
            }
        }
    }
    content
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let m = &s.mcp;
    let mut body = col().w_full().min_w(0.0).gap(20.0);
    let draft = m.draft.as_ref();
    if draft.is_some() || !m.runtime.is_empty() {
        let title = draft
            .and_then(|d| d.original_name())
            .unwrap_or(if m.runtime.is_empty() { "" } else { &m.runtime });
        let title = if title.is_empty() {
            tr("mcp.add")
        } else {
            title.into()
        };
        body = body.child(
            row()
                .w_full()
                .gap(14.0)
                .child(
                    row()
                        .w(48.0)
                        .h(48.0)
                        .center()
                        .radius(8.0)
                        .border(1.0, k.c.border_weak)
                        .child(rune::icon(&crate::icons::MCP_CUBE, 26.0).color(k.c.text_base)),
                )
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(4.0)
                        .child(label(title, k).font(rune::TextStyle::new(22.0, 600.0).lh(30.8)))
                        .child(hint(
                            if draft.is_none() {
                                "mcp.runtimeReadOnly"
                            } else if draft.unwrap().transport == "command" {
                                "mcp.commandTransport"
                            } else {
                                "mcp.urlTransport"
                            },
                            k,
                        )),
                )
                .child(
                    button(
                        "mcp.check",
                        |s| s.mcp_send_action("check", s.selected.clone(), None),
                        k,
                    )
                    .disabled(
                        m.working
                            || m.data["session"]["runtimeActive"] != true
                            || m.data["session"]["provider"] != "plugin",
                    )
                    .opacity(
                        if m.working
                            || m.data["session"]["runtimeActive"] != true
                            || m.data["session"]["provider"] != "plugin"
                        {
                            0.45
                        } else {
                            1.0
                        },
                    )
                    .key("mcp-check"),
                )
                .child(if draft.is_some_and(|d| d.original.is_some()) {
                    button("mcp.delete", |s| s.mcp_intent(Intent::Delete), k)
                        .disabled(!m.editable())
                        .key("mcp-delete")
                } else {
                    row()
                }),
        );
        if draft.is_some() {
            let mut tabs = row()
                .w_full()
                .gap(20.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak);
            for tab in ["basic", "advanced", "runtime"] {
                tabs = tabs.child(
                    row()
                        .h(44.0)
                        .px(12.0)
                        .pb(12.0)
                        .gap(8.0)
                        .center_y()
                        .on_press(move |s: &mut AppState| {
                            s.mcp.tab = tab.into();
                            s.mcp.scroll_reset = true;
                        })
                        .child(
                            rune::icon(
                                match tab {
                                    "basic" => &crate::icons::MCP_CUBE,
                                    "advanced" => &crate::icons::GEAR,
                                    _ => &crate::icons::HISTORY,
                                },
                                20.0,
                            )
                            .color(if m.tab == tab {
                                k.c.text_accent
                            } else {
                                k.c.text_muted
                            }),
                        )
                        .child(
                            label(tr(format!("mcp.{tab}Tab")), k)
                                .font(if m.tab == tab {
                                    k.ty.ui_medium
                                } else {
                                    k.ty.ui
                                })
                                .color(if m.tab == tab {
                                    k.c.text_accent
                                } else {
                                    k.c.text_muted
                                }),
                        )
                        .border(0.0, k.c.border_weak)
                        .border_sides(
                            [0.0, 0.0, 2.0, 0.0],
                            if m.tab == tab {
                                k.c.text_accent
                            } else {
                                k.c.layer_01.alpha(0.0)
                            },
                        )
                        .key(format!("mcp-tab-{tab}"))
                        .role("tab")
                        .focusable(true)
                        .on_key(move |s: &mut AppState, key, tx| {
                            let tabs = ["basic", "advanced", "runtime"];
                            let current = tabs.iter().position(|v| *v == tab).unwrap();
                            let next = match key.key {
                                rune::Key::Left => (current + 2) % 3,
                                rune::Key::Right => (current + 1) % 3,
                                rune::Key::Home => 0,
                                rune::Key::End => 2,
                                _ => return false,
                            };
                            s.mcp.tab = tabs[next].into();
                            s.mcp.scroll_reset = true;
                            tx.focus(format!("mcp-tab-{}", tabs[next]), true);
                            true
                        }),
                );
            }
            body = body.child(tabs);
        }
        let status = if m.dirty() {
            "mcp.unsaved"
        } else if m.data.is_null() {
            "mcp.loading"
        } else if m.data["session"]["provider"] != "plugin" {
            "mcp.configStored"
        } else if m.data["session"]["pending"] == true {
            "mcp.pending"
        } else {
            "mcp.applied"
        };
        body = body.child(
            row()
                .w_full()
                .center_y()
                .padding(12.0)
                .gap(12.0)
                .radius(8.0)
                .border(1.0, k.c.text_accent.alpha(0.12))
                .fill(k.c.text_accent.alpha(0.07))
                .child(hint(status, k).font(k.ty.ui_medium).color(k.c.text_accent))
                .child(hint("mcp.saveHint", k).grow(1.0).min_w(0.0)),
        );
        if m.scope == "project" && m.data["projectTrusted"] != true {
            body = body.child(hint("mcp.untrusted", k).color(k.c.danger.fg));
        }
        if m.view()["editable"] != true {
            body = body.child(hint("mcp.configUnavailable", k).color(k.c.danger.fg));
        }
        body = body.child(if draft.is_none() || m.tab == "runtime" {
            runtime(s, k)
        } else if m.tab == "advanced" {
            section(
                "mcp.advanced",
                col()
                    .w_full()
                    .gap(12.0)
                    .child(hint("mcp.advancedHint", k))
                    .child(hint("mcp.secretHint", k))
                    .child(hint("mcp.envManaged", k))
                    .child(input("advanced", "mcp.advanced", false, true, s, k))
                    .child(if draft.unwrap().advanced_valid() {
                        row()
                    } else {
                        hint("mcp.extraJsonInvalid", k).color(k.c.danger.fg)
                    }),
                k,
            )
        } else {
            basic(s, k, layers)
        });
    } else {
        body = body.child(
            col()
                .w_full()
                .min_h(220.0).key("mcp-empty")
                .center()
                .items_center()
                .gap(16.0)
                .child(rune::icon(&crate::icons::MCP_CUBE,18.0).color(k.c.text_muted))
                .child(hint(
                    if m.data.is_null() {
                        "mcp.loading"
                    } else {
                        "mcp.selectEntry"
                    },
                    k,
                ))
                .child(
                    button("mcp.add", |s| s.mcp_intent(Intent::Select(None, false)), k)
                        .disabled(!m.editable()),
                ),
        );
    }
    body = body.child(
        row().child(Button::new(tr("mcp.configDetails"))
            .label_with({let title=tr("mcp.configDetails");let color=k.c.text_muted;let open=m.detail_open;move|_,_|row().gap(6.0).center_y().child(text(if open{"▾"}else{"▸"}).font(rune::TextStyle::new(12.0,400.0)).color(color)).child(text(title).font(rune::TextStyle::new(12.0,400.0)).color(color))})
            .variant(ButtonVariant::Ghost).on_press(|s:&mut AppState|s.mcp.detail_open=!s.mcp.detail_open).build(k)
            .px(0.0).min_h(19.2).key("mcp-config-details")),
    );
    if m.detail_open {
        body = body
            .child(
                label(string(m.view(), "path"), k)
                    .font(k.ty.small)
                    .color(k.c.text_muted),
            )
            .child(hint("mcp.description", k));
    }
    if let Some(intent) = &m.confirmation {
        let key = match intent {
            Intent::Delete => "mcp.deleteConfirm",
            Intent::Apply(_) => "mcp.applyConfirm",
            Intent::SaveApply => "mcp.saveApplyConfirm",
            Intent::Retry(..) => "mcp.retryConfirm",
            _ => "mcp.discardConfirm",
        };
        body = body.child(
            col()
                .w_full()
                .padding(20.0)
                .gap(16.0)
                .radius(8.0)
                .border(1.0, k.c.text_accent)
                .fill(k.c.text_accent.alpha(0.07))
                .child(label(tr(key), k))
                .child(
                    row()
                        .gap(8.0)
                        .child(
                            button("mcp.confirm", AppState::mcp_confirm, k)
                                .disabled(m.working)
                                .key("mcp-confirm"),
                        )
                        .child(
                            button("mcp.cancel", |s| s.mcp.confirmation = None, k)
                                .key("mcp-cancel"),
                        ),
                )
                .role("alertdialog")
                .focusable(true)
                .key("mcp-confirmation"),
        );
    }
    row()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .fill(crate::general::surface(s, k))
        .child(sidebar(s, k))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .h_full()
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("mcp-detail-scroll")
                .child(body.padding(24.0)),
        )
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn empty_mcp_scopes_stay_in_sidebar_and_help_stays_compact_in_all_languages() {
        for width in [900.0,1100.0] {for locale in ["en","zh-CN","zh-TW"]{
            let mut s=AppState::new();s.phase=crate::state::Phase::Idle;s.workspace.viewport=[width,650.0];s.preferences.locale=locale.into();s.settings_open=true;s.settings.section=crate::settings::Section::Mcp;
            s.mcp.opened(json!({"config":{"global":{"editable":true,"revision":"r","servers":[]},"project":{"editable":false,"revision":"p","servers":[]}},"affectedSessions":[]}),None);
            let mut rt=rune::Runtime::new(s,crate::view::view,(width,650.0),rune::Env::new(false,1.0));for _ in 0..8{rt.frame(1.0/60.0);}
            let global=rt.presented("mcp-scope-global").unwrap().0;let project=rt.presented("mcp-scope-project").unwrap().0;assert!(global[0]+global[2]<=project[0]+0.2,"{locale} {width}: {global:?} {project:?}");assert!(project[0]+project[2]<=if width==900.0{224.2}else{264.2},"{locale} {width}: {project:?}");
            let help=rt.presented("mcp-config-details").unwrap().0;assert!(help[3]<35.0,"{locale} {width}: {help:?}");
            for key in ["mcp-empty","mcp-save","mcp-refresh","mcp-apply"]{let rect=rt.presented(key).unwrap().0;assert!(rect[0]>=0.0&&rect[1]>=0.0&&rect[0]+rect[2]<=width+0.2&&rect[1]+rect[3]<=650.2,"{locale} {width} {key}: {rect:?}");}
        }}
    }
    #[test]
    fn mcp_editor_primary_controls_fit_supported_windows() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.phase = crate::state::Phase::Idle;
            s.workspace.viewport = [width, 650.0];
            s.settings_open = true;
            s.settings.section = crate::settings::Section::Mcp;
            s.mcp.opened(json!({"config":{"global":{"editable":true,"revision":"r","servers":[{"name":"fixture","config":{"command":"node","args":[],"env":{"TOKEN":REDACTED}}}]}},"affectedSessions":[]}),None);
            let mut runtime = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..8 {
                runtime.frame(1.0 / 60.0);
            }
            for key in [
                "mcp-save",
                "mcp-refresh",
                "mcp-apply",
                "mcp-add",
                "mcp-field-name",
                "mcp-entry-global-fixture",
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
        }
    }
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let m = &s.mcp;
    let session = &m.data["session"];
    let server = m.server();
    let can_apply = session["runtimeActive"] == true
        && !["external", "disabled"].contains(&string(session, "provider"))
        && !["applying", "queued"].contains(&string(session, "applyState"));
    let error = if !m.error.is_empty() {
        tr(format!("mcp.{}", m.error))
    } else if m.working {
        tr("mcp.working")
    } else if m.saved {
        tr("mcp.saved")
    } else if m.dirty() {
        tr("mcp.unsaved")
    } else if !can_apply {
        tr(if session.is_null() {
            "mcp.noSession"
        } else {
            match string(session, "provider") {
                "plugin" => "mcp.provider.plugin",
                "external" => "mcp.provider.external",
                "disabled" => "mcp.provider.disabled",
                _ => "mcp.provider.unloaded",
            }
        })
    } else {
        String::new()
    };
    let draft_complete = m.draft.as_ref().is_some_and(|d| d.complete());
    row()
        .w_full()
        .min_h(72.0)
        .fill(crate::general::surface(s, k))
        .py(16.0).px(24.0)
        .gap(20.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(4.0)
                .child(row().gap(8.0).flex_wrap().center_y().child(rune::icon(&crate::icons::CLOCK,16.0).color(k.c.text_muted)).child(hint("mcp.connection", k)).child(hint(
                    if server.is_null() {
                        "mcp.unknownConnection"
                    } else {
                        match string(server, "state") {
                            "connected" => "mcp.state.connected",
                            "disabled" => "mcp.state.disabled",
                            "failed" => "mcp.state.failed",
                            "connecting" => "mcp.state.connecting",
                            "starting" => "mcp.state.starting",
                            "needs-auth" => "mcp.state.needs-auth",
                            "closed" => "mcp.state.closed",
                            _ => "mcp.state.disconnected",
                        }
                    },
                    k,
                ).px(8.0).py(3.0).radius(8.0).fill(k.c.layer_01)))
                .child(
                    label(error, k)
                        .font(k.ty.small)
                        .color(if m.error.is_empty() {
                            k.c.text_muted
                        } else {
                            k.c.danger.fg
                        }),
                ),
        )
        .child(
            button("mcp.refresh", |s| s.mcp_intent(Intent::Refresh), k)
                .disabled(m.working)
                .key("mcp-refresh"),
        )
        .child(
            button("mcp.save", |s| s.mcp_save(false), k)
                .disabled(
                    !m.editable()
                        || !draft_complete
                        || m.draft
                            .as_ref()
                            .is_none_or(|d| !d.dirty() && d.original.is_some()),
                )
                .opacity(
                    if !m.editable()
                        || !draft_complete
                        || m.draft
                            .as_ref()
                            .is_none_or(|d| !d.dirty() && d.original.is_some())
                    {
                        0.45
                    } else {
                        1.0
                    },
                )
                .key("mcp-save"),
        )
        .child(if session["applyState"] == "queued" {
            button(
                "mcp.cancelApply",
                |s| s.mcp_send_action("cancel-apply", s.selected.clone(), None),
                k,
            )
            .disabled(m.working)
            .key("mcp-cancel-apply")
        } else {
            button(
                if m.dirty() {
                    "mcp.saveApply"
                } else {
                    "mcp.apply"
                },
                |s| {
                    s.mcp_intent(if s.mcp.dirty() {
                        Intent::SaveApply
                    } else {
                        Intent::Apply(s.selected.clone())
                    })
                },
                k,
            )
            .fill(k.c.text_accent)
            .color(k.c.submit_fg)
            .disabled(m.working || !can_apply || m.dirty() && (!m.editable() || !draft_complete))
            .opacity(
                if m.working || !can_apply || m.dirty() && (!m.editable() || !draft_complete) {
                    0.45
                } else {
                    1.0
                },
            )
            .key("mcp-apply")
        })
}
