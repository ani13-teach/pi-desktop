use crate::{
    i18n::{format, t},
    state::AppState,
};
use rune::{El, Icon, LoopSpec, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::{Kit, TextInput};
static PERSON: Icon = Icon::svg(
    "family-main",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>"#,
);
static ROBOT: Icon = Icon::svg(
    "family-agent",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="7" width="14" height="11" rx="2"/><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4"/></svg>"#,
);
static SPIN: Icon = Icon::svg(
    "family-running",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" opacity="0.25"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>"#,
);
static COMPLETE: Icon = Icon::svg(
    "family-complete",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>"#,
);
static FAILED: Icon = Icon::svg(
    "family-failed",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>"#,
);
static STOPPED: Icon = Icon::svg(
    "family-stopped",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 9h6v6H9z"/></svg>"#,
);
fn label(value: String, size: f32, weight: f32) -> El {
    text(value)
        .font(TextStyle::new(size, weight))
        .nowrap()
        .max_lines(1)
        .truncate()
        .min_w(0.0)
}
pub fn toolbar(s: &AppState, k: &Kit) -> Option<El> {
    let count = s.family.value["count"].as_u64().unwrap_or(0);
    if count == 0 {
        return None;
    }
    let open = s.family.open;
    Some(
        row()
            .h_full()
            .px(12.0)
            .gap(6.0)
            .center_y()
            .fill(if open {
                k.c.pressed
            } else {
                rune::Color::TRANSPARENT
            })
            .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_base)
            .role("button")
            .label(t("agentSwitcher.title"))
            .expanded(open)
            .focusable(true)
            .press_on_return()
            .hit()
            .hover_fill(k.c.hover)
            .on_press(AppState::toggle_family)
            .child(icon(&ROBOT, 12.0).color(if open { k.c.text_base } else { k.c.text_muted }))
            .child(label(t("agentSwitcher.title"), 11.0, 400.0).color(if open {
                k.c.text_base
            } else {
                k.c.text_muted
            }))
            .child(
                row()
                    .min_w(16.0)
                    .h(16.0)
                    .px(4.0)
                    .radius(7.0)
                    .center()
                    .fill(k.c.pressed)
                    .child(label(count.to_string(), 10.0, 400.0).color(k.c.text_accent)),
            )
            .child(
                col()
                    .w_full()
                    .h(2.0)
                    .fill(if open {
                        k.c.text_accent
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .absolute(0.0, 0.0),
            )
            .key("agent-family-trigger"),
    )
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.family.open {
        return;
    }
    let value = &s.family.value;
    let count = value["count"].as_u64().unwrap_or(0);
    let running = value["runningCount"].as_u64().unwrap_or(0);
    let mut head = row()
        .w_full()
        .h(44.0)
        .px(12.0)
        .gap(8.0)
        .center_y()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
        .child(label(t("agentSwitcher.title"), 12.0, 600.0).color(k.c.text_base))
        .child(
            label(
                format("agentSwitcher.count", &[("count", &count.to_string())]),
                11.0,
                400.0,
            )
            .color(k.c.text_faint),
        );
    if running > 0 {
        head = head.child(col().grow(1.0)).child(
            label(
                format(
                    "agentSwitcher.runningCount",
                    &[("count", &running.to_string())],
                ),
                11.0,
                400.0,
            )
            .color(k.c.text_accent),
        );
    }
    let mut body = col().w_full().child(head);
    if count > 8 {
        body = body.child(
            row()
                .w_full()
                .px(8.0)
                .py(8.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                .child(
                    TextInput::new(&s.family.query)
                        .label(t("agentSwitcher.search"))
                        .placeholder(t("agentSwitcher.search"))
                        .width(None)
                        .height(32.0)
                        .text_style(TextStyle::new(12.0, 400.0))
                        .plain()
                        .on_edit(|s: &mut AppState| &mut s.family.query)
                        .build(k)
                        .w_full()
                        .px(10.0)
                        .radius(6.0)
                        .border(1.0, k.c.border_base)
                        .fill(k.c.bg_base)
                        .key("agent-family-search"),
                ),
        );
    }
    if !s.family.error.is_empty() {
        body = body.child(
            text(s.family.error.clone())
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.danger.fg)
                .wrap()
                .px(12.0)
                .py(12.0),
        );
    }
    let mut list = col().w_full();
    let rows = value["rows"].as_array();
    for v in rows.into_iter().flatten() {
        let id = v["id"].as_str().unwrap_or("").to_owned();
        let main = v["main"] == true;
        let selected = v["selected"] == true;
        let running = v["running"] == true;
        let status = v["status"].as_str().unwrap_or("completed");
        let selected_color = k.c.pressed;
        let status_color = if main && !running {
            k.c.text_faint
        } else {
            match status {
                "running" | "starting" => k.c.text_accent,
                "completed" => rune::color::hex("#16a34a").unwrap(),
                "failed" => rune::color::hex("#dc2626").unwrap(),
                "aborted" => rune::color::hex("#d97706").unwrap(),
                _ => k.c.text_faint,
            }
        };
        let mut state = row().gap(6.0).center_y();
        if !main || running {
            let mut image = icon(
                match status {
                    "running" | "starting" => &SPIN,
                    "failed" => &FAILED,
                    "aborted" | "interrupted" => &STOPPED,
                    _ => &COMPLETE,
                },
                13.0,
            )
            .color(status_color);
            if status == "running" || status == "starting" {
                image = image.looping(LoopSpec::rotation(1.0));
            }
            state = state.child(image);
        }
        state = state.child(
            label(v["statusText"].as_str().unwrap_or("").into(), 11.0, 400.0).color(status_color),
        );
        list = list.child(
            row()
                .w_full()
                .h(56.0)
                .px(12.0)
                .gap(9.0)
                .center_y()
                .fill(if selected {
                    selected_color
                } else {
                    rune::Color::TRANSPARENT
                })
                .hover_fill(if selected { selected_color } else { k.c.hover })
                .border_sides(
                    [0.0, 0.0, 0.0, 2.0],
                    if selected {
                        k.c.text_accent
                    } else {
                        rune::Color::TRANSPARENT
                    },
                )
                .child(
                    col()
                        .w_full()
                        .h(1.0)
                        .fill(k.c.border_base)
                        .absolute(0.0, 55.0),
                )
                .role("option")
                .label(v["primary"].as_str().unwrap_or(""))
                .checked(selected)
                .focusable(true)
                .press_on_return()
                .hit()
                .on_press(move |s: &mut AppState| s.select_family_session(id.clone()))
                .child(row().size(28.0, 28.0).center().child(
                    icon(if main { &PERSON } else { &ROBOT }, 17.0).color(if main {
                        k.c.text_muted
                    } else {
                        k.c.text_accent
                    }),
                ))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            label(
                                v["primary"].as_str().unwrap_or("").into(),
                                12.0,
                                if selected { 600.0 } else { 500.0 },
                            )
                            .color(k.c.text_base),
                        )
                        .child(
                            label(v["secondary"].as_str().unwrap_or("").into(), 11.0, 400.0)
                                .color(k.c.text_faint),
                        ),
                )
                .child(state)
                .key(format!(
                    "agent-family-row-{}",
                    v["id"].as_str().unwrap_or("")
                )),
        );
    }
    if rows.is_some_and(|r| r.len() == 1) {
        list = list.child(
            row()
                .w_full()
                .py(22.0)
                .px(12.0)
                .center()
                .child(label(t("agentSwitcher.noMatches"), 12.0, 400.0).color(k.c.text_faint)),
        );
    }
    body = body.child(
        col()
            .w_full()
            .max_h((s.workspace.viewport[1] * 0.58).min(480.0))
            .scroll(ScrollSpec::default())
            .child(list)
            .key("agent-family-list"),
    );
    let rect = s.session_info.rect;
    layers.push(
        col()
            .w(420.0f32.min(rect[2]))
            .max_h((s.workspace.viewport[1] - rect[1] - rect[3]).max(0.0))
            .scroll(ScrollSpec::default())
            .role("listbox")
            .label(t("agentSwitcher.title"))
            .fill(k.c.bg_deep)
            .border_sides([0.0, 1.0, 1.0, 1.0], k.c.border_base)
            .corners([0.0, 0.0, 6.0, 6.0])
            .shadow(10.0, 28.0, rune::Color::BLACK.alpha(0.1))
            .child(body)
            .hit()
            .absolute(rect[0], rect[1] + rect[3])
            .key("agent-family-panel"),
    );
}
