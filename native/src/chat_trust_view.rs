use crate::{i18n::t, state::AppState};
use rune::{El, Icon, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::Kit;
static WARNING: Icon = Icon::svg(
    "chat-trust-warning",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="M12 8v4M12 16h.01"/></svg>"#,
);
static SHIELD: Icon = Icon::svg(
    "chat-trust-shield",
    r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>"#,
);
pub fn toolbar(s: &AppState, k: &Kit) -> Option<El> {
    if !s.trust.warning() {
        return None;
    }
    let color = rune::color::hex("#d97706").unwrap();
    Some(
        row()
            .h_full()
            .px(12.0)
            .gap(6.0)
            .center_y()
            .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_base)
            .role("button")
            .label(t("trust.resourcesNotLoaded"))
            .focusable(true)
            .press_on_return()
            .hit()
            .on_press(AppState::open_chat_trust)
            .child(icon(&WARNING, 13.0).color(color))
            .child(
                text(t("trust.resourcesNotLoaded"))
                    .font(TextStyle::new(11.0, 400.0))
                    .color(color)
                    .nowrap(),
            )
            .key("chat-project-trust"),
    )
}
fn button(value: &str, submit: bool, busy: bool, k: &Kit) -> El {
    let e = row()
        .h(32.0)
        .px(12.0)
        .center()
        .radius(5.0)
        .border(
            1.0,
            if submit {
                k.c.text_accent
            } else {
                k.c.border_base
            },
        )
        .fill(if submit {
            k.c.bg_accent
        } else {
            rune::Color::TRANSPARENT
        })
        .role("button")
        .label(t(value))
        .focusable(true)
        .press_on_return()
        .hit()
        .disabled(busy)
        .opacity(if submit && busy { 0.7 } else { 1.0 })
        .child(
            text(t(value))
                .font(TextStyle::new(12.0, if submit { 600.0 } else { 400.0 }))
                .color(if submit {
                    k.c.submit_fg
                } else {
                    k.c.text_muted
                }),
        );
    if submit {
        e.on_press(AppState::confirm_chat_trust)
            .key("chat-confirm-trust")
    } else {
        e.on_press(AppState::close_chat_trust)
            .key("chat-cancel-trust")
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.trust.open {
        return;
    }
    let busy = s.trust.busy;
    let mut description = col()
        .min_w(0.0)
        .grow(1.0)
        .child(
            text(t("trust.dialogTitle"))
                .font(TextStyle::new(15.0, 700.0))
                .color(k.c.text_base)
                .wrap()
                .w_full(),
        )
        .child(
            text(t("trust.dialogBody"))
                .font(TextStyle::new(12.0, 400.0).lh(19.2))
                .color(k.c.text_muted)
                .wrap()
                .w_full()
                .mt(7.0),
        )
        .child(
            text(s.trust.cwd.clone())
                .font(TextStyle::new(11.0, 400.0).mono().lh(18.0))
                .color(k.c.text_base)
                .wrap()
                .w_full()
                .px(10.0)
                .py(8.0)
                .border(1.0, k.c.border_base)
                .radius(5.0)
                .fill(k.c.bg_base)
                .mt(10.0),
        );
    if !s.trust.error.is_empty() {
        description = description.child(
            text(s.trust.error.clone())
                .font(TextStyle::new(12.0, 400.0).lh(18.0))
                .color(rune::color::hex("#ef4444").unwrap())
                .wrap()
                .w_full()
                .mt(10.0)
                .role("alert"),
        );
    }
    let content = row()
        .w_full()
        .px(18.0)
        .pt(18.0)
        .pb(14.0)
        .gap(12.0)
        .items_start()
        .child(
            icon(&SHIELD, 20.0)
                .color(rune::color::hex("#f59e0b").unwrap())
                .mt(1.0),
        )
        .child(description);
    let footer = row()
        .w_full()
        .px(18.0)
        .py(10.0)
        .gap(8.0)
        .center_y()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_base)
        .child(col().grow(1.0))
        .child(button("trust.cancel", false, busy, k))
        .child(button(
            if busy {
                "trust.trusting"
            } else {
                "trust.trustProject"
            },
            true,
            busy,
            k,
        ));
    let panel = col()
        .w_full()
        .max_w(440.0)
        .max_h((s.workspace.viewport[1] - 32.0).max(0.0))
        .shrink()
        .min_h(0.0)
        .fill(k.c.bg_deep)
        .border(1.0, k.c.border_base)
        .radius(if s.theme == "light" { 16.0 } else { 8.0 })
        .child(
            col()
                .w_full()
                .shrink()
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .child(content),
        )
        .child(footer)
        .role("dialog")
        .label(t("trust.dialogTitle"))
        .key("chat-project-trust-dialog");
    let panel = if busy {
        panel.modal_trap()
    } else {
        panel
            .modal(true, |s: &mut AppState| s.close_chat_trust())
            .modal_click_outside(true)
    };
    layers.push(
        col()
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .fill(rune::Color::BLACK.alpha(0.4))
            .a11y_hidden()
            .key("chat-project-trust-scrim"),
    );
    layers.push(
        col()
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .padding(16.0)
            .center()
            .child(
                col()
                    .w_full()
                    .max_w(440.0)
                    .shrink()
                    .min_h(0.0)
                    .radius(if s.theme == "light" { 16.0 } else { 8.0 })
                    .fill(k.c.bg_deep)
                    .box_shadow(if s.theme == "light" {
                        rune::Shadow {
                            y: 24.0,
                            blur: 80.0,
                            spread: -16.0,
                            color: rune::color::hex("#1a3968").unwrap().alpha(0.30),
                            ..Default::default()
                        }
                    } else {
                        rune::Shadow {
                            y: 12.0,
                            blur: 36.0,
                            color: rune::Color::BLACK.alpha(0.24),
                            ..Default::default()
                        }
                    })
                    .box_shadow(if s.theme == "light" {
                        rune::Shadow {
                            y: 4.0,
                            blur: 16.0,
                            color: rune::color::hex("#1a3968").unwrap().alpha(0.08),
                            ..Default::default()
                        }
                    } else {
                        rune::Shadow::default()
                    })
                    .child(panel),
            )
            .key("chat-project-trust-layer"),
    );
}
