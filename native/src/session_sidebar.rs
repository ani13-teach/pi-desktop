use crate::{
    bridge::encode_path,
    i18n::t,
    state::{AppState, Event},
};
use rune::{El, TextEdit, TextStyle, Tx, col, icon, row, text};
use rune_kit::{Kit, TextInput};
use serde_json::{Value, json};
#[derive(Default)]
pub struct Sidebar {
    pub hover: Option<String>,
    pub rename: Option<String>,
    pub edit: TextEdit,
    pub confirm: Option<String>,
    pub busy: Option<String>,
    pub error: String,
    request: u64,
    focus: bool,
}
pub struct Done {
    request: u64,
    id: String,
    delete: bool,
    result: Result<Value, String>,
}
impl AppState {
    pub fn sidebar_begin_rename(&mut self, id: String) {
        if self.sidebar_actions.busy.is_some() {
            return;
        }
        let Some(session) = self
            .sessions
            .iter()
            .find(|s| s["id"] == id && s["transient"] != true)
        else {
            return;
        };
        let title = crate::view::session_title(session);
        self.sidebar_actions.rename = Some(id);
        self.sidebar_actions.edit = TextEdit::new(title);
        self.sidebar_actions.edit.focused = true;
        let len = self.sidebar_actions.edit.text.len();
        self.sidebar_actions.edit.set_selection(0, len);
        self.sidebar_actions.confirm = None;
        self.sidebar_actions.error.clear();
        self.sidebar_actions.focus = true;
    }
    pub fn sidebar_cancel_rename(&mut self) {
        self.sidebar_actions.rename = None;
        self.sidebar_actions.edit = TextEdit::default();
        self.sidebar_actions.error.clear();
        self.sidebar_actions.focus = false;
    }
    pub fn sidebar_commit_rename(&mut self) {
        let Some(id) = self.sidebar_actions.rename.clone() else {
            return;
        };
        if self.sidebar_actions.busy.is_some() {
            return;
        }
        let Some(session) = self.sessions.iter().find(|s| s["id"] == id) else {
            self.sidebar_cancel_rename();
            return;
        };
        let name = crate::composer::js_trim(&self.sidebar_actions.edit.text).to_owned();
        if self.sidebar_actions.edit.text == crate::view::session_title(session)
            || name == session["name"].as_str().unwrap_or("")
        {
            self.sidebar_cancel_rename();
            return;
        }
        self.sidebar_mutate(id, false, Some(name));
    }
    pub fn sidebar_delete_click(&mut self, id: String, force: bool) {
        if self.sidebar_actions.busy.is_some()
            || self
                .sessions
                .iter()
                .all(|s| s["id"] != id || s["transient"] == true)
        {
            return;
        }
        self.sidebar_cancel_rename();
        if force {
            self.sidebar_mutate(id, true, None);
        } else {
            self.sidebar_actions.confirm = Some(id);
            self.sidebar_actions.error.clear();
        }
    }
    fn sidebar_mutate(&mut self, id: String, delete: bool, name: Option<String>) {
        self.sidebar_actions.request += 1;
        let request = self.sidebar_actions.request;
        self.sidebar_actions.busy = Some(id.clone());
        self.sidebar_actions.error.clear();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, e| {
            let result = client
                .http_method_response(
                    if delete { "DELETE" } else { "PATCH" },
                    &format!("/api/sessions/{}", encode_path(&id)),
                    name.map(|name| json!({"name":name})),
                )
                .and_then(|(status, value)| {
                    if status < 300 {
                        Ok(value)
                    } else {
                        Err(value["error"]
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| format!("HTTP {status}")))
                    }
                })
                .map_err(|error| {
                    client
                        .call(
                            "native.composer-ui",
                            json!({"operation":"message","message":error,"locale":locale}),
                        )
                        .ok()
                        .and_then(|v| v["text"].as_str().map(str::to_owned))
                        .unwrap_or(error)
                });
            e.send(Event::Sidebar(Done {
                request,
                id,
                delete,
                result,
            }));
        });
    }
    pub fn sidebar_done(&mut self, done: Done) {
        if done.request != self.sidebar_actions.request
            || self.sidebar_actions.busy.as_deref() != Some(&done.id)
        {
            return;
        }
        self.sidebar_actions.busy = None;
        match done.result {
            Ok(_) => {
                self.sidebar_actions.error.clear();
                self.sidebar_actions.rename = None;
                self.sidebar_actions.confirm = None;
                if done.delete {
                    let mut ids = std::collections::HashSet::from([done.id.clone()]);
                    loop {
                        let before = ids.len();
                        for s in &self.sessions {
                            if s["relation"]["kind"] == "subagent"
                                && s["relation"]["parentSessionId"]
                                    .as_str()
                                    .is_some_and(|parent| ids.contains(parent))
                            {
                                if let Some(id) = s["id"].as_str() {
                                    ids.insert(id.into());
                                }
                            }
                        }
                        if before == ids.len() {
                            break;
                        }
                    }
                    let removed = ids.contains(&self.selected);
                    let sessions = self
                        .sessions
                        .iter()
                        .filter(|s| !ids.contains(s["id"].as_str().unwrap_or("")))
                        .cloned()
                        .collect();
                    if removed {
                        self.start_empty_session();
                    }
                    self.update_sessions(sessions);
                    for id in ids {
                        self.drafts.remove(&id);
                        self.image_drafts.remove(&id);
                        self.activity.unread.remove(&id);
                        self.activity.running.remove(&id);
                    }
                }
                self.refresh();
            }
            Err(error) => {
                if done.delete {
                    self.sidebar_actions.confirm = Some(done.id);
                }
                self.sidebar_actions.error = error;
            }
        }
    }
    pub fn sidebar_tick(&mut self, tx: &mut Tx) {
        if self.sidebar_actions.focus {
            self.sidebar_actions.focus = false;
            tx.focus("sidebar-rename", false);
        }
    }
}
#[cfg(test)]
#[path = "session_sidebar_tests.rs"]
mod tests;
static PENCIL: rune::Icon = rune::Icon::svg(
    "sidebar-rename",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>"#,
);
static TRASH: rune::Icon = rune::Icon::svg(
    "sidebar-delete",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6l-1 14H6L5 6M10 11v6M14 11v6M9 6V3h6v3"/></svg>"#,
);
fn action(
    label: String,
    glyph: &'static rune::Icon,
    run: impl Fn(&mut AppState, &mut Tx) + 'static,
    k: &Kit,
) -> El {
    row()
        .size(32.0, 32.0)
        .center()
        .radius(7.0)
        .border(1.0, k.c.border_base)
        .fill(k.c.hover)
        .hover_fill(k.c.pressed)
        .role("button")
        .label(label)
        .focusable(true)
        .press_on_return()
        .hit()
        .on_press_tx(run)
        .child(icon(glyph, 14.0).color(k.c.text_muted))
}
pub fn view(s: &AppState, index: usize, k: &Kit, selected: rune::Color) -> El {
    let v = &s.sessions[index];
    let id = v["id"].as_str().unwrap_or("").to_owned();
    let title = crate::view::session_title(v);
    let a = &s.sidebar_actions;
    let confirmation = a.confirm.as_ref() == Some(&id);
    let renaming = a.rename.as_ref() == Some(&id);
    let busy = a.busy.as_ref() == Some(&id);
    let hover = id.clone();
    let select = id.clone();
    let focused = s.selected == id;
    let light = s.theme == "light" || (s.theme == "auto" && !k.dark);
    let red = rune::color::hex("#ef4444").unwrap();
    let mut item = row()
        .key(format!("sidebar-row-{id}"))
        .w_full()
        .h(54.0)
        .pl(if light { 10.0 } else { 14.0 })
        .pr(if light { 2.0 } else { 8.0 })
        .radius(if light { 10.0 } else { 0.0 })
        .gap(6.0)
        .center_y()
        .border_sides(
            [0.0, 0.0, 0.0, 2.0],
            if confirmation {
                red
            } else if focused {
                k.c.text_accent
            } else {
                rune::Color::TRANSPARENT
            },
        )
        .fill(if confirmation {
            red.alpha(0.06)
        } else if focused {
            selected
        } else {
            rune::Color::TRANSPARENT
        })
        .hover_fill(if confirmation {
            red.alpha(0.06)
        } else if focused {
            selected
        } else {
            k.c.hover
        })
        .opacity(if busy { 0.5 } else { 1.0 })
        .on_hover_change(move |s: &mut AppState, inside, _| {
            if inside {
                s.sidebar_actions.hover = Some(hover.clone())
            } else if s.sidebar_actions.hover.as_ref() == Some(&hover) {
                s.sidebar_actions.hover = None;
            }
        });
    if confirmation {
        let short = String::from_utf16_lossy(&title.encode_utf16().take(22).collect::<Vec<_>>());
        item = item.child(
            text(t("sidebar.deleteSession").replace(
                "{title}",
                &format!(
                    "{short}{}",
                    if title.encode_utf16().count() > 22 {
                        "…"
                    } else {
                        ""
                    }
                ),
            ))
            .font(TextStyle::new(12.0, 400.0))
            .color(k.c.text_base)
            .nowrap()
            .max_lines(1)
            .truncate()
            .grow(1.0)
            .min_w(0.0),
        );
        let mut buttons = row().gap(5.0).center_y();
        for (delete, label) in [(true, "sidebar.delete"), (false, "sidebar.cancel")] {
            let target = id.clone();
            buttons = buttons.child(
                row()
                    .h(30.0)
                    .px(11.0)
                    .gap(4.0)
                    .radius(6.0)
                    .fill(if delete { red } else { k.c.bg_base })
                    .border(if delete { 0.0 } else { 1.0 }, k.c.border_base)
                    .center()
                    .role("button")
                    .label(t(label))
                    .key(if delete {
                        "sidebar-delete-confirm"
                    } else {
                        "sidebar-delete-cancel"
                    })
                    .focusable(true)
                    .press_on_return()
                    .disabled(busy)
                    .hit()
                    .on_press(move |s: &mut AppState| {
                        if delete {
                            s.sidebar_delete_click(target.clone(), true)
                        } else {
                            s.sidebar_actions.confirm = None;
                            s.sidebar_actions.error.clear();
                        }
                    })
                    .children(if delete {
                        vec![icon(&TRASH, 12.0).color(rune::Color::WHITE)]
                    } else {
                        vec![]
                    })
                    .child(
                        text(t(label))
                            .font(TextStyle::new(12.0, if delete { 600.0 } else { 500.0 }))
                            .color(if delete {
                                rune::Color::WHITE
                            } else {
                                k.c.text_muted
                            }),
                    ),
            );
        }
        item = item.child(buttons);
    } else if renaming {
        item = item.child(
            TextInput::new(&a.edit)
                .label(t("sidebar.rename"))
                .width(None)
                .height(30.0)
                .text_style(TextStyle::new(12.0, 400.0))
                .plain()
                .disabled(busy)
                .on_edit(|s: &mut AppState| &mut s.sidebar_actions.edit)
                .on_submit(|s: &mut AppState, _| s.sidebar_commit_rename())
                .on_blur(|s: &mut AppState, _| s.sidebar_commit_rename())
                .on_key(|s: &mut AppState, key, _| {
                    if key.key == rune::Key::Escape {
                        s.sidebar_cancel_rename();
                        true
                    } else {
                        false
                    }
                })
                .build(k)
                .px(8.0)
                .radius(5.0)
                .border(1.0, k.c.text_accent)
                .grow(1.0)
                .min_w(0.0)
                .key("sidebar-rename"),
        );
    } else {
        let display = s.projects.value["sessions"]
            .as_array()
            .and_then(|rows| rows.iter().find(|row| row["id"] == id));
        let mut metadata = row().w_full().gap(8.0).center_y();
        metadata = metadata.child(
            crate::session_activity::indicator(s, &id, k).unwrap_or_else(|| {
                text(
                    display
                        .and_then(|v| v["age"].as_str())
                        .unwrap_or_else(|| v["modified"].as_str().unwrap_or(""))
                        .to_owned(),
                )
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_faint)
                .nowrap()
                .max_lines(1)
                .truncate()
            }),
        );
        metadata = metadata.child(
            text(
                display
                    .and_then(|v| v["messages"].as_str())
                    .map(str::to_owned)
                    .unwrap_or_else(|| {
                        t("sidebar.messagesCount").replace(
                            "{count}",
                            &v["messageCount"].as_u64().unwrap_or(0).to_string(),
                        )
                    }),
            )
            .font(TextStyle::new(11.0, 400.0))
            .color(k.c.text_faint)
            .nowrap(),
        );
        if v["isWorktree"] == true {
            if let Some(branch) = v["branch"].as_str() {
                metadata = metadata.child(
                    text(format!("⑂ {branch}"))
                        .font(TextStyle::new(11.0, 400.0))
                        .color(k.c.text_accent)
                        .nowrap()
                        .truncate()
                        .min_w(0.0),
                );
            }
        }
        item = item
            .role("button")
            .label(title.clone())
            .focusable(true)
            .press_on_return()
            .hit()
            .on_press(move |s: &mut AppState| s.select(select.clone()))
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .gap(2.0)
                    .child(
                        text(title)
                            .font(
                                TextStyle::new(12.0, if focused { 500.0 } else { 400.0 }).lh(16.8),
                            )
                            .color(k.c.text_base)
                            .nowrap()
                            .max_lines(1)
                            .truncate()
                            .w_full(),
                    )
                    .child(metadata),
            );
        if a.hover.as_ref() == Some(&id) && v["transient"] != true {
            let target = id.clone();
            item = item.child(
                action(
                    t("sidebar.rename"),
                    &PENCIL,
                    move |s, _| s.sidebar_begin_rename(target.clone()),
                    k,
                )
                .disabled(busy),
            );
            let target = id.clone();
            item = item.child(
                action(
                    t("sidebar.deleteWithShiftClick"),
                    &TRASH,
                    move |s, tx| s.sidebar_delete_click(target.clone(), tx.mods().shift),
                    k,
                )
                .disabled(busy),
            );
        }
    }
    let item = col().w_full().px(if light { 6.0 } else { 0.0 }).child(item);
    if !a.error.is_empty() && (renaming || confirmation || busy) {
        col().w_full().child(item).child(
            text(a.error.clone())
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.danger.fg)
                .wrap()
                .px(14.0),
        )
    } else {
        item
    }
}
