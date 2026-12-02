use crate::{
    i18n::{format, t},
    state::AppState,
};
use rune::{El, TextStyle, col, icon, row, text};
use rune_kit::{Kit, Markdown, MarkdownStyle};
fn file_section(title: &str, files: &[serde_json::Value], index: usize, kind: &str, k: &Kit) -> El {
    let mut list = col()
        .w_full()
        .gap(3.0)
        .px(8.0)
        .py(7.0)
        .max_h(180.0)
        .min_h(0.0)
        .radius(6.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.layer_01)
        .scroll(rune::ScrollSpec::default())
        .role("group")
        .label(t(title))
        .key(format!("compaction-files-{index}-{kind}"));
    for (n, file) in files.iter().filter_map(|value| value.as_str()).enumerate() {
        list = list.child(
            text(file.to_owned())
                .font(TextStyle::new(11.0, 400.0).mono().lh(15.95))
                .color(k.c.text_muted)
                .wrap()
                .w_full()
                .selectable(true)
                .key(format!("compaction-path-{index}-{kind}-{n}")),
        );
    }
    col()
        .w_full()
        .mt(8.0)
        .gap(4.0)
        .child(
            text(t(title))
                .font(TextStyle::new(11.0, 650.0))
                .color(k.c.text_base),
        )
        .child(list)
}
pub fn view(s: &AppState, index: usize, k: &Kit) -> El {
    let key = crate::message_groups::key(s, index);
    let expanded = s.metadata.compactions_open.contains(&key);
    let display = s.message_metadata(index);
    let mut header = row()
        .w_full()
        .px(10.0)
        .py(7.0)
        .center_y()
        .gap(8.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .fill(k.c.layer_01)
        .child(
            text(t("message.compaction"))
                .font(TextStyle::new(11.0, 650.0).mono())
                .color(k.c.text_muted),
        );
    if let Some(label) = s.messages[index]["timestamp"]
        .as_i64()
        .and_then(|value| s.actions.times.get(&value))
    {
        header = header.child(row().grow(1.0)).child(
            text(label.clone())
                .font(TextStyle::new(10.0, 400.0))
                .color(k.c.text_faint),
        );
    }
    let offset = s.preferences.font_size - 14.0;
    let mut content = col()
        .w_full()
        .min_w(0.0)
        .px(13.0)
        .pt(11.0)
        .pb(12.0)
        .child(
            text(t("i18n.conversationCompacted"))
                .font(TextStyle::new(15.0 + offset, 700.0).lh((15.0 + offset) * 1.35))
                .color(k.c.text_base),
        )
        .child(
            text(t("i18n.compactionDescription"))
                .font(TextStyle::new(14.0 + offset, 400.0).lh((14.0 + offset) * 1.5))
                .color(k.c.text_base)
                .mt(3.0)
                .mb(10.0)
                .wrap()
                .w_full(),
        );
    if let Some(display) = display {
        let body = display["body"].as_str().unwrap_or("");
        content = content.child(if body.is_empty() {
            text(t("i18n.noSummary"))
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_faint)
        } else {
            Markdown::new(body)
                .style(
                    MarkdownStyle::from_kit(k)
                        .body_font(TextStyle::new(14.0 + offset, 400.0).lh((14.0 + offset) * 1.5))
                        .paragraph_margin(0.0, 7.0)
                        .heading_font(
                            1,
                            TextStyle::new((14.0 + offset) * 1.16, 600.0)
                                .lh((14.0 + offset) * 1.16 * 1.25),
                        )
                        .heading_font(
                            2,
                            TextStyle::new((14.0 + offset) * 1.08, 600.0)
                                .lh((14.0 + offset) * 1.08 * 1.25),
                        )
                        .heading_font(
                            3,
                            TextStyle::new((14.0 + offset) * 0.98, 600.0)
                                .lh((14.0 + offset) * 0.98 * 1.25),
                        )
                        .heading_font(
                            4,
                            TextStyle::new(14.0 + offset, 600.0).lh((14.0 + offset) * 1.25),
                        )
                        .heading_margin(1, 8.0, 3.0)
                        .heading_margin(2, 8.0, 3.0)
                        .heading_margin(3, 8.0, 3.0)
                        .heading_margin(4, 8.0, 3.0)
                        .list(22.0, 2.0)
                        .code_margin(6.0, 6.0)
                        .code_block_font(k.ty.mono),
                )
                .selectable(true)
                .build(k)
                .selection_group(false)
                .w_full()
                .min_w(0.0)
                .key(format!("compaction-body-{index}"))
        });
        let read = display["readFiles"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let modified = display["modifiedFiles"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if !read.is_empty() || !modified.is_empty() {
            let mut parts = vec![];
            if !read.is_empty() {
                parts.push(format!("{} read", read.len()));
            }
            if !modified.is_empty() {
                parts.push(format!("{} modified", modified.len()));
            }
            let label = format("i18n.fileContext", &[("details", &parts.join(", "))]);
            let toggle = key.clone();
            let hold = format!("compaction-card-{index}");
            let mut files = col()
                .w_full()
                .mt(10.0)
                .pt(8.0)
                .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
                .child(
                    row()
                        .w_full()
                        .min_w(0.0)
                        .center_y()
                        .gap(5.0)
                        .role("button")
                        .label(label.clone())
                        .expanded(expanded)
                        .focusable(true)
                        .press_on_return()
                        .focus_ring(2.0, 2.0, k.c.text_accent)
                        .hit()
                        .on_press_tx(move |s: &mut AppState, tx| {
                            if !s.metadata.compactions_open.remove(&toggle) {
                                s.metadata.compactions_open.insert(toggle.clone());
                            }
                            tx.keep_on_screen(hold.clone());
                        })
                        .child(
                            icon(
                                if expanded {
                                    k.glyph.chevron_down
                                } else {
                                    k.glyph.caret_right
                                },
                                10.0,
                            )
                            .color(k.c.text_muted),
                        )
                        .child(
                            text(label)
                                .font(TextStyle::new(12.0, 600.0).lh(16.8))
                                .color(k.c.text_muted)
                                .wrap()
                                .grow(1.0)
                                .min_w(0.0),
                        )
                        .key(format!("compaction-files-toggle-{index}")),
                );
            if expanded {
                if !modified.is_empty() {
                    files = files.child(file_section(
                        "i18n.modifiedFiles",
                        modified,
                        index,
                        "modified",
                        k,
                    ));
                }
                if !read.is_empty() {
                    files = files.child(file_section("i18n.readFiles", read, index, "read", k));
                }
            }
            content = content.child(files);
        }
    } else {
        content = content.child(
            text(t("common.loading"))
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_faint),
        );
    }
    col()
        .w_full()
        .min_w(0.0)
        .radius(8.0)
        .clip_rounded(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base)
        .child(header)
        .child(content)
        .key(format!("compaction-card-{index}"))
}
