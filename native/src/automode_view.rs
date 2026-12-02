use crate::{
    automode::{BOOLS, NUMBERS, string},
    i18n::t as tr,
    model_picker::Target,
    state::AppState,
};
use rune::{El, ScrollSpec, col, row, text};
use rune_kit::{Button, ButtonVariant, Dialog, Kit, Select, TextArea, TextInput};
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value)
        .font(k.ty.ui)
        .color(k.c.text_base)
        .wrap()
        .min_w(0.0)
}
fn hint(key: &str, k: &Kit) -> El {
    label(tr(key), k)
        .font(rune::TextStyle::new(13.0, 400.0).lh(20.0))
        .color(k.c.text_muted)
}
fn button(key: &str, enabled: bool, action: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    let title = tr(key);
    let danger = if key == "✕" {
        Some(k.c.danger.fg)
    } else {
        None
    };
    let shown = if key == "automode.addModel" {
        format!("＋{title}")
    } else {
        title.clone()
    };
    Button::new(title)
        .label_with(move |_, ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(danger.unwrap_or(ink))
        })
        .variant(if key == "✕" {
            ButtonVariant::Ghost
        } else if key == "i18n.save" {
            ButtonVariant::Submit
        } else {
            ButtonVariant::Outline
        })
        .disabled(!enabled)
        .on_press(action)
        .build(k)
        .h(40.0)
        .radius(8.0)
}
fn disclosure(key: &str, open: bool, action: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    row()
        .gap(5.0)
        .center_y()
        .min_h(24.0)
        .hit()
        .focusable(true)
        .role("button")
        .label(tr(key))
        .expanded(open)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .on_press(action)
        .child(label(if open { "▾" } else { "▸" }, k).color(k.c.text_muted))
        .child(hint(key, k).font(rune::TextStyle::new(
            if key == "automode.modelRules" {
                13.0
            } else {
                14.0
            },
            if key == "automode.modelRules" {
                400.0
            } else {
                600.0
            },
        )))
}
fn card(content: El, s: &AppState, k: &Kit) -> El {
    col()
        .w_full()
        .min_w(0.0)
        .padding(20.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(crate::general::surface(s, k))
        .child(content)
}
fn field(key: &'static str, title: &str, s: &AppState, k: &Kit, multiline: bool) -> El {
    let a = &s.auto;
    let Some(value) = a.fields.get(key) else {
        return row();
    };
    let editor = if multiline {
        TextArea::new(value)
            .width(None)
            .rows(4)
            .plain()
            .read_only(a.working)
            .label(tr(title))
            .on_edit(move |s: &mut AppState| {
                s.auto.saved = false;
                s.auto.error.clear();
                s.auto.fields.get_mut(key).unwrap()
            })
            .build(k)
            .h(100.0)
    } else {
        TextInput::new(value)
            .width(None)
            .height(38.0)
            .plain()
            .disabled(a.working)
            .label(tr(title))
            .placeholder(
                a.data["effective"][key]
                    .as_i64()
                    .map(|v| v.to_string())
                    .unwrap_or_default(),
            )
            .on_edit(move |s: &mut AppState| {
                s.auto.saved = false;
                s.auto.error.clear();
                s.auto.fields.get_mut(key).unwrap()
            })
            .build(k)
    };
    col()
        .w_full()
        .min_w(0.0)
        .gap(6.0)
        .child(hint(title, k))
        .child(
            col()
                .w_full()
                .px(12.0)
                .py(if multiline { 12.0 } else { 0.0 })
                .radius(8.0)
                .border(1.0, k.c.border_weak)
                .fill(crate::general::surface(s, k))
                .focus_within_ring(2.0, 2.0, k.c.text_accent)
                .child(editor.w_full().key(format!("automode-field-{key}"))),
        )
}
fn scope(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let current = usize::from(s.auto.scope == "project");
    let available = !s.cwd.text.is_empty() && s.auto.data["trusted"] == true;
    let open = s.auto.select.as_deref() == Some("scope");
    let options = [tr("automode.scopeGlobal"), tr("automode.scopeProject")];
    let trigger = row()
        .w_full()
        .h(40.0)
        .px(12.0)
        .gap(8.0)
        .center_y()
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(crate::general::surface(s, k))
        .hit()
        .focusable(true)
        .role("combobox")
        .label(tr("automode.scope"))
        .disabled(s.auto.working)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .on_press(move |s: &mut AppState| {
            if s.auto.working {
                return;
            }
            s.auto.select = if open { None } else { Some("scope".into()) };
            s.auto.scope_highlight = current;
        })
        .child(label(&options[current], k).grow(1.0).min_w(0.0))
        .child(label("⌄", k).color(k.c.text_muted));
    let mut menu = col().w_full().min_w(180.0).gap(2.0);
    for (index, option) in options.iter().enumerate() {
        let enabled = index == 0 || available;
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
                .disabled(!enabled || s.auto.working)
                .on_press(move |s: &mut AppState| {
                    if !enabled || s.auto.working {
                        return;
                    }
                    s.auto.select = None;
                    s.automode_choose_scope(if index == 0 { "global" } else { "project" }.into());
                })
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
                .key(format!("option{index}")),
        );
    }
    let menu = menu
        .role("listbox")
        .focus_group()
        .modal(true, |s: &mut AppState| s.auto.select = None)
        .on_key(move |s: &mut AppState, event, tx| {
            let next = match event.key {
                rune::Key::Down | rune::Key::End => usize::from(available),
                rune::Key::Up | rune::Key::Home => 0,
                _ => return false,
            };
            s.auto.scope_highlight = next;
            tx.focus(format!("option{next}"), true);
            true
        });
    let select = rune_kit::Popover::new("automode-scope-menu")
        .trigger(trigger)
        .open(open)
        .placement(rune_kit::Placement::BottomStart)
        .gutter(6.0)
        .padding(4.0)
        .surface_fill(k.c.bg_base)
        .on_close(|s: &mut AppState| s.auto.select = None)
        .child(menu)
        .build(k, layers)
        .on_key(move |s: &mut AppState, event, tx| {
            let next = match event.key {
                rune::Key::Down | rune::Key::End => usize::from(available),
                rune::Key::Up | rune::Key::Home => 0,
                _ => return false,
            };
            if s.auto.working {
                return true;
            }
            if open {
                s.auto.scope_highlight = next;
                tx.focus(format!("option{next}"), true);
            } else {
                s.automode_choose_scope(if next == 0 { "global" } else { "project" }.into());
            }
            true
        });
    col()
        .gap(4.0)
        .min_w(0.0)
        .child(hint("automode.scope", k).font(k.ty.small))
        .child(select)
}
fn choice(
    key: &'static str,
    title: &str,
    options: Vec<(String, String)>,
    s: &AppState,
    k: &Kit,
    layers: &mut Vec<El>,
) -> El {
    if key == "scope" {
        return scope(s, k, layers);
    }
    let current = if key == "scope" {
        s.auto.scope.as_str()
    } else {
        s.auto.flags[key].as_str().unwrap_or("")
    };
    let labels = options
        .iter()
        .map(|(_, label)| label.clone())
        .collect::<Vec<_>>();
    let selected = options
        .iter()
        .position(|(value, _)| value == current)
        .and_then(|index| labels.get(index))
        .map(String::as_str);
    col().gap(6.0).min_w(0.0).child(hint(title, k)).child(
        Select::new(format!("automode-choice-{key}"), &labels)
            .appearance(rune_kit::SelectAppearance::Field)
            .fill()
            .label(tr(title))
            .current(selected)
            .open(s.auto.select.as_deref() == Some(key))
            .disabled(s.auto.working)
            .on_toggle(move |s: &mut AppState| {
                s.auto.select = if s.auto.select.as_deref() == Some(key) {
                    None
                } else {
                    Some(key.into())
                }
            })
            .on_close(|s: &mut AppState| s.auto.select = None)
            .on_choose(move |s: &mut AppState, value, _| {
                let Some((value, _)) = options.iter().find(|(_, label)| label == value) else {
                    return;
                };
                s.auto.select = None;
                if key == "scope" {
                    s.automode_choose_scope(value.clone());
                } else {
                    s.auto.flags[key] = value.clone().into();
                    s.auto.saved = false;
                    s.auto.error.clear();
                }
            })
            .build(k, layers)
            .w_full()
            .h(40.0)
            .radius(8.0)
            .border(1.0, k.c.border_weak)
            .fill(crate::general::surface(s, k)),
    )
}
fn toggle(key: &'static str, title: &str, s: &AppState, k: &Kit) -> El {
    let disabled = s.auto.working || key == "logClassifierIo" && s.auto.flags["logEnabled"] != true;
    let enabled = s.auto.flags[key] == true;
    crate::general::switch(enabled, title, k)
        .opacity(if disabled { 0.5 } else { 1.0 })
        .disabled(disabled)
        .on_press(move |s: &mut AppState| {
            if s.auto.working || key == "logClassifierIo" && s.auto.flags["logEnabled"] != true {
                return;
            }
            s.auto.flags[key] = (!enabled).into();
            s.auto.saved = false;
            s.auto.error.clear();
        })
        .key(format!("automode-toggle-{key}"))
}
fn plugin_message(s: &AppState, k: &Kit) -> El {
    let status = &s.auto.status;
    let key = match string(status, "kind") {
        "missing" => "automode.pluginAbsent",
        "disabled" => "automode.pluginDisabled",
        "loaded" => "automode.pluginLoaded",
        "dormant" => "automode.pluginDormant",
        "pending" => "automode.pluginInstalled",
        "error" => "automode.pluginLoadFailed",
        _ => "i18n.loading",
    };
    if key == "automode.pluginLoadFailed" {
        label(
            tr(key).replace("{error}", string(status, "displayError")),
            k,
        )
    } else {
        hint(key, k)
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let a = &s.auto;
    if a.data.is_null() {
        return col()
            .w_full()
            .grow(1.0)
            .padding(28.0)
            .child(if s.settings.loading {
                hint("i18n.loading", k)
            } else {
                button(
                    "agents.runtime.retry",
                    true,
                    |s| s.show_settings(crate::settings::Section::Automode),
                    k,
                )
                .key("automode-retry")
            });
    }
    let mut controls = row()
        .gap(16.0)
        .center_y()
        .child(
            choice(
                "scope",
                "automode.scope",
                [
                    ("global", "automode.scopeGlobal"),
                    ("project", "automode.scopeProject"),
                ]
                .into_iter()
                .map(|(id, label)| (id.into(), tr(label)))
                .collect(),
                s,
                k,
                layers,
            )
            .w(100.0),
        )
        .child(toggle("enabled", "automode.enabled", s, k));
    if s.workspace.viewport[0] < 760.0 {
        controls = controls.w_full();
    }
    let heading = row()
        .gap(12.0)
        .center_y()
        .min_w(0.0)
        .child(
            row()
                .size(40.0, 40.0)
                .center()
                .radius(8.0)
                .fill(k.c.text_accent.alpha(0.08))
                .child(rune::icon(&crate::icons::SHIELD, 22.0).color(k.c.text_accent)),
        )
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(4.0)
                .child(label(tr("common.autoMode"), k).font(rune::TextStyle::new(18.0, 600.0)))
                .child(hint("automode.description", k))
                .child(plugin_message(s, k)),
        );
    let header = if s.workspace.viewport[0] < 760.0 {
        col().w_full().gap(16.0).child(heading).child(controls)
    } else {
        row()
            .w_full()
            .gap(16.0)
            .center_y()
            .child(heading.grow(1.0))
            .child(controls)
    };
    let mut body = col()
        .w_full()
        .max_w(1240.0)
        .gap(20.0)
        .child(card(header, s, k));
    if !s.cwd.text.is_empty() && a.data["trusted"] != true {
        body = body.child(hint("automode.untrusted", k));
    }
    for diagnostic in a.data["diagnostics"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str())
    {
        body = body.child(label(diagnostic, k).color(k.c.danger.fg));
    }
    let mut models = col().w_full().gap(20.0).child(
        row()
            .w_full()
            .gap(16.0)
            .center_y()
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .gap(8.0)
                    .child(label(tr("automode.models"), k).font(rune::TextStyle::new(18.0, 650.0)))
                    .child(hint("automode.modelOrderHint", k)),
            )
            .child(
                button("automode.addModel", !a.working, |s| s.auto.add_model(), k)
                    .key("automode-add-model"),
            ),
    );
    let mut model_list = col().w_full().gap(12.0);
    for (index, entry) in a.models.iter().enumerate() {
        let id = entry.id;
        let revision = entry.revision;
        let number = row()
            .size(40.0, 40.0)
            .center()
            .radius(7.0)
            .fill(k.c.layer_01)
            .child(label((index + 1).to_string(), k).color(k.c.text_muted));
        let picker = if a.options.is_empty() {
            let input=TextInput::new(&entry.spec).plain().text_style(k.ty.ui)
                .width(None)
                .height(40.0)
                .disabled(a.working)
                .label(tr("automode.modelRow").replace("{index}", &(index + 1).to_string()))
                .placeholder(tr("automode.selectModel"))
                .on_edit(move |s: &mut AppState| {
                    s.auto.saved = false;
                    s.auto.error.clear();
                    let row = s.auto.models.iter_mut().find(|row| row.id == id).unwrap();
                    row.revision += 1;
                    row.confirmed = true;
                    row.result = None;
                    &mut row.spec
                })
                .build(k).w_full();
            row().w_full().h(40.0).px(12.0).min_w(0.0).center_y().radius(8.0).border(1.0,k.c.border_weak).fill(k.c.layer_01).focus_within_ring(2.0,2.0,k.c.text_accent).child(input).key(format!("automode-model-input-{id}"))
        } else {
            crate::model_picker::view(s, k, layers, Target::Automode(id), a.working)
        };
        let actions = row()
            .gap(8.0)
            .center_y()
            .child(
                button(
                    "↑",
                    !a.working && index > 0,
                    move |s| s.auto.move_model(id, -1),
                    k,
                )
                .w(40.0)
                .label(tr("automode.moveUp"))
                .key(format!("automode-up-{id}")),
            )
            .child(
                button(
                    "↓",
                    !a.working && index + 1 < a.models.len(),
                    move |s| s.auto.move_model(id, 1),
                    k,
                )
                .w(40.0)
                .label(tr("automode.moveDown"))
                .key(format!("automode-down-{id}")),
            )
            .child(
                button(
                    if a.testing == Some((id, revision)) {
                        "automode.testing"
                    } else {
                        "automode.test"
                    },
                    !a.working
                        && a.available()
                        && !entry.spec.text.trim().is_empty()
                        && a.testing.is_none(),
                    move |s| s.automode_test(id),
                    k,
                )
                .key(format!("automode-test-{id}")),
            )
            .child(
                button("✕", !a.working, move |s| s.auto.remove_model(id), k)
                    .w(40.0)
                    .label(tr("automode.remove"))
                    .color(k.c.danger.fg)
                    .fill(k.c.danger.fg.alpha(0.07))
                    .border(1.0, rune::Color::TRANSPARENT)
                    .key(format!("automode-remove-{id}")),
            );
        let row = if s.workspace.viewport[0] < 760.0 {
            col()
                .w_full()
                .gap(8.0)
                .child(
                    row()
                        .w_full()
                        .gap(10.0)
                        .center_y()
                        .child(number)
                        .child(picker.grow(1.0).min_w(0.0)),
                )
                .child(actions.justify_end())
        } else {
            row()
                .w_full()
                .gap(10.0)
                .center_y()
                .child(number)
                .child(picker.grow(1.0).min_w(0.0))
                .child(actions)
        };
        let mut item = col().w_full().gap(4.0).child(row);
        if let Some((ok, result)) = &entry.result {
            item = item.child(label(result, k).font(k.ty.small).pl(50.0).color(if *ok {
                k.c.text_muted
            } else {
                k.c.danger.fg
            }));
        }
        model_list = model_list.child(item);
    }
    models = models.child(model_list);
    if a.models.is_empty() {
        models = models.child(hint("automode.emptyModels", k));
    }
    models = models.child(
        disclosure(
            "automode.modelRules",
            a.rules,
            |s| s.auto.rules = !s.auto.rules,
            k,
        )
        .key("automode-model-rules"),
    );
    if a.rules {
        models = models.child(hint("automode.modelRulesHint", k));
    }
    body = body.child(card(models, s, k));
    let mut advanced = col().w_full().gap(20.0).child(
        disclosure(
            "automode.advanced",
            a.advanced,
            |s| s.auto.advanced = !s.auto.advanced,
            k,
        )
        .key("automode-advanced"),
    );
    if a.advanced {
        let reasoning = choice(
            "classifierReasoningLevel",
            "automode.reasoning",
            std::iter::once(("".into(), tr("automode.reasoningServer")))
                .chain(
                    ["low", "medium", "high", "xhigh", "max"]
                        .into_iter()
                        .map(|value| (value.into(), value.into())),
                )
                .collect(),
            s,
            k,
            layers,
        );
        let mut fields = vec![reasoning];
        for (key, title) in NUMBERS {
            let default = a.data["defaults"][key]
                .as_u64()
                .map(|value| value.to_string())
                .unwrap_or_default();
            let description = match key {
                "classifierTimeoutMs" => "automode.timeoutHint",
                "fastClassifierMaxTokens" => "automode.maxTokensHint",
                _ => "automode.transcriptHint",
            };
            fields.push(
                col()
                    .w_full()
                    .gap(6.0)
                    .child(field(key, title, s, k, false))
                    .child(hint(&tr(description).replace("{value}", &default), k).font(k.ty.small)),
            );
        }
        let mut budget = col().w_full().gap(16.0);
        let mut iter = fields.into_iter();
        while let Some(first) = iter.next() {
            if let Some(second) = iter.next() {
                budget = budget.child(
                    row()
                        .w_full()
                        .gap(24.0)
                        .child(first.grow(1.0).min_w(0.0))
                        .child(second.grow(1.0).min_w(0.0)),
                );
            } else {
                budget = budget.child(
                    row()
                        .w_full()
                        .gap(24.0)
                        .child(first.grow(1.0).min_w(0.0))
                        .child(row().grow(1.0).min_w(0.0)),
                );
            }
        }
        advanced = advanced.child(
            col()
                .w_full()
                .gap(12.0)
                .child(label(tr("automode.budget"), k).font(rune::TextStyle::new(18.0, 650.0)))
                .child(budget),
        );
        let mut behavior = col()
            .w_full()
            .gap(12.0)
            .child(label(tr("automode.behavior"), k).font(rune::TextStyle::new(18.0, 650.0)));
        for pair in BOOLS.chunks(2) {
            let mut controls = row().w_full().gap(24.0);
            for &(key, title) in pair {
                controls = controls.child(
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(12.0)
                        .center_y()
                        .child(label(tr(title), k).grow(1.0).min_w(0.0))
                        .child(toggle(key, title, s, k)),
                );
            }
            behavior = behavior.child(controls);
        }
        advanced = advanced.child(
            behavior
                .child(hint("automode.behaviorHint", k))
                .child(field("deniedPaths", "automode.deniedPaths", s, k, true))
                .child(hint("automode.deniedPathsHint", k)),
        );
    }
    body = body.child(card(advanced, s, k));
    col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .fill(k.c.layer_01)
        .scroll(ScrollSpec::default())
        .key("automode-scroll")
        .child(col().w_full().px(28.0).py(24.0).items_center().child(body))
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let a = &s.auto;
    if a.data.is_null() {
        return row();
    }
    let count = a.dirty_count();
    let status = if count > 0 {
        tr("automode.unsaved").replace("{count}", &count.to_string())
    } else if a.saved {
        tr("automode.saved")
    } else {
        tr("settingsUi.saveHint")
    };
    let mut body = col().w_full().gap(8.0).child(
        row()
            .w_full()
            .gap(12.0)
            .center_y()
            .child(
                label(status, k)
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .grow(1.0)
                    .min_w(0.0),
            )
            .child(
                button(
                    "automode.discard",
                    count > 0 && !a.working,
                    AppState::automode_discard,
                    k,
                )
                .key("automode-discard"),
            )
            .child(
                button(
                    "i18n.reloadSession",
                    !a.working
                        && !s.selected.is_empty()
                        && a.data["plugin"]["installed"] == true
                        && a.data["plugin"]["enabled"] == true
                        && a.data["plugin"]["error"].is_null(),
                    AppState::automode_reload,
                    k,
                )
                .key("automode-reload"),
            )
            .child(
                button(
                    if a.working {
                        "automode.saving"
                    } else {
                        "i18n.save"
                    },
                    count > 0 && !a.working,
                    AppState::automode_save,
                    k,
                )
                .px(18.0)
                .key("automode-save"),
            ),
    );
    if !a.error.is_empty() {
        body = body.child(
            label(a.error.clone(), k)
                .color(k.c.danger.fg)
                .key("automode-error"),
        );
    }
    col()
        .w_full()
        .max_h(s.workspace.viewport[1] * 0.4)
        .px(28.0)
        .py(16.0)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .fill(crate::general::surface(s, k))
        .child(body)
}
pub fn overlays(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.settings_open {
        return;
    }
    if s.auto.confirm_scope.is_none() && !s.auto.confirm_close {
        return;
    }
    let close = s.auto.confirm_close;
    Dialog::new(
        "automode-confirm",
        tr(if close {
            "settingsUi.discardConfirm"
        } else {
            "automode.discardConfirm"
        }),
    )
    .open(true)
    .fit()
    .width(480.0)
    .on_close(|s: &mut AppState| {
        s.auto.confirm_scope = None;
        s.auto.confirm_close = false;
    })
    .child(
        col()
            .padding(16.0)
            .gap(16.0)
            .child(hint(
                if close {
                    "settingsUi.discardConfirm"
                } else {
                    "automode.discardConfirm"
                },
                k,
            ))
            .child(
                row()
                    .gap(12.0)
                    .child(
                        button(
                            "i18n.cancel",
                            true,
                            |s| {
                                s.auto.confirm_scope = None;
                                s.auto.confirm_close = false;
                            },
                            k,
                        )
                        .key("automode-keep"),
                    )
                    .child(
                        button(
                            "automode.discard",
                            true,
                            move |s| {
                                if close {
                                    s.auto.confirm_close = false;
                                    s.automode_discard();
                                    s.general.open(&s.preferences);
                                    s.close_settings();
                                } else if let Some(scope) = s.auto.confirm_scope.take() {
                                    s.automode_scope(scope);
                                }
                            },
                            k,
                        )
                        .key("automode-confirm-discard"),
                    ),
            ),
    )
    .build(k, layers);
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn automode_scope_popup_keeps_anchor_and_disabled_project_does_not_change_scope() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.workspace.viewport = [width, 650.0];
            s.auto.data = json!({"trusted":false});
            s.auto.select = Some("scope".into());
            let mut runtime = rune::Runtime::new(
                s,
                |s, _| {
                    let k = Kit::neutral(false);
                    let mut layers = Vec::new();
                    let trigger = scope(s, &k, &mut layers).w(160.0);
                    let mut root = col().w_full().h_full().padding(24.0).child(trigger);
                    for layer in layers {
                        root = root.child(layer);
                    }
                    root
                },
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..8 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.presented("automode-scope-menu-trigger").is_some());
            let (bounds, _) = runtime
                .presented("option1")
                .expect("project visible as disabled option");
            runtime.pointer_down(bounds[0] + bounds[2] / 2.0, bounds[1] + bounds[3] / 2.0);
            runtime.pointer_up(bounds[0] + bounds[2] / 2.0, bounds[1] + bounds[3] / 2.0);
            for _ in 0..8 {
                runtime.frame(1.0 / 60.0);
            }
            runtime.update(|s, _| assert_eq!(s.auto.scope, "global"));
        }
    }
    #[test]
    fn automode_primary_controls_fit_both_supported_windows() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.phase = crate::state::Phase::Idle;
            s.workspace.viewport = [width, 650.0];
            s.settings_open = true;
            s.settings.section = crate::settings::Section::Automode;
            let draft = json!({"enabled":false,"classifierModel":"fixture/model","classifierFallbackModels":["fixture/backup"],"classifierReasoningLevel":"low","classifierTimeoutMs":"10000","fastClassifierMaxTokens":"128","maxUserTranscriptTokens":"2048","maxToolTranscriptTokens":"1024","classifyReadOnlyTools":false,"allowInsideWorkingDirectory":false,"logEnabled":false,"logClassifierIo":false,"deniedPaths":"private/**"});
            s.auto.loaded(&json!({"config":{"trusted":true,"plugin":{"installed":true,"enabled":true,"error":null}},"draft":draft,"options":[{"provider":"fixture","id":"model","name":"Fixture"},{"provider":"fixture","id":"backup","name":"Backup"}]}),&s.cwd.text);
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
                "automode-save",
                "automode-discard",
                "automode-reload",
                "automode-add-model",
                "automode-toggle-enabled",
                "automode-test-1",
            ] {
                let (bounds, _) = runtime.presented(key).expect(key);
                assert!(
                    bounds[0] >= 0.0
                        && bounds[1] >= 0.0
                        && bounds[0] + bounds[2] <= width + 0.2
                        && bounds[1] + bounds[3] <= 650.2,
                    "{key}: {bounds:?}"
                );
            }
            runtime.update(|s,_|s.auto.options.clear());for _ in 0..8{runtime.frame(1.0/60.0);}
            let rect=runtime.presented("automode-model-input-1").expect("manual fallback input").0;assert!((rect[3]-40.0).abs()<0.2 && rect[2]>100.0 && rect[0]+rect[2]<=width+0.2,"{width}: {rect:?}");
            assert_eq!(runtime.state.auto.models[0].spec.text,"fixture/model");
        }
    }
}
