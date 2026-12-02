use crate::{i18n::t, state::AppState};
use rune::{El, TextStyle, col, row, text};
use rune_kit::Kit;
pub fn message(s: &AppState, index: usize, k: &Kit, width: f32) -> El {
    let mut card = col()
        .w_full()
        .child(crate::tool_call_view::view(s, index, 0, k, width));
    let message = &s.messages[index];
    if message["truncated"] == true
        && message["fullOutputPath"].is_string()
        && !s.selected.is_empty()
    {
        let output = s.shell.outputs.get(&crate::tool_calls::key(s, index, 0));
        let loading = output.is_some_and(|o| o.loading);
        let mut actions = row().w_full().px(10.0).py(4.0).gap(10.0).center_y();
        if output.is_none_or(|o| o.text.is_none()) {
            actions = actions.child(
                text(t(if loading {
                    "i18n.loading"
                } else {
                    "message.viewOutput"
                }))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_accent)
                .role("button")
                .label(t("message.viewOutput"))
                .focusable(true)
                .press_on_return()
                .hit()
                .disabled(loading)
                .on_press(move |s: &mut AppState| s.load_shell_output(index))
                .key(format!("shell-full-{index}")),
            );
        }
        actions = actions.child(
            text(t("message.downloadOutput"))
                .font(TextStyle::new(11.0, 400.0))
                .color(k.c.text_accent)
                .role("button")
                .label(t("message.downloadOutput"))
                .focusable(true)
                .press_on_return()
                .hit()
                .on_press_tx(move |s: &mut AppState, tx| s.download_shell_output(index, tx))
                .key(format!("shell-download-{index}")),
        );
        if let Some(error) = output.map(|o| o.error.as_str()).filter(|e| !e.is_empty()) {
            actions = actions.child(
                text(format!("({error})"))
                    .font(TextStyle::new(11.0, 400.0))
                    .color(k.c.text_muted)
                    .wrap()
                    .grow(1.0)
                    .min_w(0.0),
            );
        }
        card = card.child(actions);
    }
    card
}
