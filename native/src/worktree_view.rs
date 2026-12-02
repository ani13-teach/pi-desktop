use crate::{i18n::t, state::AppState};
static BRANCH: rune::Icon = rune::Icon {
    name: "worktree",
    view: 0.0,
    body: r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>"#,
};
use rune::{El, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Placement, Popover, TextInput};
static TRASH: rune::Icon = rune::Icon::svg(
    "worktree-remove",
    r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>"#,
);
fn primary(label: String, danger: bool, run: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    let background = if danger { k.c.danger.fg } else { k.c.bg_accent };
    let foreground = if danger {
        rune::Color::WHITE
    } else {
        k.c.text_contrast
    };
    row()
        .h(25.0)
        .px(9.0)
        .center()
        .radius(5.0)
        .role("button")
        .label(label.clone())
        .focusable(true)
        .press_on_return()
        .hit()
        .fill(background)
        .on_press(run)
        .child(
            text(label)
                .font(TextStyle::new(11.0, 600.0))
                .color(foreground),
        )
}
fn action(label: String, run: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(label)
        .variant(ButtonVariant::Ghost)
        .on_press(run)
        .build(k)
        .h(28.0)
}
pub fn selector(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> El {
    let w = &s.worktrees;
    let enabled = w.enabled(&s.cwd.text);
    let current = w.current();
    let name = if enabled {
        current
            .and_then(|row| row["branch"].as_str().or_else(|| row["path"].as_str()))
            .unwrap_or("…")
            .to_owned()
    } else {
        t(if w.loading || !w.ready(&s.cwd.text) {
            "sidebar.worktrees"
        } else if w.value["isGit"] == true {
            "sidebar.openRepoRoot"
        } else {
            "sidebar.gitRepoRootOnly"
        })
    };
    let trigger = row()
        .w_full()
        .h(29.0)
        .px(10.0)
        .gap(6.0)
        .center_y()
        .radius(7.0)
        .fill(k.c.hover)
        .border(1.0, k.c.border_base)
        .role("button")
        .label(t("sidebar.switchWorktree"))
        .focusable(enabled)
        .press_on_return()
        .disabled(!enabled)
        .hit()
        .on_press(|s: &mut AppState| {
            s.worktrees.open = !s.worktrees.open;
            s.worktrees.error.clear();
            if s.worktrees.open
                && s.worktrees.value["worktrees"]
                    .as_array()
                    .is_some_and(|rows| rows.len() >= 8)
            {
                s.worktrees.focus = Some("worktree-filter");
            }
        })
        .child(
            icon(&BRANCH, 11.0)
                .font(TextStyle::new(12.0, 500.0))
                .color(k.c.text_faint),
        )
        .child(
            text(name)
                .font(TextStyle::new(11.0, 400.0).mono().lh(14.85))
                .color(if enabled {
                    k.c.text_base
                } else {
                    k.c.text_faint
                })
                .truncate_middle()
                .min_w(0.0)
                .grow(1.0),
        );
    let trigger = if enabled {
        let mut trigger = trigger;
        if current.is_some_and(|row| row["isMain"] == true) {
            trigger = trigger.child(
                text(t("sidebar.main"))
                    .font(TextStyle::new(10.0, 400.0))
                    .color(k.c.text_faint),
            );
        }
        if w.value["worktrees"]
            .as_array()
            .is_some_and(|rows| rows.len() > 1)
        {
            trigger = trigger.child(
                text(w.value["worktrees"].as_array().unwrap().len().to_string())
                    .font(TextStyle::new(10.0, 400.0))
                    .color(k.c.text_faint),
            );
        }
        trigger.child(icon(k.glyph.chevron_down, 9.0).color(k.c.text_faint))
    } else {
        trigger
    };
    if !enabled {
        return trigger;
    }
    let width = (s.sidebar.width() - 20.0).max(180.0);
    let mut body = col()
        .w(width)
        .min_w(0.0)
        .fill(k.c.bg_base)
        .clip_rounded(8.0);
    let rows = w.value["worktrees"].as_array().unwrap();
    if rows.len() >= 8 {
        body = body.child(
            row()
                .w_full()
                .px(8.0)
                .py(6.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .child(
                    TextInput::new(&w.filter)
                        .label("worktree-filter")
                        .placeholder(t("sidebar.filterWorktrees"))
                        .width(None)
                        .height(24.0)
                        .text_style(TextStyle::new(11.0, 400.0).mono().lh(14.85))
                        .plain()
                        .on_edit(|s: &mut AppState| &mut s.worktrees.filter)
                        .build(k)
                        .w_full()
                        .border(1.0, k.c.border_base)
                        .radius(5.0)
                        .px(8.0)
                        .key("worktree-filter"),
                ),
        );
    }
    let needle = w.filter.text.trim().to_lowercase();
    let mut list = col().w_full();
    let mut count = 0;
    for entry in rows {
        let path = entry["path"].as_str().unwrap_or("").to_owned();
        let branch = entry["branch"].as_str().unwrap_or(&path).to_owned();
        if rows.len() >= 8 && !needle.is_empty() && !branch.to_lowercase().contains(&needle) {
            continue;
        }
        count += 1;
        let mut line = row()
            .w_full()
            .min_w(0.0)
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base);
        if w.confirm.as_deref() == Some(&path) {
            let remove = path.clone();
            line = line
                .fill(k.c.danger.fg.alpha(0.06))
                .px(10.0)
                .py(7.0)
                .gap(6.0)
                .child(
                    text(t("sidebar.forceRemoveCheckout"))
                        .font(TextStyle::new(11.0, 400.0))
                        .color(k.c.text_base)
                        .truncate()
                        .grow(1.0)
                        .min_w(0.0),
                )
                .child(
                    primary(
                        t("sidebar.force"),
                        true,
                        move |s| s.worktree_remove(remove.clone(), true),
                        k,
                    )
                    .disabled(w.busy),
                )
                .child(action(
                    t("sidebar.cancel"),
                    |s| s.worktrees.confirm = None,
                    k,
                ));
        } else {
            let selected = current.is_some_and(|row| row["path"] == entry["path"]);
            let target = path.clone();
            line = line.child(
                row()
                    .grow(1.0)
                    .min_w(0.0)
                    .px(10.0)
                    .py(8.0)
                    .gap(7.0)
                    .center_y()
                    .role("button")
                    .label(branch.clone())
                    .focusable(true)
                    .press_on_return()
                    .disabled(w.busy)
                    .hover_fill(k.c.hover)
                    .hit()
                    .on_press(move |s: &mut AppState| s.switch_worktree(target.clone()))
                    .child(
                        text(if selected { "✓" } else { " " })
                            .w(10.0)
                            .font(TextStyle::new(10.0, 500.0))
                            .color(k.c.text_accent),
                    )
                    .child(
                        text(branch)
                            .font(TextStyle::new(11.0, 400.0).mono())
                            .color(if selected {
                                k.c.text_base
                            } else {
                                k.c.text_muted
                            })
                            .truncate_middle()
                            .grow(1.0)
                            .min_w(0.0),
                    )
                    .child(
                        text(if entry["isMain"] == true {
                            t("sidebar.main")
                        } else {
                            String::new()
                        })
                        .font(TextStyle::new(10.0, 400.0))
                        .color(k.c.text_faint),
                    ),
            );
            if entry["isMain"] != true {
                let target = path.clone();
                line = line.child(
                    row()
                        .size(34.0, 28.0)
                        .center()
                        .role("button")
                        .label(t("sidebar.removeWorktreeTitle").replace("{path}", &path))
                        .focusable(true)
                        .press_on_return()
                        .disabled(w.busy)
                        .hover_fill(k.c.danger.fg.alpha(0.08))
                        .hit()
                        .on_press(move |s: &mut AppState| s.worktree_remove(target.clone(), false))
                        .child(icon(&TRASH, 12.0).color(k.c.text_faint)),
                );
            }
        }
        list = list.child(line);
    }
    if count == 0 {
        list = list.child(
            text(t("sidebar.noMatchingWorktrees"))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_faint)
                .px(10.0)
                .py(8.0),
        );
    }
    body = body.child(
        list.max_h((s.workspace.viewport[1] * 0.4).max(100.0).min(300.0))
            .scroll(ScrollSpec::default())
            .key("worktree-list"),
    );
    if !w.new_open {
        body = body.child(
            row()
                .w_full()
                .px(10.0)
                .py(8.0)
                .gap(7.0)
                .center_y()
                .role("button")
                .label(t("sidebar.newWorktree"))
                .focusable(true)
                .press_on_return()
                .disabled(w.busy)
                .hover_fill(k.c.hover)
                .hit()
                .on_press(|s: &mut AppState| {
                    s.worktrees.new_open = true;
                    s.worktrees.error.clear();
                    s.worktrees.focus = Some("worktree-branch");
                })
                .child(icon(&crate::icons::PLUS, 12.0).color(k.c.text_muted))
                .child(
                    text(t("sidebar.newWorktree"))
                        .font(TextStyle::new(11.0, 400.0))
                        .color(k.c.text_muted),
                ),
        );
    } else {
        body = body.child(
            col()
                .w_full()
                .px(8.0)
                .py(6.0)
                .gap(5.0)
                .child(
                    TextInput::new(&w.branch)
                        .label("worktree-branch")
                        .placeholder(t("sidebar.branchName"))
                        .width(None)
                        .height(24.0)
                        .text_style(TextStyle::new(11.0, 400.0).mono().lh(14.85))
                        .plain()
                        .on_edit(|s: &mut AppState| &mut s.worktrees.branch)
                        .on_submit(|s: &mut AppState, _| s.worktree_create())
                        .build(k)
                        .w_full()
                        .border(1.0, k.c.border_base)
                        .radius(5.0)
                        .px(8.0)
                        .key("worktree-branch"),
                )
                .child(
                    row()
                        .w_full()
                        .gap(5.0)
                        .child(
                            primary(
                                t(if w.busy {
                                    "sidebar.creating"
                                } else {
                                    "sidebar.create"
                                }),
                                false,
                                |s| s.worktree_create(),
                                k,
                            )
                            .disabled(w.busy || w.branch.text.trim().is_empty())
                            .grow(1.0),
                        )
                        .child(
                            action(
                                t("sidebar.cancel"),
                                |s| {
                                    s.worktrees.new_open = false;
                                    s.worktrees.branch = Default::default();
                                    s.worktrees.error.clear();
                                },
                                k,
                            )
                            .grow(1.0),
                        ),
                ),
        );
    }
    if !w.error.is_empty() {
        body = body.child(
            text(w.error.clone())
                .font(TextStyle::new(11.0, 400.0).lh(14.85))
                .color(k.c.danger.fg)
                .wrap()
                .w_full()
                .px(10.0)
                .py(8.0),
        );
    }
    let count = layers.len();
    let trigger = Popover::new("worktree-picker")
        .label(t("sidebar.switchWorktree"))
        .trigger(trigger)
        .open(w.open)
        .placement(Placement::BottomStart)
        .gutter(4.0)
        .padding(0.0)
        .surface_fill(k.c.bg_base)
        .on_close(|s: &mut AppState| {
            s.worktrees.open = false;
            s.worktrees.new_open = false;
            s.worktrees.branch = Default::default();
            s.worktrees.focus = None;
            s.worktrees.filter = Default::default();
            s.worktrees.error.clear();
            s.worktrees.confirm = None;
        })
        .child(body)
        .build(k, layers);
    if layers.len() > count {
        let popup = layers.pop().unwrap();
        layers.push(
            popup
                .transition(rune::Transition {
                    insertion: rune::Effect::IDENTITY,
                    removal: rune::Effect::opacity(0.0),
                    springs: rune::SpringPair::new(
                        rune::Spring::new(0.001, 0.0),
                        rune::Spring::new(0.12, 0.0),
                    ),
                    ..rune::Transition::identity()
                })
                .instant_changes()
                .motion_intent(rune::MotionIntent::CUT),
        );
    }
    trigger
}
