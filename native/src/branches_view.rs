use crate::{i18n::t, state::AppState};
static BRANCH: rune::Icon = rune::Icon::svg(
    "branches",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v12M18 9a9 9 0 0 1-9 9"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/></svg>"#,
);
use rune::{El, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::Kit;
pub fn toolbar(s: &AppState, k: &Kit) -> Option<El> {
    if s.branches.display["hasBranches"] != true {
        return None;
    }
    let open = s.branches.open;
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
            .label(t("i18n.branches"))
            .expanded(open)
            .focusable(true)
            .press_on_return()
            .hit()
            .hover_fill(k.c.hover)
            .on_press(AppState::toggle_branches)
            .child(icon(&BRANCH, 12.0).color(k.c.text_accent))
            .child(
                text(t("i18n.branches"))
                    .font(TextStyle::new(11.0, 400.0))
                    .color(k.c.text_muted),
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
            .key("branches-trigger"),
    )
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.branches.open {
        return;
    }
    let rect = s.session_info.rect;
    let mut body = col().w_full().pt(4.0).pb(8.0).px(12.0).key("branches-list");
    if !s.branches.error.is_empty() {
        body = body.child(
            text(s.branches.error.clone())
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.danger.fg)
                .wrap()
                .py(6.0),
        );
    }
    if let Some(rows) = s.branches.display["rows"].as_array() {
        for v in rows {
            let id = v["id"].as_str().unwrap_or("").to_owned();
            let active = v["active"] == true;
            let path = v["onPath"] == true;
            let label = v["label"].as_str().unwrap_or("").to_owned();
            let mut item = row()
                .w_full()
                .h(24.0)
                .center_y()
                .role("button")
                .label(label.clone())
                .focusable(true)
                .press_on_return()
                .hit()
                .hover_fill(k.c.hover)
                .disabled(s.branches.loading)
                .on_press(move |s: &mut AppState| s.select_branch(id.clone()))
                .key(format!("branch-row-{}", v["id"].as_str().unwrap_or("")));
            if let Some(lines) = v["lines"].as_array() {
                for line in lines {
                    item = item.child(col().w(16.0).h_full().children((line == true).then(|| {
                        col()
                            .w(1.0)
                            .h_full()
                            .fill(k.c.border_base)
                            .absolute(7.0, 0.0)
                    })));
                }
            }
            item = item
                .child(
                    col()
                        .w(16.0)
                        .h_full()
                        .child(
                            col()
                                .w(1.0)
                                .h(if v["last"] == true { 12.0 } else { 24.0 })
                                .fill(k.c.border_base)
                                .absolute(7.0, 0.0),
                        )
                        .child(
                            col()
                                .w(9.0)
                                .h(1.0)
                                .fill(k.c.border_base)
                                .absolute(7.0, 12.0),
                        ),
                )
                .child(
                    col()
                        .size(7.0, 7.0)
                        .radius(3.5)
                        .fill(if active {
                            k.c.text_accent
                        } else if path {
                            k.c.text_muted
                        } else {
                            k.c.border_base
                        })
                        .border(if active { 0.0 } else { 1.0 }, k.c.text_faint),
                )
                .child(col().w(6.0));
            if let Some(role) = v["role"].as_str() {
                item = item
                    .child(
                        row()
                            .px(4.0)
                            .h(16.0)
                            .center()
                            .radius(3.0)
                            .border(
                                1.0,
                                if role == "user" {
                                    k.c.text_accent.alpha(0.2)
                                } else {
                                    k.c.border_base
                                },
                            )
                            .fill(if role == "user" {
                                k.c.text_accent.alpha(0.08)
                            } else {
                                k.c.hover
                            })
                            .child(
                                text(if role == "user" { "U" } else { "A" })
                                    .font(TextStyle::new(9.0, 400.0).mono())
                                    .color(if role == "user" {
                                        k.c.text_accent
                                    } else {
                                        k.c.text_faint
                                    }),
                            ),
                    )
                    .child(col().w(5.0));
            }
            if let Some(skipped) = v["skipped"].as_u64().filter(|n| *n > 0) {
                item = item
                    .child(
                        text(format!("+{skipped}"))
                            .font(TextStyle::new(10.0, 400.0))
                            .color(k.c.text_faint),
                    )
                    .child(col().w(5.0));
            }
            item = item.child(
                text(label)
                    .font(TextStyle::new(11.0, if active { 500.0 } else { 400.0 }))
                    .color(if active {
                        k.c.text_base
                    } else if path {
                        k.c.text_muted
                    } else {
                        k.c.text_faint
                    })
                    .nowrap()
                    .max_lines(1)
                    .truncate()
                    .grow(1.0)
                    .min_w(0.0),
            );
            body = body.child(item);
        }
    }
    layers.push(
        col()
            .w(rect[2])
            .max_h(260.0f32.min((s.workspace.viewport[1] - rect[1] - rect[3]).max(0.0)))
            .scroll(ScrollSpec::default())
            .fill(k.c.bg_deep)
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
            .child(body)
            .hit()
            .key("branches-panel")
            .absolute(rect[0], rect[1] + rect[3]),
    );
}
