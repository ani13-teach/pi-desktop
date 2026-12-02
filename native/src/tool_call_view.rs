use crate::{i18n::t, state::AppState};
use rune::{El, TextStyle, col, icon, row, text};
use rune_kit::Kit;
use serde_json::Value;
static DOWN: rune::Icon = rune::Icon {
    name: "TOOL_DOWN",
    view: 10.0,
    body: r#"<polyline points="2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
static UP: rune::Icon = rune::Icon {
    name: "TOOL_UP",
    view: 10.0,
    body: r#"<polyline points="2 6.5 5 3.5 8 6.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
static OPEN: rune::Icon = rune::Icon {
    name: "TOOL_OPEN_SESSION",
    view: 24.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></g>"#,
};
fn color(value: &str) -> rune::Color {
    rune::color::hex(value).unwrap()
}
fn cell(value: &Value, left: bool, k: &Kit, font: TextStyle) -> El {
    let kind = value["type"].as_str().unwrap_or("");
    let bg = match kind {
        "added" => color("#22c55e").alpha(0.12),
        "removed" => color("#f87171").alpha(0.13),
        _ => k.c.bg_base,
    };
    let marker = match kind {
        "added" => "+",
        "removed" => "-",
        _ => " ",
    };
    let marker_color = match kind {
        "added" => color("#22c55e"),
        "removed" => color("#f87171"),
        _ => k.c.text_faint,
    };
    row()
        .w_frac(0.5)
        .min_w(0.0)
        .fill(bg)
        .border_sides(
            [0.0, if left { 1.0 } else { 0.0 }, 0.0, 0.0],
            k.c.border_weak,
        )
        .child(
            text(
                value["lineNo"]
                    .as_u64()
                    .map(|number| number.to_string())
                    .unwrap_or_default(),
            )
            .font(font)
            .color(k.c.text_faint)
            .w(42.0)
            .px(6.0)
            .align(rune::Align::End)
            .fill(k.c.layer_01)
            .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak),
        )
        .child(
            text(marker)
                .font(TextStyle {
                    weight: if matches!(kind, "added" | "removed") {
                        700.0
                    } else {
                        400.0
                    },
                    ..font
                })
                .color(marker_color)
                .w(18.0)
                .px(5.0),
        )
        .child(
            text(
                value["text"]
                    .as_str()
                    .filter(|text| !text.is_empty())
                    .unwrap_or("\u{a0}"),
            )
            .font(font)
            .color(if kind == "empty" {
                k.c.text_faint
            } else {
                k.c.text_base
            })
            .wrap()
            .selectable(true)
            .grow(1.0)
            .min_w(0.0)
            .pr(10.0),
        )
}
fn diff(display: &Value, index: usize, block: usize, k: &Kit, font: TextStyle) -> El {
    let mut content = col()
        .w_full()
        .max_h(if display["files"].is_array() {
            560.0
        } else {
            520.0
        })
        .scroll(rune::ScrollSpec::default())
        .fill(k.c.bg_base)
        .key(format!("tool-diff-{index}-{block}"));
    if let Some(files) = display["files"].as_array() {
        for file in files {
            if files.len() > 1 {
                content = content.child(
                    row()
                        .w_full()
                        .sticky_top(0.0)
                        .fill(k.c.layer_01)
                        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                        .child(
                            text(file["oldPath"].as_str().unwrap_or(&t("i18n.before")))
                                .font(font)
                                .color(k.c.text_faint)
                                .w_frac(0.5)
                                .min_w(0.0)
                                .px(10.0)
                                .py(5.0),
                        )
                        .child(
                            text(file["newPath"].as_str().unwrap_or(&t("i18n.after")))
                                .font(font)
                                .color(k.c.text_faint)
                                .w_frac(0.5)
                                .min_w(0.0)
                                .px(10.0)
                                .py(5.0),
                        ),
                );
            }
            for line in file["rows"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|line| line["type"] == "line")
            {
                content = content.child(
                    row()
                        .w_full()
                        .min_w(0.0)
                        .child(cell(&line["left"], true, k, font))
                        .child(cell(&line["right"], false, k, font)),
                );
            }
        }
    } else {
        for (n, line) in display["text"].as_str().unwrap_or("").lines().enumerate() {
            let fg = if line.starts_with('+') && !line.starts_with("+++") {
                color("#22c55e")
            } else if line.starts_with('-') && !line.starts_with("---") {
                color("#f87171")
            } else if line.starts_with("@@") {
                k.c.text_accent
            } else {
                k.c.text_base
            };
            content = content.child(
                row()
                    .w_full()
                    .child(
                        text((n + 1).to_string())
                            .font(font)
                            .color(k.c.text_faint)
                            .w(48.0)
                            .px(8.0)
                            .fill(k.c.layer_01),
                    )
                    .child(
                        text(line.to_owned())
                            .font(font)
                            .color(fg)
                            .grow(1.0)
                            .min_w(0.0)
                            .wrap()
                            .selectable(true)
                            .px(10.0),
                    ),
            );
        }
    }
    content
}
pub fn view(s: &AppState, index: usize, block_index: usize, k: &Kit, available: f32) -> El {
    let shell=(s.messages[index]["role"]=="bashExecution").then(||crate::chat_shell::block(&s.messages[index]));
    let block = shell.as_ref().unwrap_or(&s.messages[index]["content"][block_index]);
    let display = s.tool_display(index, block_index);
    let expanded = s
        .tool_cards
        .expanded
        .contains(&crate::tool_calls::key(s, index, block_index));
    let is_error = display.is_some_and(|value| value["isError"] == true);
    let line_color = if is_error {
        color("#f87171")
    } else {
        color("#22c55e")
    };
    let offset = s.preferences.font_size - 14.0;
    let mono = TextStyle::new(12.0 + offset, 400.0)
        .mono()
        .lh((12.0 + offset) * 1.5);
    let name = display
        .and_then(|value| value["name"].as_str())
        .or_else(|| block["name"].as_str())
        .or_else(|| block["toolName"].as_str())
        .unwrap_or("");
    let toggle = crate::tool_calls::key(s, index, block_index);
    let hold = format!("tool-toggle-{index}-{block_index}");
    let mut header = row()
        .grow(1.0)
        .min_w(0.0)
        .px(10.0)
        .py(6.0)
        .gap(7.0)
        .center_y()
        .role("button")
        .label(name)
        .expanded(expanded)
        .focusable(true)
        .press_on_return()
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .hit()
        .on_press_tx(move |s: &mut AppState, tx| {
            if !s.tool_cards.expanded.remove(&toggle) {
                s.tool_cards.expanded.insert(toggle.clone());
            }
            s.tool_cards.dirty = true;
            tx.keep_on_screen(hold.clone());
        })
        .key(format!("tool-toggle-{index}-{block_index}"))
        .child(
            text(name.to_owned())
                .font(TextStyle::new(11.0, 600.0).mono().lh(16.0))
                .color(if is_error {
                    line_color
                } else {
                    color("#16a34a")
                }),
        );
    header = header.child(
        text(if display.is_some_and(|value| value["streaming"] == true) {
            t("chat.generatingToolInput")
        } else {
            display
                .and_then(|value| value["preview"].as_str())
                .unwrap_or("")
                .to_owned()
        })
        .font(TextStyle::new(11.0, 400.0).mono().lh(16.0))
        .color(k.c.text_faint)
        .grow(1.0)
        .min_w(0.0)
        .truncate(),
    );
    if let Some(seconds) = display.and_then(|value| value["duration"].as_u64()) {
        header = header.child(
            text(format!("{seconds}s"))
                .font(TextStyle::new(11.0, 400.0).lh(16.0))
                .color(k.c.text_faint),
        );
    }
    header = header.child(icon(if expanded { &UP } else { &DOWN }, 10.0).color(k.c.text_faint));
    let mut top = row().w_full().min_w(0.0).child(header);
    if let Some(id) = display.and_then(|value| value["sessionId"].as_str()) {
        let id = id.to_owned();
        top = top.child(
            row()
                .w(32.0)
                .center_y()
                .items_center()
                .border_sides([0.0, 0.0, 0.0, 1.0], k.c.border_weak)
                .role("button")
                .label(t("subagent.open"))
                .focusable(true)
                .press_on_return()
                .hit()
                .on_press(move |s: &mut AppState| s.select(id.clone()))
                .child(icon(&OPEN, 14.0).color(k.c.text_muted))
                .key(format!("tool-session-{index}-{block_index}")),
        );
    }
    let mut card = col()
        .w_full()
        .min_w(0.0)
        .radius(7.0)
        .clip_rounded(7.0)
        .border(1.0, line_color.alpha(if is_error { 0.45 } else { 0.25 }))
        .border_layout()
        .fill(line_color.alpha(if is_error { 0.05 } else { 0.04 }))
        .child(top);
    if expanded {
        if let Some(value) = display {
            if value["showInput"] == true {
                card = card.child(
                    col()
                        .w_full()
                        .px(10.0)
                        .py(8.0)
                        .fill(crate::theme::build(&s.theme,k.dark).subtle)
                        .border_sides(
                            [1.0, 0.0, 0.0, 0.0],
                            line_color.alpha(if is_error { 0.25 } else { 0.2 }),
                        )
                        .child(
                            text(value["input"].as_str().unwrap_or("").to_owned())
                                .font(mono)
                                .color(k.c.text_muted)
                                .wrap()
                                .w_full()
                                .selectable(true),
                        )
                        .key(format!("tool-input-{index}-{block_index}")),
                );
            }
            if value["hasResult"] == true {
                let mut result = col().w_full().border_sides(
                    [1.0, 0.0, 0.0, 0.0],
                    line_color.alpha(if is_error { 0.3 } else { 0.15 }),
                );
                if value["diff"].is_object() {
                    result = result.child(diff(
                        &value["diff"],
                        index,
                        block_index,
                        k,
                        TextStyle::new(12.0 + offset, 400.0)
                            .mono()
                            .lh((12.0 + offset) * 1.55),
                    ));
                } else {
                    let mut images = row().w_full().gap(8.0).flex_wrap().px(10.0).py(10.0);
                    let image_count = value["images"].as_array().map_or(0, Vec::len);
                    for image in value["images"].as_array().into_iter().flatten() {
                        let url = crate::tool_media::lazy_url(s, image);
                        let cached = url.and_then(|url| s.tool_cards.media.cache.get(url));
                        let attachment = image["nativeImage"]
                            .as_str()
                            .and_then(|id| s.images.sent.get(id))
                            .or_else(|| cached.and_then(|value| value.as_ref().ok()));
                        if let Some(image) = attachment {
                            let id = image.id.clone();
                            let scale = ((available - 22.0).max(1.0).min(720.0)
                                / image.size.0.max(1) as f32)
                                .min(520.0 / image.size.1.max(1) as f32)
                                .min(1.0);
                            let url = url.map(str::to_owned);
                            images = images.child(
                                crate::attachments::thumbnail(image, k, 720.0)
                                    .size(image.size.0 as f32 * scale, image.size.1 as f32 * scale)
                                    .radius(6.0)
                                    .role("button")
                                    .label(&image.name)
                                    .focusable(true)
                                    .press_on_return()
                                    .hit()
                                    .on_press(move |s: &mut AppState| {
                                        if let Some(url) = &url {
                                            s.show_tool_image(url)
                                        } else {
                                            s.show_image(&id)
                                        }
                                    }),
                            );
                        } else if let (Some(url), Some(Err(error))) = (url, cached) {
                            let url = url.to_owned();
                            images = images.child(
                                col()
                                    .child(
                                        text(error.clone())
                                            .font(k.ty.small)
                                            .color(k.c.danger.fg)
                                            .wrap(),
                                    )
                                    .child(
                                        row()
                                            .role("button")
                                            .label(t("settingsUi.retry"))
                                            .focusable(true)
                                            .press_on_return()
                                            .hit()
                                            .on_press(move |s: &mut AppState| {
                                                s.tool_cards.media.cache.remove(&url);
                                            })
                                            .child(
                                                text(t("settingsUi.retry"))
                                                    .font(k.ty.small)
                                                    .color(k.c.text_accent),
                                            ),
                                    ),
                            );
                        } else if url.is_some() {
                            images = images.child(
                                text(t("common.loading"))
                                    .font(k.ty.small)
                                    .color(k.c.text_faint),
                            );
                        }
                    }
                    if image_count > 0 {
                        result = result.child(images);
                    }
                    let empty = value["isEmpty"] == true;
                    if !empty || image_count == 0 {
                        result = result.child(
                            col()
                                .w_full()
                                .max_h(400.0)
                                .scroll(rune::ScrollSpec::default())
                                .px(10.0)
                                .py(8.0)
                                .fill(k.c.bg_base)
                                .child(
                                    text(if empty {
                                        t("i18n.noOutput")
                                    } else {
                                        let output=value["text"].as_str().unwrap_or("");
                                        output.strip_suffix("\r\n").or_else(||output.strip_suffix('\n')).unwrap_or(output).to_owned()
                                    })
                                    .font(if empty { mono.italic() } else { mono })
                                    .color(if is_error {
                                        color("#f87171")
                                    } else if empty {
                                        k.alpha(k.c.text_faint, 0.6)
                                    } else {
                                        k.c.text_muted
                                    })
                                    .wrap()
                                    .w_full()
                                    .selectable(true),
                                )
                                .role("group")
                                .label(t("session.toolResults"))
                                .key(format!("tool-result-{index}-{block_index}")),
                        );
                    }
                }
                card = card.child(result);
            }
        } else {
            card = card.child(
                text(t("common.loading"))
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .px(10.0)
                    .py(8.0),
            );
        }
    }
    card.key(format!("tool-card-{index}-{block_index}"))
}
