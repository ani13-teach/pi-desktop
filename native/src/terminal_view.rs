use crate::i18n::t as tr;
use crate::{
    files_view, icons,
    state::AppState,
    terminal::{self, CELL_H, CELL_W, Status},
};
use alacritty_terminal::{
    grid::Scroll,
    index::Side,
    selection::{Selection, SelectionType},
    term::{TermMode, cell::Flags},
    vte::ansi::CursorShape,
};
use rune::{Color, El, Key, TextStyle, col, icon, row, text, text_input};
use rune_kit::{Button, ButtonVariant, Kit};
fn action(label: &str, key: impl Into<String>, f: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(tr(label))
        .variant(ButtonVariant::Ghost)
        .on_press(f)
        .build(k)
        .h(28.0)
        .key(key)
}
pub fn pane(s: &AppState, k: &Kit) -> El {
    let mut tabs = row()
        .w_full()
        .h(36.0)
        .center_y()
        .fill(k.c.bg_deep)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak);
    for (index, tab) in s.files.tabs.iter().enumerate() {
        let id = tab.id.clone();
        let close = id.clone();
        let middle = id.clone();
        let active = s.workspace.active.as_ref() == Some(&id);
        tabs = tabs.child(
            row()
                .h(36.0)
                .pl(12.0)
                .pr(6.0)
                .gap(6.0)
                .min_w(80.0)
                .max_w(180.0)
                .center_y()
                .role("tab")
                .label(tab.path.clone())
                .focusable(true)
                .hover_fill(k.c.hover)
                .fill(if active { k.c.bg_base } else { k.c.bg_deep })
                .border_sides(
                    [if active { 2.0 } else { 0.0 }, 1.0, 0.0, 0.0],
                    if active {
                        k.c.text_accent
                    } else {
                        k.c.border_weak
                    },
                )
                .hit()
                .on_press(move |s: &mut AppState| s.select_workspace_tab(id.clone()))
                .on_middle_press(move |s: &mut AppState, _| s.close_file_tab(middle.clone()))
                .on_key(move |s: &mut AppState, event, tx| {
                    navigate_tabs(s, event.key.clone(), index, tx)
                })
                .child(icon(if tab.location.is_some(){&icons::FOLDER}else{&icons::FILE}, 13.0).color(k.c.text_muted))
                .child(
                    text(tab.name())
                        .font(if active { k.ty.ui_medium } else { k.ty.ui })
                        .color(if active {
                            k.c.text_base
                        } else {
                            k.c.text_muted
                        })
                        .truncate()
                        .shrink(),
                )
                .child(
                    action(
                        "×",
                        if active {
                            "close-file".into()
                        } else {
                            format!("close-file-{index}")
                        },
                        move |s| s.close_file_tab(close.clone()),
                        k,
                    )
                    .size(24.0, 24.0),
                )
                .key(format!("file-tab-{index}")),
        );
    }
    for (index, tab) in s.workspace.tabs.iter().enumerate() {
        let id = tab.id.clone();
        let close = id.clone();
        let middle = id.clone();
        let active = s.workspace.active.as_ref() == Some(&id);
        let name = tab
            .cwd
            .rsplit(['/', '\\'])
            .find(|v| !v.is_empty())
            .unwrap_or(&tab.cwd);
        tabs = tabs.child(
            row()
                .h(36.0)
                .pl(12.0)
                .pr(6.0)
                .gap(6.0)
                .min_w(80.0)
                .max_w(180.0)
                .center_y()
                .role("tab")
                .label(format!("终端：{name}"))
                .focusable(true)
                .hover_fill(k.c.hover)
                .fill(if active { k.c.bg_base } else { k.c.bg_deep })
                .border_sides(
                    [if active { 2.0 } else { 0.0 }, 1.0, 0.0, 0.0],
                    if active {
                        k.c.text_accent
                    } else {
                        k.c.border_weak
                    },
                )
                .hit()
                .on_press(move |s: &mut AppState| s.select_workspace_tab(id.clone()))
                .on_middle_press(move |s: &mut AppState, _| s.close_terminal(middle.clone(), false))
                .on_key(move |s: &mut AppState, event, tx| {
                    navigate_tabs(s, event.key.clone(), s.files.tabs.len() + index, tx)
                })
                .child(icon(&icons::TERMINAL, 13.0).color(if active {
                    k.c.text_base
                } else {
                    k.c.text_muted
                }))
                .child(
                    text(name)
                        .font(if active { k.ty.ui_medium } else { k.ty.ui })
                        .color(if active {
                            k.c.text_base
                        } else {
                            k.c.text_muted
                        })
                        .truncate()
                        .shrink(),
                )
                .child(
                    action(
                        "×",
                        format!("close-terminal-{index}"),
                        move |s| s.close_terminal(close.clone(), false),
                        k,
                    )
                    .size(24.0, 24.0)
                    .disabled(tab.status == Status::Closing),
                )
                .key(format!("terminal-tab-{index}")),
        );
    }
    let tabs = row()
        .h(36.0)
        .w_full()
        .child(tabs.scroll_x().min_w(0.0).grow(1.0))
        .child(
            Button::new("")
                .icon(&icons::SIDEBAR)
                .variant(ButtonVariant::Ghost)
                .on_press(AppState::hide_workspace)
                .build(k)
                .label(tr("隐藏面板"))
                .size(36.0, 36.0)
                .key("hide-workspace"),
        );
    let body = if let Some(tab) = s.workspace.active() {
        terminal_body(s, tab, k)
    } else if s.files.active().is_some() {
        files_view::panel(s, k)
    } else {
        col().grow(1.0).w_full().center().child(
            text(tr("未打开任何文件"))
                .font(k.ty.ui)
                .color(k.c.text_faint),
        )
    };
    col()
        .key("workspace-pane")
        .w_full()
        .h_full()
        .min_h(0.0)
        .fill(k.c.bg_base)
        .child(tabs)
        .child(body)
}
fn navigate_tabs(s: &mut AppState, key: Key, index: usize, tx: &mut rune::Tx) -> bool {
    let count = s.files.tabs.len() + s.workspace.tabs.len();
    if count == 0 {
        return false;
    }
    let target = match key {
        Key::Left => (index + count - 1) % count,
        Key::Right => (index + 1) % count,
        Key::Home => 0,
        Key::End => count - 1,
        _ => return false,
    };
    let (id, focus) = if target < s.files.tabs.len() {
        (
            s.files.tabs[target].id.clone(),
            format!("file-tab-{target}"),
        )
    } else {
        let i = target - s.files.tabs.len();
        (s.workspace.tabs[i].id.clone(), format!("terminal-tab-{i}"))
    };
    s.select_workspace_tab(id);
    tx.focus(focus, true);
    true
}
fn terminal_body(s: &AppState, tab: &terminal::Tab, k: &Kit) -> El {
    let reconnect = tab.id.clone();
    let restart = tab.id.clone();
    let status = match tab.status {
        Status::Connecting => "正在连接",
        Status::Ready => "已连接",
        Status::Exited => "已退出",
        Status::Error => "连接出错",
        Status::Closing => "正在关闭",
    };
    let mut header = row()
        .h(38.0)
        .w_full()
        .pl(13.0)
        .pr(10.0)
        .fill(rune::color::hex("#181b21").unwrap())
        .border_sides([0.0, 0.0, 1.0, 0.0], rune::color::hex("#2f3540").unwrap())
        .center_y()
        .gap(8.0)
        .child(
            col()
                .size(7.0, 7.0)
                .radius(3.5)
                .fill(if tab.status == Status::Ready {
                    rune::color::hex("#4ade80").unwrap()
                } else if matches!(tab.status, Status::Exited | Status::Error) {
                    rune::color::hex("#f87171").unwrap()
                } else {
                    rune::color::hex("#facc15").unwrap()
                })
                .label(tr(status)),
        )
        .child(
            text(tab.cwd.clone())
                .font(TextStyle::new(11.0, 400.0).mono())
                .color(rune::color::hex("#9ca3af").unwrap())
                .truncate()
                .min_w(0.0)
                .grow(1.0),
        );
    if tab.status == Status::Error {
        header = header.child(action(
            "重新连接",
            "reconnect-terminal",
            move |s| s.connect_terminal(reconnect.clone(), true),
            k,
        ));
    }
    header = header.child(
        row()
            .size(31.0, 27.0)
            .center()
            .radius(5.0)
            .border(1.0, rune::color::hex("#343a46").unwrap())
            .hover_fill(rune::color::hex("#242932").unwrap())
            .role("button")
            .label(tr("重启终端"))
            .focusable(true)
            .hit()
            .on_press(move |s: &mut AppState| s.close_terminal(restart.clone(), true))
            .child(icon(&icons::REFRESH, 14.0).color(rune::color::hex("#9ca3af").unwrap()))
            .key("restart-terminal")
            .disabled(tab.status == Status::Closing),
    );
    let mut body = col()
        .key(format!("terminal-body-{}", tab.id))
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .fill(rune::color::hex("#111318").unwrap())
        .child(header);
    if !tab.error.is_empty() {
        body = body.child(
            text(tr(tab.error.clone()))
                .font(k.ty.small)
                .color(k.c.danger.fg)
                .wrap()
                .w_full()
                .key("terminal-error"),
        );
    }
    if tab.status == Status::Exited {
        body = body.child(
            text(tr(tab
                .exit_code
                .map(|n| format!("进程已退出，退出码 {n}"))
                .unwrap_or_else(|| "进程已退出".into())))
            .font(k.ty.small)
            .color(k.c.text_muted)
            .key("terminal-exited"),
        );
    }
    let screen = &tab.screen;
    let rendered = screen.term.renderable_content();
    let offset = rendered.display_offset as i32;
    let mut grid = col()
        .key("terminal-grid")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .fill(rune::color::hex("#111318").unwrap())
        .clip_soft(0.0)
        .role("group")
        .label(tr("终端输出"))
        .on_layout(|s: &mut AppState, r| s.terminal_resize(r[2], r[3]))
        .on_press_tx(|_: &mut AppState, tx| tx.focus("terminal-input", false));
    // Fixed cell positions keep ANSI cursor moves aligned when fonts fall back for Chinese.
    for item in rendered.display_iter {
        let line = item.point.line.0 + offset;
        if line < 0
            || line >= screen.size.rows as i32
            || item
                .cell
                .flags
                .intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
        {
            continue;
        }
        let cell = item.cell;
        let width = if cell.flags.contains(Flags::WIDE_CHAR) {
            2.0
        } else {
            1.0
        };
        let selected = rendered
            .selection
            .as_ref()
            .is_some_and(|v| v.contains(item.point));
        let (mut fg, mut bg) = (
            terminal::color(cell.fg, screen),
            terminal::color(cell.bg, screen),
        );
        if cell.flags.contains(Flags::INVERSE) {
            std::mem::swap(&mut fg, &mut bg);
        }
        if selected {
            bg = rune::color::hex("#365b8a").unwrap();
        }
        if cell.c == ' '
            && cell.zerowidth().is_none()
            && !selected
            && bg == rune::color::hex("#111318").unwrap()
        {
            continue;
        }
        if cell.flags.contains(Flags::DIM) {
            fg = fg.alpha(0.65);
        }
        let mut style = TextStyle::new(
            13.0,
            if cell.flags.contains(Flags::BOLD) {
                700.0
            } else {
                400.0
            },
        )
        .mono()
        .lh(CELL_H);
        if cell.flags.contains(Flags::ITALIC) {
            style = style.italic();
        }
        let mut value = String::new();
        value.push(if cell.flags.contains(Flags::HIDDEN) {
            ' '
        } else {
            cell.c
        });
        if let Some(extra) = cell.zerowidth() {
            for c in extra {
                value.push(*c);
            }
        }
        let mut glyph = col()
            .size(CELL_W * width, CELL_H)
            .fill(bg)
            .absolute(item.point.column.0 as f32 * CELL_W, line as f32 * CELL_H);
        if cell.c != ' ' || cell.zerowidth().is_some() {
            glyph = glyph.child(text(value).font(style).color(fg).nowrap());
        }
        if cell
            .flags
            .intersects(Flags::UNDERLINE | Flags::DOUBLE_UNDERLINE)
        {
            glyph = glyph.child(
                col()
                    .absolute(0.0, CELL_H - 1.0)
                    .size(CELL_W * width, 1.0)
                    .fill(fg),
            );
        }
        if cell.flags.contains(Flags::STRIKEOUT) {
            glyph = glyph.child(
                col()
                    .absolute(0.0, CELL_H / 2.0)
                    .size(CELL_W * width, 1.0)
                    .fill(fg),
            );
        }
        grid = grid.child(glyph);
    }
    let cursor = rendered.cursor;
    let cy = cursor.point.line.0 + offset;
    let x = cursor.point.column.0 as f32 * CELL_W;
    let y = cy as f32 * CELL_H;
    if s.workspace.cursor_on
        && cy >= 0
        && cy < screen.size.rows as i32
        && cursor.shape != CursorShape::Hidden
    {
        let (w, h, dy) = match cursor.shape {
            CursorShape::Underline => (CELL_W, 2.0, CELL_H - 2.0),
            CursorShape::Beam => (1.5, CELL_H, 0.0),
            _ => (CELL_W, CELL_H, 0.0),
        };
        grid = grid.child(
            col()
                .absolute(x, y + dy)
                .size(w, h)
                .fill(rune::color::hex("#60a5fa").unwrap().alpha(0.5))
                .ime_cursor(),
        );
    }
    let composing = tab.input.is_composing();
    let input = text_input(&tab.input, TextStyle::new(13.0, 400.0).mono().lh(CELL_H))
        .on_edit(|s: &mut AppState| &mut s.workspace.active_mut().expect("active terminal").input)
        .on_input_change(|s: &mut AppState, _| {
            let Some(t) = s.workspace.active_mut() else {
                return;
            };
            if t.input.is_composing() {
                return;
            }
            let data = t.input.text.clone();
            t.input.clear();
            if !data.is_empty() {
                s.terminal_write(data, false);
            }
        })
        .on_input_paste(|s: &mut AppState, c, _| {
            s.terminal_write(c.text().to_owned(), true);
            true
        })
        .on_input_key(|s: &mut AppState, event, tx| {
            let Some(tab) = s.workspace.active() else {
                return false;
            };
            if matches!(&event.key,Key::Command(c) if c.eq_ignore_ascii_case(&'c')) {
                if let Some(selected) = tab
                    .screen
                    .term
                    .selection_to_string()
                    .filter(|v| !v.is_empty())
                {
                    tx.copy(selected);
                    return true;
                }
            }
            if let Some(data) = terminal::key_bytes(event, *tab.screen.term.mode()) {
                s.terminal_write(data, false);
                true
            } else {
                false
            }
        })
        .absolute(
            x.max(0.0).min((screen.size.cols - 1) as f32 * CELL_W),
            y.max(0.0).min((screen.size.rows - 1) as f32 * CELL_H),
        )
        .size(if composing { 240.0 } else { CELL_W }, CELL_H)
        .fill(if composing {
            rune::color::hex("#111318").unwrap()
        } else {
            Color::TRANSPARENT
        })
        .color(rune::color::hex("#d7dce5").unwrap())
        .caret(Color::TRANSPARENT, Color::TRANSPARENT)
        .disabled(tab.status != Status::Ready)
        .key("terminal-input")
        .label(tr("终端输入"))
        .autofocus();
    grid = grid
        .child(input)
        .on_wheel(|s: &mut AppState, event, _| {
            if event.dy == 0.0 {
                return true;
            }
            if let Some(t) = s.workspace.active_mut() {
                let mode = *t.screen.term.mode();
                let point = t.screen.point(event.x, event.y);
                if let Some(data) = terminal::mouse_bytes(
                    mode,
                    if event.dy > 0.0 { 64 } else { 65 },
                    point.column.0,
                    (event.y / CELL_H).max(0.0) as usize,
                    false,
                    event.mods,
                ) {
                    t.send(terminal::Command::Input(data));
                    return true;
                }
                if mode.contains(TermMode::ALT_SCREEN) && !event.mods.shift {
                    let key = if event.dy > 0.0 { Key::Up } else { Key::Down };
                    let data = terminal::key_bytes(
                        &rune::KeyEvent {
                            key,
                            mods: Default::default(),
                        },
                        mode,
                    )
                    .unwrap();
                    t.send(terminal::Command::Input(data.repeat(3)));
                    return true;
                }
                let lines = (event.dy / CELL_H).round() as i32;
                t.screen.term.scroll_display(Scroll::Delta(if lines == 0 {
                    if event.dy > 0.0 { 1 } else { -1 }
                } else {
                    lines
                }));
            }
            true
        })
        .on_drag(|s: &mut AppState, drag: &mut rune::Drag, tx| {
            let Some(t) = s.workspace.active_mut() else {
                return;
            };
            let point = t.screen.point(drag.x, drag.y);
            let mode = *t.screen.term.mode();
            let motion = drag.phase == rune::Phase::Move;
            if (!motion || mode.intersects(TermMode::MOUSE_DRAG | TermMode::MOUSE_MOTION))
                && !tx.mods().shift
            {
                if let Some(data) = terminal::mouse_bytes(
                    mode,
                    if motion { 32 } else { 0 },
                    point.column.0,
                    (drag.y / CELL_H).max(0.0) as usize,
                    drag.phase == rune::Phase::Up,
                    tx.mods(),
                ) {
                    t.send(terminal::Command::Input(data));
                    if drag.phase == rune::Phase::Up {
                        tx.focus("terminal-input", false);
                    }
                    return;
                }
            }
            match drag.phase {
                rune::Phase::Down => {
                    t.selecting = true;
                    let kind=match drag.clicks{2=>SelectionType::Semantic,3.. =>SelectionType::Lines,_=>SelectionType::Simple};
                    t.screen.term.selection = Some(Selection::new(kind, point, Side::Left));
                }
                rune::Phase::Move => {
                    if let Some(selection) = t.screen.term.selection.as_mut() {
                        selection.update(point, Side::Right);
                    }
                }
                rune::Phase::Up => {
                    t.selecting = false;
                    tx.focus("terminal-input", false);
                }
            }
        });
    body.child(
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .pt(10.0)
            .pr(8.0)
            .pb(22.0)
            .pl(12.0)
            .child(grid),
    )
}
