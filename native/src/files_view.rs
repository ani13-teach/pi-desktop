use crate::i18n::t as tr;
use crate::{files::Mode, icons, state::AppState};
use rune::{Align, El, GrowthSpec, Key, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Markdown, syntax::SyntaxTheme};

const CODE: TextStyle = TextStyle::new(13.0, 400.0).mono().lh(20.8);
const META: TextStyle = TextStyle::new(11.0, 400.0);
fn action(
    label: &str,
    key: &str,
    f: impl Fn(&mut AppState, &mut rune::Tx) + 'static,
    k: &Kit,
) -> El {
    Button::new(tr(label))
        .variant(ButtonVariant::Ghost)
        .on_press_tx(f)
        .build(k)
        .h(24.0)
        .key(key)
}
fn icon_button(
    glyph: &'static rune::Icon,
    label: &str,
    key: &str,
    active: bool,
    f: impl Fn(&mut AppState, &mut rune::Tx) + 'static,
    k: &Kit,
) -> El {
    row()
        .size(24.0, 24.0)
        .center()
        .radius(5.0)
        .border(1.0, k.c.border_weak)
        .fill(if active { k.c.pressed } else { k.c.bg_base })
        .hover_fill(k.c.hover)
        .role("button")
        .label(tr(label))
        .focusable(true)
        .keeps_text_selection()
        .hit()
        .on_press_tx(f)
        .child(icon(glyph, 14.0).color(k.c.text_muted))
        .key(key)
}
pub fn panel(s: &AppState, k: &Kit) -> El {
    if s.files.active().is_some_and(|tab|tab.location.is_some()){return crate::linked_files_view::panel(s,k);}
    if crate::preview::wanted(s) {
        return crate::preview::panel(s, k);
    }
    let files = &s.files;
    let Some(tab) = files.active() else {
        return col().grow(1.0).w_full();
    };
    let mode = files.mode();
    let mut controls = row()
        .w_full()
        .min_h(35.0)
        .center_y()
        .px(12.0)
        .gap(8.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            text(tab.relative_path())
                .font(META.mono())
                .color(k.c.text_muted)
                .truncate()
                .grow(1.0)
                .min_w(0.0),
        );
    if s.workspace.viewport[0] > 640.0 {
        controls = controls.child(
            text(tr(if files.deleted() {
                "已删除".into()
            } else {
                format!(
                    "{} · {} lines · {}",
                    files.language,
                    files.lines.len(),
                    format_size(files.size)
                )
            }))
            .font(META)
            .color(k.c.text_faint)
            .truncate()
            .min_w(0.0)
            .shrink(),
        );
    }
    controls = controls.child(
        col()
            .size(7.0, 7.0)
            .radius(3.5)
            .fill(if files.watching {
                rune::color::hex("#4ade80").unwrap()
            } else {
                k.c.border_weak
            })
            .label(if files.watching {
                "实时同步已启用"
            } else {
                "未监视"
            }),
    );
    controls = controls.child(icon_button(
        &icons::MENTION,
        "将路径或选中行插入聊天",
        "mention-file",
        false,
        AppState::mention_file,
        k,
    ));
    if mode == Mode::Source {
        controls = controls.child(icon_button(
            &icons::WRAP,
            if tab.wrap {
                "关闭自动换行"
            } else {
                "启用自动换行"
            },
            "file-wrap",
            tab.wrap,
            |s, _| {
                if let Some(t) = s.files.active_mut() {
                    t.wrap = !t.wrap;
                }
            },
            k,
        ));
    }
    let count = usize::from(!files.deleted())
        + usize::from(files.has_preview() && !files.deleted())
        + usize::from(files.diff.is_some());
    if count > 1 {
        let mut modes = row()
            .h(24.0)
            .center_y()
            .radius(5.0)
            .border(1.0, k.c.border_weak);
        if !files.deleted() {
            modes = modes.child(mode_button(
                "Source",
                "file-mode-source",
                Mode::Source,
                mode,
                k,
            ));
            if files.has_preview() {
                modes = modes.child(mode_button(
                    "Preview",
                    "file-mode-preview",
                    Mode::Preview,
                    mode,
                    k,
                ));
            }
        }
        if files.diff.is_some() {
            modes = modes.child(mode_button("Diff", "file-mode-diff", Mode::Diff, mode, k));
        }
        controls = controls.child(modes);
    }
    if !files.deleted() {
        controls = controls.child(icon_button(
            &icons::DOWNLOAD,
            "下载文件",
            "download-file",
            false,
            AppState::download_file,
            k,
        ));
    }
    let mut body = col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .key(format!("file-body-{}", tab.id))
        .child(controls);
    if !files.error.is_empty() && !files.deleted() {
        body = body.child(
            row()
                .w_full()
                .padding(12.0)
                .gap(8.0)
                .child(
                    text(tr(files.error.clone()))
                        .font(k.ty.small)
                        .color(k.c.danger.fg)
                        .wrap()
                        .grow(1.0),
                )
                .child(action("重试", "retry-file", |s, _| s.reload_file(), k)),
        );
    }
    if files.loading && files.content.is_empty() && !files.deleted() {
        return body.child(
            col().grow(1.0).w_full().center().child(
                text(tr("正在读取文件…"))
                    .font(k.ty.ui)
                    .color(k.c.text_muted),
            ),
        );
    }
    if files.truncated {
        body = body.child(
            row()
                .w_full()
                .center_y()
                .gap(10.0)
                .px(12.0)
                .py(4.0)
                .child(
                    text(format!(
                        "{} / {}",
                        format_size(files.next_offset),
                        format_size(files.size)
                    ))
                    .font(META)
                    .color(k.c.text_muted),
                )
                .child(
                    action(
                        if files.loading {
                            "正在读取…"
                        } else {
                            "继续读取"
                        },
                        "more-file",
                        |s, _| s.more_file(),
                        k,
                    )
                    .disabled(files.loading),
                ),
        );
    }
    let content = match mode {
        Mode::Diff if files.diff.is_some() => diff(s, k),
        Mode::Preview if files.language == "markdown" && files.has_preview() => {
            Markdown::new(&files.content)
                .on_link_tx(|s: &mut AppState, href, tx| {
                    if href.starts_with("http://")
                        || href.starts_with("https://")
                        || href.starts_with("mailto:")
                    {
                        let _ = tx.open_url(href);
                    } else if !href.starts_with('#') {
                        if let Some(tab) = s.files.active() {
                            let Ok(base) = url::Url::from_file_path(&tab.path) else {
                                return;
                            };
                            let Ok(link) = base.join(href) else {
                                return;
                            };
                            let Ok(path) = link.to_file_path() else {
                                return;
                            };
                            let session = tab.session.clone();
                            s.open_file_path(
                                path.to_string_lossy().into_owned(),
                                Some(session),
                                None,
                            );
                        }
                    }
                })
                .build(k)
                .w_full()
                .py(24.0)
                .px(32.0)
                .key("file-markdown")
        }
        Mode::Preview if files.language == "html" => col().w_full().padding(16.0).child(
            text(tr("无法显示 HTML 预览"))
                .font(k.ty.ui)
                .color(k.c.danger.fg),
        ),
        _ => source(s, k),
    };
    let scroll = tab.scroll.clone();
    let wrap = tab.wrap || mode == Mode::Preview;
    let mut viewport = col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .key("file-scroll")
        .scroll(ScrollSpec::default());
    if !wrap {
        viewport = viewport.scroll_xy();
    }
    body.child(
        viewport
            .on_scroll_offset(move |pos| scroll.set(pos.offset))
            .on_layout(|s: &mut AppState, rect| s.files.width = rect[2])
            .child(content),
    )
}
fn mode_button(label: &str, key: &str, mode: Mode, current: Mode, k: &Kit) -> El {
    row()
        .h(22.0)
        .px(8.0)
        .center_y()
        .role("button")
        .label(tr(label))
        .focusable(true)
        .fill(if mode == current {
            k.c.pressed
        } else {
            k.c.bg_base
        })
        .hover_fill(k.c.hover)
        .hit()
        .on_press(move |s: &mut AppState| s.set_file_mode(mode))
        .child(
            text(tr(label))
                .font(TextStyle::new(11.0, 500.0))
                .color(if mode == current {
                    k.c.text_base
                } else {
                    k.c.text_muted
                }),
        )
        .key(key)
}
fn format_size(size: u64) -> String {
    if size < 1024 {
        format!("{size} B")
    } else if size < 1024 * 1024 {
        format!("{:.1} KB", size as f64 / 1024.0)
    } else {
        format!("{:.1} MB", size as f64 / (1024.0 * 1024.0))
    }
}
fn line_number(value: Option<usize>, k: &Kit) -> El {
    text(value.map(|n| n.to_string()).unwrap_or_default())
        .font(TextStyle::new(11.0, 400.0).mono().lh(20.8))
        .color(k.c.text_faint)
        .w(48.0)
        .px(10.0)
        .align(Align::End)
        .fill(k.c.bg_deep)
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
}
fn source(s: &AppState, k: &Kit) -> El {
    let kit = k.clone();
    let wrap = s.files.active().is_some_and(|t| t.wrap);
    let width = (s.files.width - 60.0).max(40.0);
    col()
        .w_full()
        .growth(GrowthSpec::default())
        .selection_group(true)
        .caret_browsing(true)
        .on_key(|s: &mut AppState, e, tx| {
            if (matches!(&e.key, Key::Command('i'))
                || (e.key == Key::Text("i".into()) && (e.mods.ctrl || e.mods.cmd)))
                && !e.mods.alt
                && !e.mods.shift
                && s.files.selected_lines.is_some()
            {
                s.mention_file(tx);
                true
            } else {
                false
            }
        })
        .on_selection_change(|s: &mut AppState, change, _| {
            let rows = change
                .selection()
                .map(|sel| {
                    sel.texts()
                        .iter()
                        .filter(|t| t.is_selected())
                        .filter_map(|t| t.key()?.strip_prefix("file-line-")?.parse::<usize>().ok())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            s.files.selected_lines = rows
                .iter()
                .min()
                .zip(rows.iter().max())
                .map(|(a, b)| (*a, *b));
        })
        .virtual_rows(
            s.files.lines.len(),
            20.8,
            |_: &AppState, i| format!("source-row-{i}").into(),
            move |s: &AppState, index| {
                let Some(range) = s.files.lines.get(index) else {
                    return col();
                };
                let line = s
                    .files
                    .content
                    .get(range.clone())
                    .unwrap_or("")
                    .trim_end_matches('\r');
                let start = s
                    .files
                    .highlights
                    .partition_point(|(r, _)| r.end <= range.start);
                let highlights = s.files.highlights[start..]
                    .iter()
                    .take_while(|(r, _)| r.start < range.end)
                    .map(|(r, paint)| {
                        (
                            (r.start.max(range.start) - range.start)
                                ..(r.end.min(range.end) - range.start),
                            *paint,
                        )
                    })
                    .collect::<Vec<_>>();
                let mut code = text(line)
                    .font(CODE)
                    .color(kit.c.text_base)
                    .min_h(20.8)
                    .selectable(true)
                    .spans(SyntaxTheme::from_kit(&kit).spans(&highlights, 0))
                    .key(format!("file-line-{}", index + 1));
                if wrap {
                    code = code.w(width).wrap_anywhere();
                }
                row()
                    .w_full()
                    .min_h(20.8)
                    .pr(12.0)
                    .child(line_number(Some(index + 1), &kit))
                    .child(code)
            },
        )
        .key(format!("file-content-{wrap}-{width}"))
}
fn diff(s: &AppState, k: &Kit) -> El {
    let kit = k.clone();
    if !s
        .files
        .diff_lines
        .iter()
        .any(|line| matches!(line.kind, '+' | '-'))
    {
        return col()
            .w_full()
            .padding(16.0)
            .child(text(tr("没有更改")).font(META).color(k.c.text_faint));
    }
    col()
        .w_full()
        .growth(GrowthSpec::default())
        .selection_group(true)
        .caret_browsing(true)
        .virtual_rows(
            s.files.diff_lines.len(),
            20.8,
            |_: &AppState, i| format!("diff-row-{i}").into(),
            move |s: &AppState, index| {
                let Some(line) = s.files.diff_lines.get(index) else {
                    return col();
                };
                if line.kind == '.' {
                    return row()
                        .w_full()
                        .px(16.0)
                        .py(2.0)
                        .fill(kit.c.bg_deep)
                        .child(text(line.text.clone()).font(META).color(kit.c.text_faint));
                }
                let ink = match line.kind {
                    '+' => rune::color::hex("#4ade80").unwrap(),
                    '-' => rune::color::hex("#f87171").unwrap(),
                    _ => kit.c.text_faint,
                };
                row()
                    .w_full()
                    .min_h(20.8)
                    .pr(12.0)
                    .border_sides(
                        [
                            0.0,
                            0.0,
                            0.0,
                            if matches!(line.kind, '+' | '-') {
                                3.0
                            } else {
                                0.0
                            },
                        ],
                        ink,
                    )
                    .fill(if matches!(line.kind, '+' | '-') {
                        ink.alpha(0.12)
                    } else {
                        kit.c.bg_base
                    })
                    .child(line_number(
                        if line.kind == '-' { line.old } else { line.new },
                        &kit,
                    ))
                    .child(
                        text(line.kind.to_string())
                            .font(CODE)
                            .color(ink)
                            .w(24.0)
                            .align(Align::Center),
                    )
                    .child(
                        text(line.text.clone())
                            .font(CODE)
                            .color(kit.c.text_base)
                            .selectable(true)
                            .key(format!("diff-line-{index}")),
                    )
            },
        )
        .key("file-diff")
}
