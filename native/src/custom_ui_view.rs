use crate::{custom_ui, i18n::t, state::AppState};
use rune::{El, TextStyle, col, row, text, text_input};
use rune_kit::Kit;
fn label(value: impl Into<String>, size: f32, weight: f32, k: &Kit) -> El {
    text(value)
        .font(TextStyle::new(size, weight))
        .color(k.c.text_base)
        .min_w(0.0)
}
fn button(value: String, key: &str, k: &Kit, action: impl Fn(&mut AppState) + 'static) -> El {
    row()
        .key(key)
        .px(9.0)
        .py(5.0)
        .radius(6.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .hover_fill(k.c.hover)
        .role("button")
        .label(value.clone())
        .focusable(true)
        .hit()
        .on_press(action)
        .child(label(value, 12.0, 400.0, k).color(k.c.text_muted))
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let state = &s.custom_ui;
    if state.request.is_none() || s.settings_open || s.images.viewer.is_some() {
        return;
    }
    let [x, y, w, h] = s.extension_dialog.bounds;
    if w <= 40.0 || h <= 40.0 {
        return;
    }
    let width = (w - 40.0).min(920.0);
    let height = (h - 40.0).min(760.0);
    let mut overlay = col()
        .key("custom-overlay")
        .absolute(x + 20.0, y + 20.0)
        .w(w - 40.0)
        .h(h - 40.0)
        .min_h(0.0)
        .items_center();
    if state.collapsed {
        let mut expand = row()
            .key("custom-expand")
            .w(width)
            .gap(10.0)
            .px(12.0)
            .py(10.0)
            .radius(8.0)
            .fill(k.c.bg_base)
            .shadow(12.0, 32.0, rune::Color::BLACK.alpha(0.18))
            .border(1.0, k.c.border_weak)
            .role("button")
            .label(format!(
                "{} · {} · {}",
                t("chat.extensionPending"),
                t("chat.extensionPanel"),
                t("chat.extensionExpand")
            ))
            .focusable(true)
            .expanded(false)
            .hit()
            .on_press(|s: &mut AppState| {
                s.custom_ui.collapsed = false;
            })
            .child(label(t("chat.extensionPending"), 11.0, 650.0, k).color(k.c.text_accent))
            .child(
                label(t("chat.extensionPanel"), 13.0, 600.0, k)
                    .truncate()
                    .grow(1.0),
            );
        if !state.summary.is_empty() {
            expand = expand.child(
                label(&state.summary, 12.0, 400.0, k)
                    .color(k.c.text_faint)
                    .truncate()
                    .max_w(width * 0.34),
            );
        }
        expand =
            expand.child(label(t("chat.extensionExpand"), 12.0, 400.0, k).color(k.c.text_muted));
        layers.push(overlay.child(expand));
        return;
    }
    overlay = overlay.justify_center();
    let header = row()
        .w_full()
        .gap(12.0)
        .center_y()
        .px(12.0)
        .py(10.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(label(t("chat.extensionPanel"), 13.0, 650.0, k).grow(1.0))
        .child(
            button("⌄".into(), "custom-collapse", k, |s| {
                s.custom_ui.collapsed = true
            })
            .size(28.0, 28.0)
            .label(t("chat.extensionCollapse"))
            .help(t("chat.extensionCollapse"))
            .expanded(true),
        )
        .child(button(t("chat.close"), "custom-close", k, |s| {
            s.custom_input("\x03".into())
        }));
    let mut content_kit = k.clone();
    content_kit.c.text_muted = k.c.text_base;
    let body = col()
        .key("custom-scroll")
        .w_full()
        .min_w(0.0)
        .min_h(0.0)
        .shrink()
        .scroll_xy()
        .clip_soft(0.0)
        .padding(14.0)
        .fill(k.c.layer_01)
        .role("region")
        .label(t("chat.extensionPanel"))
        .focusable(true)
        .on_press_tx(|_: &mut AppState, tx| tx.focus("custom-input", false))
        .child(crate::extension_status::ansi_text(
            &state.display,
            &content_kit,
            "custom-text".into(),
            TextStyle::new(13.0, 400.0).mono().lh(18.85),
        ));
    let input = text_input(&state.input, TextStyle::new(13.0, 400.0).mono())
        .key("custom-input")
        .label(t("chat.extensionInput"))
        .size(1.0, 1.0)
        .absolute(0.0, 0.0)
        .color(rune::Color::TRANSPARENT)
        .caret(rune::Color::TRANSPARENT, rune::Color::TRANSPARENT)
        .on_edit(|s: &mut AppState| &mut s.custom_ui.input)
        .on_input_change(|s: &mut AppState, _| s.custom_text())
        .on_input_paste(|s: &mut AppState, content, _| {
            s.custom_input(format!("\x1b[200~{}\x1b[201~", content.text()));
            true
        })
        .on_input_key(|s: &mut AppState, event, _| {
            if s.custom_ui.input.is_composing() {
                return false;
            }
            if let Some(data) = custom_ui::key_data(event) {
                s.custom_input(data);
                true
            } else {
                false
            }
        });
    let card = col()
        .key("custom-card")
        .w(width)
        .max_h(height)
        .min_h(0.0)
        .min_w(0.0)
        .radius(8.0)
        .clip_rounded(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base)
        .role("dialog")
        .label(t("chat.extensionPanel"))
        .child(input)
        .child(header)
        .child(body);
    layers.push(
        overlay.child(
            col()
                .w(width)
                .max_h(height)
                .min_h(0.0)
                .radius(8.0)
                .fill(k.c.bg_base)
                .shadow(20.0, 60.0, rune::Color::BLACK.alpha(0.28))
                .child(card),
        ),
    );
}
