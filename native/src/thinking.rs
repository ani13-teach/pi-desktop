use crate::{
    i18n::t as tr,
    icons,
    state::{AppState, Phase},
};
use rune::{El, Key, TextStyle, col, icon, row, text};
use rune_kit::{Kit, Placement, Popover};
const LEVELS: [&str; 8] = [
    "auto", "off", "minimal", "low", "medium", "high", "xhigh", "max",
];
fn model_key(state: &AppState) -> String {
    state
        .models
        .get(state.model_index)
        .map(|model| {
            format!(
                "{}:{}",
                model["provider"].as_str().unwrap_or(""),
                model["id"].as_str().unwrap_or("")
            )
        })
        .unwrap_or_default()
}
pub fn options(state: &AppState) -> Vec<&'static str> {
    let key = model_key(state);
    let supported = state.thinking_levels[&key].as_array();
    LEVELS
        .into_iter()
        .filter(|level| {
            *level == "auto"
                || supported.is_none_or(|values| values.iter().any(|value| value == *level))
        })
        .collect()
}
fn mapped(state: &AppState, level: &str) -> String {
    if level == "auto" {
        return level.into();
    }
    state.thinking_maps[model_key(state)][level]
        .as_str()
        .unwrap_or(level)
        .into()
}
pub fn view(state: &AppState, kit: &Kit, layers: &mut Vec<El>, selection: rune::Color) -> El {
    let mut mono = kit.ty.mono;
    mono.size = 10.0;
    let mut popup_kit = kit.clone();
    popup_kit.motion.overlay = rune::Spring::new(0.01, 0.0);
    popup_kit.metrics.popover = Some(rune_kit::PopoverMetrics {
        min_width: 180.0,
        ..rune_kit::PopoverMetrics::kit(kit)
    });
    let disabled = state.phase != Phase::Idle || state.commands.busy;
    let trigger = row()
        .h(32.0)
        .px(12.0)
        .gap(5.0)
        .center_y()
        .radius(9.0)
        .fill(if state.thinking_open {
            kit.c.hover
        } else {
            rune::Color::TRANSPARENT
        })
        .hover_fill(kit.c.hover)
        .hit()
        .focusable(true)
        .role("combobox")
        .label(tr("chat.changeReasoningLabel"))
        .disabled(disabled)
        .focus_ring(2.0, 2.0, kit.c.text_accent)
        .on_press(|state: &mut AppState| {
            if state.phase == Phase::Idle && !state.commands.busy {
                state.thinking_open = !state.thinking_open;
            }
        })
        .child(icon(&icons::THINKING, 11.0).color(kit.c.text_muted))
        .child(
            text(mapped(state, &state.thinking))
                .font(TextStyle::new(12.0, 400.0))
                .color(kit.c.text_muted),
        );
    let mut content = col().min_w(180.0).clip_rounded(8.0);
    for level in options(state) {
        let selected = state.thinking == level;
        let display = mapped(state, level);
        let original = display != level;
        let desc = match level {
            "auto" => "chat.thinkingUseDefault",
            "off" => "chat.thinkingOff",
            "minimal" => "chat.thinkingMinimal",
            "low" => "chat.thinkingLow",
            "medium" => "chat.thinkingMedium",
            "high" => "chat.thinkingHigh",
            "xhigh" => "chat.thinkingXhigh",
            _ => "chat.thinkingMax",
        };
        content = content.child(
            row()
                .w_full()
                .px(12.0)
                .py(7.0)
                .gap(8.0)
                .center_y()
                .fill(if selected {
                    selection
                } else {
                    rune::Color::TRANSPARENT
                })
                .hover_fill(if selected { selection } else { kit.c.hover })
                .hit()
                .focusable(true)
                .role("option")
                .label(format!("{display} {}", tr(desc)))
                .on_press(move |state: &mut AppState| {
                    state.thinking_open = false;
                    if state.thinking != level {
                        state.choose_thinking(level);
                    }
                })
                .child(if selected {
                    icon(&icons::CHECK, 10.0).color(kit.c.text_accent)
                } else {
                    row().size(10.0, 10.0)
                })
                .child(
                    row()
                        .grow(1.0)
                        .gap(5.0)
                        .center_y()
                        .child(
                            text(display)
                                .font(
                                    TextStyle::new(12.0, if selected { 600.0 } else { 400.0 })
                                        .lh(18.0),
                                )
                                .color(if selected {
                                    kit.c.text_base
                                } else {
                                    kit.c.text_muted
                                }),
                        )
                        .children(original.then(|| {
                            text(format!("({level})"))
                                .font(mono)
                                .color(kit.c.text_faint)
                        })),
                )
                .child(
                    text(tr(desc))
                        .font(TextStyle::new(11.0, 400.0).lh(16.5))
                        .color(kit.c.text_faint),
                )
                .key(format!("thinking-option-{level}")),
        );
    }
    Popover::new("thinking-select")
        .label(tr("chat.changeReasoningLabel"))
        .trigger(trigger)
        .open(state.thinking_open && !disabled)
        .placement(Placement::TopEnd)
        .gutter(6.0)
        .padding(0.0)
        .surface_fill(kit.c.bg_base)
        .on_close(|state: &mut AppState| state.thinking_open = false)
        .child(content)
        .build(&popup_kit, layers)
        .on_key(|state: &mut AppState, event, _| {
            if event.key == Key::Escape && state.thinking_open {
                state.thinking_open = false;
                true
            } else {
                false
            }
        })
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn supported_levels_follow_original_model_metadata() {
        let mut state = AppState::new();
        state.models = vec![json!({"provider":"p","id":"nested/id"})];
        state.thinking_levels = json!({"p:nested/id":["off","high"]});
        assert_eq!(options(&state), vec!["auto", "off", "high"]);
        state.thinking_maps = json!({"p:nested/id":{"high":"deep"}});
        assert_eq!(mapped(&state, "high"), "deep");
        assert_eq!(mapped(&state, "auto"), "auto");
    }
}
