use crate::{i18n::t, icons, state::AppState};
use rune::{El, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::{Kit, Placement, Popover, TextInput};
static UP: rune::Icon = rune::Icon::svg(
    "directory-up",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>"#,
);
static DRIVE: rune::Icon = rune::Icon::svg(
    "directory-drive",
    r#"<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 9h12"/><circle cx="11.5" cy="11" r="0.6" fill="currentColor" stroke="none"/></svg>"#,
);
fn icon_action(
    label: String,
    glyph: &'static rune::Icon,
    run: impl Fn(&mut AppState) + 'static,
    k: &Kit,
) -> El {
    row()
        .size(36.0, 36.0)
        .center()
        .radius(6.0)
        .fill(k.c.hover)
        .border(1.0, k.c.border_base)
        .role("button")
        .label(label)
        .focusable(true)
        .press_on_return()
        .hover_fill(k.c.pressed)
        .hit()
        .on_press(run)
        .child(icon(glyph, 16.0).color(k.c.text_muted))
}
fn action(label: String, primary: bool, run: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    row()
        .h(32.0)
        .px(14.0)
        .center()
        .radius(6.0)
        .border(if primary { 0.0 } else { 1.0 }, k.c.border_base)
        .fill(if primary { k.c.bg_accent } else { k.c.hover })
        .hover_fill(if primary { k.c.bg_accent } else { k.c.pressed })
        .role("button")
        .label(label.clone())
        .focusable(true)
        .press_on_return()
        .hit()
        .on_press(run)
        .child(
            text(label)
                .font(TextStyle::new(13.0, if primary { 600.0 } else { 400.0 }))
                .color(if primary {
                    k.c.text_contrast
                } else {
                    k.c.text_muted
                }),
        )
}
fn indicator(kind: &str, k: &Kit) -> El {
    if kind == "unread" {
        col()
            .size(8.0, 8.0)
            .radius(4.0)
            .fill(k.c.text_accent)
            .role("status")
            .label(t("sidebar.newSessionActivity"))
    } else {
        icon(&icons::REFRESH, 12.0)
            .color(k.c.text_accent)
            .looping(rune::LoopSpec::rotation(0.9))
            .role("status")
            .label(t("sidebar.agentRunning"))
    }
}
pub fn selector(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let p = &s.projects;
    let root = p.value["root"].as_str().unwrap_or(&s.cwd.text);
    let label = if !p.home.is_empty() && root.starts_with(&p.home) {
        format!("~{}", &root[p.home.len()..])
    } else {
        root.to_owned()
    };
    let mut trigger = row()
        .w_full()
        .h(29.0)
        .px(10.0)
        .gap(5.0)
        .center_y()
        .radius(7.0)
        .fill(k.c.hover)
        .border(1.0, k.c.border_base)
        .role("button")
        .label(t("sidebar.selectProject"))
        .focusable(true)
        .press_on_return()
        .disabled(s.projects.picker.busy)
        .hover_fill(k.c.pressed)
        .hit()
        .on_press(|s: &mut AppState| {
            s.projects.open = !s.projects.open;
            s.worktrees.open = false;
            if s.projects.open && s.projects.value["showFilter"] == true {
                s.projects.focus = Some("project-filter");
            }
        })
        .child(
            text(label)
                .font(TextStyle::new(11.0, 400.0).mono())
                .color(k.c.text_base)
                .truncate_head()
                .grow(1.0)
                .min_w(0.0),
        );
    if let Some(kind) = p.value["otherActivity"].as_str() {
        trigger = trigger.child(indicator(kind, k));
    }
    let width = (s.sidebar.width() - 20.0).max(180.0);
    let mut body = col().w(width).fill(k.c.bg_base).clip_rounded(8.0);
    if p.value["showFilter"] == true {
        body = body.child(
            row()
                .w_full()
                .px(8.0)
                .py(6.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .child(
                    TextInput::new(&p.query)
                        .label(t("sidebar.filterProjects"))
                        .placeholder(t("sidebar.filterProjects"))
                        .width(None)
                        .height(24.0)
                        .text_style(TextStyle::new(11.0, 400.0).mono().lh(14.85))
                        .plain()
                        .on_edit(|s: &mut AppState| &mut s.projects.query)
                        .build(k)
                        .w_full()
                        .border(1.0, k.c.border_base)
                        .radius(5.0)
                        .px(8.0)
                        .key("project-filter"),
                ),
        );
    }
    let mut list = col().w_full();
    let rows = p.value["projects"].as_array();
    if let Some(rows) = rows {
        for value in rows {
            let root = value["root"].as_str().unwrap_or("").to_owned();
            let target = root.clone();
            let project_key = value["key"].as_str().unwrap_or("").to_owned();
            let selected = value["key"] == p.value["key"];
            let mut line = row()
                .w_full()
                .px(10.0)
                .py(8.0)
                .gap(7.0)
                .center_y()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .role("button")
                .label(root)
                .key(format!(
                    "recent-project-{}",
                    value["key"].as_str().unwrap_or("")
                ))
                .focusable(true)
                .press_on_return()
                .disabled(p.picker.busy)
                .hover_fill(k.c.hover)
                .hit()
                .on_press(move |s: &mut AppState| {
                    s.apply_project(target.clone(), target.clone(), project_key.clone())
                })
                .child(
                    text(if selected { "✓" } else { " " })
                        .w(10.0)
                        .font(TextStyle::new(10.0, 500.0))
                        .color(k.c.text_accent),
                )
                .child(
                    text(value["label"].as_str().unwrap_or("").to_owned())
                        .font(TextStyle::new(11.0, 400.0).mono())
                        .color(if selected {
                            k.c.text_base
                        } else {
                            k.c.text_muted
                        })
                        .truncate_head()
                        .grow(1.0)
                        .min_w(0.0),
                );
            let kind = if value["unread"].as_u64().unwrap_or(0) > 0 {
                Some("unread")
            } else if value["running"].as_u64().unwrap_or(0) > 0 {
                Some("running")
            } else {
                None
            };
            if let Some(kind) = kind {
                line = line.child(indicator(kind, k));
            }
            list = list.child(line);
        }
    }
    if rows.is_none_or(|v| v.is_empty()) && !p.query.text.trim().is_empty() {
        list = list.child(
            text(t("sidebar.noMatchingProjects"))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_faint)
                .px(10.0)
                .py(8.0),
        );
    }
    body = body.child(
        list.max_h((s.workspace.viewport[1] * 0.5).min(380.0))
            .scroll(ScrollSpec::default())
            .key("project-list"),
    );
    for (default, label) in [
        (true, "sidebar.useDefaultDirectory"),
        (false, "sidebar.customPath"),
    ] {
        body = body.child(
            row()
                .w_full()
                .px(10.0)
                .py(8.0)
                .gap(7.0)
                .center_y()
                .role("button")
                .label(t(label))
                .focusable(true)
                .press_on_return()
                .disabled(p.picker.busy)
                .hover_fill(k.c.hover)
                .hit()
                .on_press(move |s: &mut AppState| {
                    if default {
                        s.validate_project(String::new(), true)
                    } else {
                        s.open_project_picker()
                    }
                })
                .child(
                    icon(
                        if default {
                            &icons::FOLDER
                        } else {
                            &icons::PLUS
                        },
                        10.0,
                    )
                    .color(k.c.text_muted),
                )
                .child(
                    text(t(label))
                        .font(TextStyle::new(11.0, 400.0))
                        .color(k.c.text_muted),
                ),
        );
    }
    if !p.error.is_empty() {
        body = body.child(
            text(p.error.clone())
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.danger.fg)
                .wrap()
                .px(10.0)
                .py(8.0),
        );
    }
    let count = layers.len();
    let trigger = Popover::new("open-project")
        .label(t("sidebar.selectProject"))
        .trigger(trigger)
        .open(p.open)
        .placement(Placement::BottomStart)
        .gutter(4.0)
        .padding(0.0)
        .surface_fill(k.c.bg_base)
        .on_close(|s: &mut AppState| {
            s.projects.open = false;
            s.projects.query = Default::default();
            s.projects.error.clear();
        })
        .child(body)
        .build(k, layers);
    if layers.len() > count {
        let popup = layers.pop().unwrap();
        layers.push(
            popup
                .transition(rune::Transition::none())
                .instant_changes()
                .motion_intent(rune::MotionIntent::CUT),
        );
    }
    trigger
}
pub fn picker(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let p = &s.projects.picker;
    if !p.open {
        return;
    }
    let mut list = col().w_full().gap(0.0);
    if p.loading {
        list = list.child(
            text(t("directoryPicker.loadingDirectories"))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_faint)
                .padding(8.0),
        );
    } else {
        let entries = p.drives.as_ref().unwrap_or(&p.directories);
        if entries.is_empty() {
            list = list.child(
                text(t(if p.drives.is_some() {
                    "directoryPicker.noDrives"
                } else {
                    "directoryPicker.noSubdirectories"
                }))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_faint)
                .padding(8.0),
            );
        }
        for entry in entries {
            let path = entry["path"].as_str().unwrap_or("").to_owned();
            let target = path.clone();
            list = list.child(
                row()
                    .w_full()
                    .min_h(if p.drives.is_some() { 34.0 } else { 30.0 })
                    .px(8.0)
                    .py(5.0)
                    .gap(7.0)
                    .center_y()
                    .radius(5.0)
                    .role("button")
                    .label(path)
                    .focusable(true)
                    .press_on_return()
                    .disabled(p.busy)
                    .hover_fill(k.c.hover)
                    .hit()
                    .on_press(move |s: &mut AppState| s.browse_project(target.clone()))
                    .child(
                        icon(
                            if p.drives.is_some() {
                                &DRIVE
                            } else {
                                &icons::FOLDER
                            },
                            14.0,
                        )
                        .color(k.c.text_muted),
                    )
                    .child(
                        text(entry["name"].as_str().unwrap_or("").to_owned())
                            .font(TextStyle::new(11.0, 400.0).mono())
                            .color(k.c.text_muted)
                            .truncate()
                            .grow(1.0)
                            .min_w(0.0),
                    ),
            );
        }
    }
    if !p.error.is_empty() {
        list = list.child(
            text(p.error.clone())
                .font(TextStyle::new(11.0, 400.0).lh(16.0))
                .color(k.c.danger.fg)
                .wrap()
                .padding(8.0),
        );
    }
    let root_drive = p.current.len() <= 3 && p.current.as_bytes().get(1) == Some(&b':');
    let parent = p.parent.clone().unwrap_or_default();
    let panel = col()
        .w(520.0f32.min(s.workspace.viewport[0] - 16.0))
        .h(620.0f32.min(s.workspace.viewport[1] - 16.0))
        .fill(k.c.bg_base)
        .border(1.0, k.c.border_base)
        .radius(10.0)
        .clip_rounded(10.0)
        .role("dialog")
        .label(t("directoryPicker.selectDirectory"))
        .shadow(8.0, 32.0, rune::Color::BLACK.alpha(0.18))
        .key("directory-picker-panel")
        .child(
            row()
                .w_full()
                .px(18.0)
                .py(12.0)
                .center_y()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .child(
                    text(t("directoryPicker.selectDirectory"))
                        .font(TextStyle::new(15.0, 700.0))
                        .color(k.c.text_base)
                        .grow(1.0),
                )
                .child(
                    icon_action(
                        t("i18n.close"),
                        &icons::CLOSE,
                        AppState::close_project_picker,
                        k,
                    )
                    .size(24.0, 24.0)
                    .fill(rune::Color::TRANSPARENT)
                    .border(0.0, k.c.border_base)
                    .disabled(p.busy),
                ),
        )
        .child(
            row()
                .w_full()
                .px(14.0)
                .py(10.0)
                .gap(8.0)
                .center_y()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .child(
                    icon_action(
                        t("directoryPicker.goToParent"),
                        &UP,
                        move |s| s.browse_project(parent.clone()),
                        k,
                    )
                    .disabled(p.loading || p.busy || p.parent.is_none() && !root_drive),
                )
                .child(
                    TextInput::new(&p.path)
                        .label(t("directoryPicker.directoryPath"))
                        .placeholder("/path/to/project or ~/project")
                        .width(None)
                        .height(36.0)
                        .text_style(TextStyle::new(12.0, 400.0).mono().lh(16.0))
                        .plain()
                        .disabled(p.busy)
                        .on_edit(|s: &mut AppState| &mut s.projects.picker.path)
                        .on_change(|s: &mut AppState, _| s.projects.picker.error.clear())
                        .on_submit(|s: &mut AppState, _| {
                            if !s.projects.picker.loading
                                && !s.projects.picker.path.text.trim().is_empty()
                            {
                                s.browse_project(s.projects.picker.path.text.trim().into());
                            }
                        })
                        .build(k)
                        .grow(1.0)
                        .min_w(0.0)
                        .px(10.0)
                        .border(1.0, k.c.border_base)
                        .radius(6.0)
                        .fill(k.c.bg_deep)
                        .border(
                            1.0,
                            if p.path.focused {
                                k.c.text_accent
                            } else {
                                k.c.border_base
                            },
                        )
                        .focus_within_ring(3.0, 0.0, k.c.text_accent.alpha(0.18))
                        .focus_ring_radius(6.0)
                        .key("directory-path"),
                )
                .child(
                    action(
                        t("directoryPicker.go"),
                        false,
                        |s| s.browse_project(s.projects.picker.path.text.trim().into()),
                        k,
                    )
                    .h(36.0)
                    .disabled(p.loading || p.busy || p.path.text.trim().is_empty()),
                ),
        )
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .px(10.0)
                .py(8.0)
                .scroll(ScrollSpec::default())
                .child(list)
                .key("directory-picker-list"),
        )
        .child(
            row()
                .w_full()
                .px(18.0)
                .py(10.0)
                .gap(10.0)
                .center_y()
                .justify_end()
                .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_base)
                .child(
                    action(t("i18n.cancel"), false, AppState::close_project_picker, k)
                        .fill(rune::Color::TRANSPARENT)
                        .disabled(p.busy),
                )
                .child(
                    action(
                        t(if p.busy {
                            "i18n.checking"
                        } else {
                            "directoryPicker.selectThisFolder"
                        }),
                        true,
                        |s| {
                            if s.projects.picker.can_select() {
                                s.validate_project(s.projects.picker.current.clone(), false);
                            }
                        },
                        k,
                    )
                    .disabled(!p.can_select())
                    .opacity(if p.can_select() { 1.0 } else { 0.6 }),
                )
                .key("directory-picker-footer"),
        );
    let panel = if p.busy {
        panel.modal_trap()
    } else {
        panel
            .modal(true, AppState::close_project_picker)
            .modal_click_outside(true)
    };
    layers.push(
        col()
            .key("directory-picker-scrim")
            .transition(rune::Transition::none())
            .instant_changes()
            .motion_intent(rune::MotionIntent::CUT)
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .backdrop_blur(if crate::general::surface(s, k) == rune::Color::WHITE {
                8.0
            } else {
                0.0
            })
            .fill(rune::Color::BLACK.alpha(0.35))
            .a11y_hidden(),
    );
    layers.push(
        col()
            .key("directory-picker-layer")
            .transition(rune::Transition::none())
            .instant_changes()
            .motion_intent(rune::MotionIntent::CUT)
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .padding(8.0)
            .center()
            .child(panel),
    );
}
