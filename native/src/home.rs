use crate::{
    icons,
    state::{AppState, Phase},
};
use rune::{El, col, row, text};
use rune_kit::Kit;
use std::sync::LazyLock;
static VERSIONS: LazyLock<(String, String)> = LazyLock::new(|| {
    let package: serde_json::Value =
        serde_json::from_str(include_str!("../../package.json")).expect("project package metadata");
    (
        package["version"].as_str().unwrap_or("0.0.0").into(),
        package["dependencies"]["@earendil-works/pi-coding-agent"]
            .as_str()
            .unwrap_or("0.0.0")
            .into(),
    )
});
pub fn is_empty(state: &AppState) -> bool {
    !state.startup.promoted && state.messages.is_empty() && state.phase == Phase::Idle
}
pub fn header(state: &AppState, kit: &Kit) -> El {
    let mut title = kit.ty.mono;
    title.size = 22.0;
    title.weight = 700.0;
    title.line_height = 30.8;
    let mut version = kit.ty.mono;
    version.size = 11.0;
    version.line_height = 15.4;
    col()
        .w_full()
        .pl(16.0)
        .pr(52.0)
        .pb(12.0)
        .items_center()
        .child(
            row()
                .w_full()
                .max_w(state.preferences.width)
                .center_y()
                .gap(12.0)
                .child(
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(10.0)
                        .center_y()
                        .child(icons::brand(32.0))
                        .child(text(crate::branding::NAME).font(title).color(kit.c.text_base)),
                )
                .child(
                    col()
                        .gap(2.0)
                        .items_end()
                        .child(
                            row()
                                .child(text(format!("{} ", crate::branding::NAME)).font(version).color(kit.c.text_muted))
                                .child(
                                    text(format!("v{}", VERSIONS.0))
                                        .font(version)
                                        .color(kit.c.text_base),
                                ),
                        )
                        .child(
                            row()
                                .child(text("pi ").font(version).color(kit.c.text_muted))
                                .child(
                                    text(format!("v{}", VERSIONS.1))
                                        .font(version)
                                        .color(kit.c.text_base),
                                ),
                        ),
                ),
        )
        .key("new-session-brand")
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn empty_header_and_input_share_the_original_center_at_both_sizes() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = Phase::Idle;
            state.notice.clear();
            state.workspace.viewport = [width, 650.0];
            let mut runtime = rune::Runtime::new(
                state,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..5 {
                runtime.frame(1.0 / 60.0);
            }
            let (header, _) = runtime.presented("new-session-brand").unwrap();
            let (input, _) = runtime.presented("composer-anchor").unwrap();
            let (control, _) = runtime.presented("thinking-select-trigger").unwrap();
            assert!(
                header[1] + header[3] <= input[1] + 0.1,
                "header {header:?} input {input:?}"
            );
            let center = (header[1] + control[1] + control[3] + 8.0) / 2.0;
            assert!(
                (center - (crate::theme::TOOLBAR_HEIGHT + 650.0) / 2.0).abs() < 1.0,
                "center {center} header {header:?} control {control:?}"
            );
        }
    }
    #[test]
    fn empty_new_and_saved_or_running_sessions_use_different_layouts() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        assert!(is_empty(&state));
        state.startup.promoted = true;
        assert!(!is_empty(&state));
        state.startup.promoted = false;
        state.phase = Phase::Running;
        assert!(!is_empty(&state));
        state.phase = Phase::Idle;
        state
            .messages
            .push(json!({"role":"user","content":"hello"}));
        assert!(!is_empty(&state));
        assert_eq!(VERSIONS.1, "1.7.0");
    }
}
