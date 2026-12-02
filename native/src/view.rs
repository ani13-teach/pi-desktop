use crate::i18n::t as tr;
use crate::{
    icons,
    state::{AppState, Phase, message_text},
    theme::{self, Theme},
};
use rune::{Cx, El, Icon, ScrollSpec, col, icon, row, text};
use rune_kit::{Button, ButtonVariant, Kit, MarkdownStyle, TextArea};
use std::borrow::Cow;

fn button(label: &str, action: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(label)
        .variant(ButtonVariant::Ghost)
        .on_press(action)
        .build(k)
        .h(32.0)
}
fn icon_button(
    label: &str,
    glyph: &'static Icon,
    action: impl Fn(&mut AppState) + 'static,
    k: &Kit,
) -> El {
    row()
        .role("button")
        .label(tr(label))
        .focusable(true)
        .size(32.0, 32.0)
        .center()
        .radius(7.0)
        .fill(k.c.hover)
        .border(1.0, k.c.border_weak)
        .hover_fill(k.c.pressed)
        .hit()
        .on_press(action)
        .child(icon(glyph, 16.0).color(k.c.text_muted))
}
pub(crate) fn session_title(value: &serde_json::Value) -> String {
    let title = value["name"]
        .as_str()
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            let first = value["firstMessage"].as_str().unwrap_or("");
            let command =
                crate::message_actions::skill_command(first).unwrap_or_else(|| first.into());
            let units = command.encode_utf16().take(50).collect::<Vec<_>>();
            let title = String::from_utf16_lossy(&units);
            if title.is_empty() {
                value["id"]
                    .as_str()
                    .unwrap_or("")
                    .chars()
                    .take(12)
                    .collect()
            } else {
                title
            }
        });
    title
        .split([' ', '\n', '\r', '\t', '\u{c}'])
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
fn sidebar(s: &AppState, t: &Theme,layers:&mut Vec<El>) -> El {
    let k = &t.kit;
    let header = row()
        .w_full()
        .center_y()
        .gap(6.0)
        .child(
            row()
                .grow(1.0)
                .min_w(0.0)
                .center_y()
                .gap(5.0)
                .child(icons::brand(20.0))
                .child(
                    text(crate::branding::NAME)
                        .font(rune::TextStyle::new(13.0, 700.0))
                        .color(k.c.text_base)
                        .truncate(),
                ),
        )
        .child(
            icon_button(
                "重新加载",
                &icons::REFRESH,
                |s| {
                    if s.client.is_none() {
                        s.boot();
                    } else {
                        s.refresh();
                    }
                },
                k,
            )
            .key("refresh-sessions"),
        )
        .child(
            row()
                .role("button")
                .label(tr("新建会话"))
                .focusable(true)
                .h(32.0)
                .pl(10.0).pr(12.0)
                .gap(5.0)
                .center_y()
                .radius(7.0)
                .fill(k.c.hover)
                .border(1.0, k.c.border_weak)
                .hover_fill(t.selected)
                .disabled(s.phase == Phase::Loading)
                .hit()
                .on_press(AppState::new_session)
                .child(icon(&icons::PLUS, 12.0).color(k.c.text_muted))
                .child(text(tr("新建")).font(k.ty.ui_medium).color(k.c.text_muted))
                .key("new-session"),
        )
        .child(
            row().role("button").label(tr("搜索会话")).expanded(s.search_open).focusable(true).press_on_return().size(32.0,32.0).center().radius(7.0).fill(if s.search_open{t.selected}else{k.c.hover}).border(1.0,k.c.border_weak).hover_fill(k.c.pressed).hit().on_press(AppState::toggle_session_search).child(icon(&icons::SEARCH,18.0).color(if s.search_open{k.c.text_accent}else{k.c.text_muted})).key("search-toggle"),
        );
    let mut head = col()
        .w_full()
        .px(10.0)
        .pt(12.0)
        .pb(10.0)
        .gap(6.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(col().w_full().pb(4.0).child(header))
        .child(crate::projects_view::selector(s,k,layers));
    if s.search_open {
        head = head.child(
            row().w_full().h(29.0).center_y().child(rune_kit::TextInput::new(&s.search).label(tr("sidebar.searchSessions"))
                .placeholder(tr("sidebar.searchSessions")).width(None).height(29.0)
                .text_style(rune::TextStyle::new(12.0,400.0)).plain()
                .on_edit(|s:&mut AppState|&mut s.search)
                .on_change(|s:&mut AppState,_|{let units=s.search.text.encode_utf16().take(200).collect::<Vec<_>>();let value=String::from_utf16_lossy(&units);if value!=s.search.text{s.search=rune::TextEdit::new(value);s.search.focused=true;}})
                .on_key(|s:&mut AppState,key,_|{if key.key==rune::Key::Escape{s.search=rune::TextEdit::new("");s.search.focused=true;true}else{false}})
                .build(k).pl(10.0).grow(1.0).min_w(0.0)).child(if !s.search.text.is_empty(){row().size(24.0,24.0).center().role("button").label(tr("sidebar.clearSearch")).focusable(true).press_on_return().hit().on_press(|s:&mut AppState|{s.search=rune::TextEdit::new("");s.search.focused=true;}).child(icon(&icons::CLOSE,12.0).color(k.c.text_muted))}else{rune::el()}).pr(4.0).border(1.0,k.c.border_base).radius(7.0)
                .focus_within_ring(2.0,0.0,k.c.text_accent).key("session-search-input"),
        );
    }
    if !s.search_open{head=head.child(crate::worktree_view::selector(s,k,layers));}
    let needle = s.search.text.to_lowercase();
    let mut indices: Vec<usize> = s
        .sessions
        .iter()
        .enumerate()
        .filter(|(_, v)| {
            let same = s.worktrees.includes(v,&s.cwd.text);
            same && v["relation"]["kind"]!="subagent" && (needle.is_empty()
                || v["name"]
                    .as_str()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(&needle)
                || v["firstMessage"]
                    .as_str()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(&needle))
        })
        .map(|(i, _)| i)
        .collect();
    indices.sort_by(|a,b|s.sessions[*b]["modified"].as_str().unwrap_or("").cmp(s.sessions[*a]["modified"].as_str().unwrap_or("")));
    let list = if let Some(results)=crate::session_search::view(s,k){results}else if indices.is_empty() {
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .padding(14.0)
            .child(text(tr("暂无会话")).font(k.ty.ui).color(k.c.text_muted))
    } else {
        let count = indices.len();
        let keys = indices.clone();
        let kit = k.clone();
        let selected = t.selected;
        let rows = col()
            .key("session-list")
            .w_full()
            .growth(rune::GrowthSpec::default())
            .virtual_rows(
                count,
                54.0,
                move |s: &AppState, i| {
                    Cow::Owned(s.sessions[keys[i]]["id"].as_str().unwrap_or("").to_owned())
                },
                move|s:&AppState,i|crate::session_sidebar::view(s,indices[i],&kit,selected),
            );
        col()
            .key("session-list-viewport")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec::default())
            .child(rows)
    };
    col()
        .key("desktop-sidebar")
        .w_full()
        .h_full()
        .min_h(0.0)
        .fill(k.c.bg_deep)
        .child(head)
        .child(list)
        .child(crate::browser::tree(s, k))
        .child(
            row()
                .w_full()
                .padding(8.0)
                .gap(4.0)
                .child(
                    button(
                        "模型",
                        |s| s.show_settings(crate::settings::Section::Models),
                        k,
                    )
                    .grow(1.0)
                    .key("models-settings"),
                )
                .child(
                    button(
                        "技能",
                        |s| s.show_settings(crate::settings::Section::Skills),
                        k,
                    )
                    .grow(1.0)
                    .key("skills-settings"),
                )
                .child(
                    Button::new(tr("设置"))
                        .icon(&icons::GEAR)
                        .variant(ButtonVariant::Ghost)
                        .on_press(|s: &mut AppState| s.reopen_settings())
                        .build(k)
                        .h(32.0)
                        .grow(1.0)
                        .key("settings"),
                ),
        )
}
fn toolbar(s: &AppState, k: &Kit) -> El {
    row()
        .key("desktop-toolbar")
        .on_layout(|s: &mut AppState, rect| s.session_info.rect = rect)
        .w_full()
        .h(theme::TOOLBAR_HEIGHT)
        .center_y()
        .fill(k.c.bg_deep)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            row()
                .role("button")
                .label(tr("切换侧栏"))
                .focusable(true)
                .size(36.0, 36.0)
                .center()
                .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
                .hover_fill(k.c.hover)
                .hit()
                .on_press(|s: &mut AppState| s.sidebar.toggle())
                .child(icon(&icons::SIDEBAR, 16.0).color(k.c.text_muted)),
        )
        .children(crate::chat_trust_view::toolbar(s,k))
        .children(crate::agent_family_view::toolbar(s,k))
        .children(crate::branches_view::toolbar(s,k))
        .child(crate::system_info::toolbar(s, k, false))
        .child(crate::system_info::toolbar(s, k, true))
        .child(row().grow(1.0))
        .child(crate::session_info::toolbar(s, k))
        .child(
            row()
                .role("button")
                .label(tr("查看文件"))
                .focusable(true)
                .size(36.0, 36.0)
                .center()
                .hover_fill(k.c.hover)
                .hit()
                .on_press(AppState::toggle_workspace)
                .child(icon(&icons::FOLDER, 16.0).color(k.c.text_muted))
                .key("file-toggle"),
        )
}
fn transcript(s: &AppState, t: &Theme) -> El {
    let k = &t.kit;
    if s.messages.is_empty() {
        return col()
            .key("empty-transcript")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .center()
            .gap(10.0)
            .child(
                text(tr(if s.phase == Phase::Loading {
                    "正在读取会话…"
                } else {
                    "有什么我可以帮你的？"
                }))
                .font(k.ty.body_medium)
                .color(k.c.text_muted),
            );
    }
    let mut kit = k.clone();
    let size = s.preferences.font_size;
    kit.ty.body = rune::TextStyle::new(size, 400.0).lh(size * 1.6);
    kit.ty.body_medium = rune::TextStyle::new(size, 500.0).lh(size * 1.6);
    kit.ty.small = rune::TextStyle::new(size - 2.0, 400.0).lh((size - 2.0) * 1.5);
    kit.ty.mono.size = size - 1.0;
    kit.ty.mono.line_height = (size - 1.0) * 1.6;
    let user = t.user;
    let tool = t.tool;
    let projected = std::sync::Arc::new(crate::message_groups::project(s));
    let row_count = projected.len();
    let keyed_rows = projected.clone();
    let waiting = s.phase == Phase::Running && (s.notice.starts_with("正在")||crate::chat_shell::running(s)) && !s.messages.iter().any(|m|m["nativeShell"].is_u64());
    let rows = col()
        .key(format!("messages-{}", s.selected))
        .w_full()
        .growth(rune::GrowthSpec::default())
        .virtual_rows(
            row_count + usize::from(waiting),
            100.0,
            move |s: &AppState, i| {
                if i == row_count {
                    Cow::Borrowed("agent-waiting")
                } else {
                    Cow::Owned(crate::message_groups::row_key(s, &keyed_rows[i]))
                }
            },
            move |s: &AppState, i| {
                if i == row_count {
                    text(if crate::chat_shell::running(s){tr("chat.runningCommand")}else if s.notice.starts_with("正在等待") {
                        tr("chat.waitingModel")
                    } else {
                        s.composer_notice()
                    })
                    .font(kit.ty.body)
                    .color(kit.c.text_muted)
                    .pl(16.0)
                    .pt(16.0)
                    .pb(16.0)
                    .w_full()
                } else {
                    chat_row(s, &projected[i], &kit, user, tool)
                }
            },
        );
    let rows = rows.on_visible_rows(|s: &mut AppState, range| s.history_visible(range))
        .on_layout_tx(|s: &mut AppState, rect, tx| {
            let before=s.minimap.content_height-s.minimap.viewport_height>20.0;
            s.minimap.content_height=rect[3];
            if before==(s.minimap.content_height-s.minimap.viewport_height>20.0) {tx.live_only();}
        });
    let list = col()
        .key("chat-scroll")
        .on_layout_tx(|s: &mut AppState, rect, tx| {
            let before=s.minimap.content_height-s.minimap.viewport_height>20.0;
            s.minimap.viewport_height=rect[3];
            if before==(s.minimap.content_height-s.minimap.viewport_height>20.0) {tx.live_only();}
        })
        .role("region").label("Chat messages")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .scroll(ScrollSpec::stick_bottom())
        .scroll_anchor()
        .on_wheel(|s: &mut AppState, event, _| {
            if event.dy > 0.0 && !event.mods.cmd {
                s.history.wheel_up = true;
                s.pin_partial_history();
                if s.history.visible.start <= 2 && !s.history.failed {s.fetch_older_history();}
            }
            false
        })
        .selection_group(true)
        .children(s.has_more.then(|| button(&tr("加载更早的消息"), AppState::load_more, k)
            .key("load-more").disabled(s.history.busy.is_some()).no_scroll_anchor()))
        .child(rows);
    col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .child(row().w_full().grow(1.0).min_h(0.0).child(list).children(crate::chat_minimap::view(s,k)))
}
fn chat_row(
    s: &AppState,
    item: &crate::message_groups::Row,
    k: &Kit,
    user: rune::Color,
    tool: rune::Color,
) -> El {
    use crate::message_groups::{MessagePart, Row};
    let render = |part: &MessagePart| {
        message_row(
            &s.messages[part.index],
            s,
            part.index,
            k,
            user,
            tool,
            if s.extension_dialog.bounds[2]>0.0 {let rail=if !s.minimap.items.is_empty()&&s.minimap.content_height-s.minimap.viewport_height>20.0{36.0}else{0.0};s.preferences.width.min((s.extension_dialog.bounds[2]-rail-32.0).max(1.0))}else{s.preferences.width},
            part.blocks.clone(),
            part.usage,
        )
    };
    match item {
        Row::Message(part) => render(part),
        Row::Process {
            anchor,
            parts,
            messages,
            tools,
            expanded,
        } => {
            let key = crate::message_groups::key(s, *anchor);
            let open = s.process_open.get(&key).copied().unwrap_or(*expanded);
            let mut label = format!(
                "{} · {} {}",
                tr("chat.processDetails"),
                messages,
                tr(if *messages == 1 {
                    "chat.message"
                } else {
                    "chat.messages"
                })
            );
            if *tools > 0 {
                label.push_str(&format!(
                    " · {} {}",
                    tools,
                    tr(if *tools == 1 {
                        "chat.toolCall"
                    } else {
                        "chat.toolCalls"
                    })
                ));
            }
            let header = row()
                .min_h(24.0)
                .gap(8.0)
                .center_y()
                .role("button")
                .label(&label)
                .expanded(open)
                .focusable(true)
                .focus_ring(2.0, 2.0, k.c.text_accent)
                .focus_ring_radius(4.0)
                .hit()
                .on_press(move |s: &mut AppState| {
                    s.process_open.insert(key.clone(), !open);
                })
                .child(
                    text(if open { "⌄" } else { "›" })
                        .font(k.ty.small)
                        .color(k.c.text_muted),
                )
                .child(
                    text(label)
                        .font(
                            rune::TextStyle::new(k.ty.body.size - 2.0, 500.0)
                                .lh((k.ty.body.size - 2.0) * 1.5),
                        )
                        .color(k.c.text_muted),
                )
                .key(format!("process-{anchor}"));
            let mut group = col()
                .w_full()
                .max_w(s.preferences.width)
                .gap(8.0)
                .child(header);
            if open {
                let mut content = col().w_full().gap(14.0);
                for part in parts {
                    content = content.child(render(part).px(0.0).py(0.0));
                }
                group = group.child(content);
            }
            col().w_full().px(16.0).py(7.0).items_center().child(group)
        }
    }
}
fn message_row(
    message: &serde_json::Value,
    s: &AppState,
    message_index: usize,
    k: &Kit,
    user: rune::Color,
    tool: rune::Color,
    chat_width: f32,
    block_range: Option<std::ops::Range<usize>>,
    show_usage: bool,
) -> El {
    let role = message["role"].as_str().unwrap_or("");
    if role=="bashExecution" {return col().w_full().px(16.0).pt(if message_index==0{20.0}else{3.0}).pb(3.0).items_center().child(col().w_full().max_w(chat_width).child(crate::chat_shell_view::message(s,message_index,k,chat_width)));}
    if role=="custom"&&message["customType"]=="compaction"{return col().w_full().min_w(0.0).px(16.0).py(8.0).items_center().child(col().w_full().max_w(chat_width).child(crate::compaction_message::view(s,message_index,k)));}
    let raw = if role == "user" {
        if let Some(value) = message["content"].as_str() {
            value.to_owned()
        } else {
            message["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|block| block["type"] == "text")
                .filter_map(|block| block["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n")
        }
    } else {
        message_text(message)
    };
    let content = raw;
    let is_tool = role == "toolResult";
    let is_user = role == "user";
    let body = if is_tool {
        text(content)
            .selectable(true)
            .font(k.ty.mono)
            .color(k.c.text_muted)
            .wrap()
            .w_full()
    } else {
        let mut style = MarkdownStyle::from_kit(k)
            .body_font(k.ty.body)
            .paragraph_margin(0.0, 8.0)
            .image_margin(8.0,8.0)
            .code_margin(6.0,6.0)
            .code_block_font(k.ty.mono);
        for (level, scale) in [(1, 1.16), (2, 1.08), (3, 0.98)] {
            style = style.heading_font(
                level,
                rune::TextStyle {
                    size: k.ty.body.size * scale,
                    weight: 600.0,
                    line_height: k.ty.body.line_height,
                    ..k.ty.body
                },
            );
        }
        if is_user
            && let Some(skill) =
                crate::message_actions::skill_body(s, message_index, &content, style.clone(), k)
        {
            skill
        } else if role == "assistant" && message["content"].is_array() {
            let mut blocks = col().w_full().gap(8.0);
            for (block_index, block) in message["content"].as_array().unwrap().iter().enumerate() {
                if crate::subagent_display::hidden_tool(s,block){continue}
                if block_range
                    .as_ref()
                    .is_some_and(|range| !range.contains(&block_index))
                {
                    continue;
                }
                if block["type"] == "thinking" {
                    blocks = blocks.child(crate::thoughts::view(
                        s,
                        message_index,
                        block_index,
                        block,
                        k,
                    ));
                } else if block["type"] == "text" {
                    let value = block["text"].as_str().unwrap_or("");
                    if !value.trim().is_empty() {
                        blocks = blocks.child(
                            crate::markdown_display::raw_guard(s,message_index,block_index,value,k).unwrap_or_else(||crate::chat_links::markdown(s,message_index,block_index,value,k)
                                .style(style.clone())
                                .selectable(true)
                                .build(k))
                                .selection_group(false)
                                .fill(k.c.text_accent.alpha(0.1*crate::session_search::highlight(s,message_index,Some(block_index))))
                                .key(format!("message-text-{message_index}-{block_index}"))
                                .w_full(),
                        );
                    }
                } else if block["type"] == "toolCall" {
                    blocks = blocks.child(crate::tool_call_view::view(s,message_index,block_index,k,chat_width));
                }
            }
            blocks
        } else {
            (if is_user {crate::markdown_display::raw_guard(s,message_index,usize::MAX,&content,k)}else{None}).unwrap_or_else(||crate::chat_links::markdown(s,message_index,usize::MAX,&content,k)
                .hard_breaks(is_user)
                .style(style)
                .selectable(true)
                .build(k))
                .selection_group(false)
                .key(format!("message-text-{message_index}"))
                .w_full()
        }
    };
    let mut bubble = col()
        .radius(if is_user { 12.0 } else { 0.0 })
        .px(if is_user { 12.0 } else { 0.0 })
        .py(if is_user { 8.0 } else { 0.0 })
        .fill(if is_user {
            user
        } else if is_tool {
            tool
        } else {
            k.c.bg_base
        })
        .border(if is_user || is_tool { 1.0 } else { 0.0 }, k.c.border_weak)
        .gap(8.0);
    if is_tool {
        bubble = bubble.child(
            text(
                message["toolName"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| tr("工具结果")),
            )
            .font(k.ty.small)
            .color(k.c.text_muted),
        );
    } else if !is_user && message["model"].is_string() {
        let meta=s.message_metadata(message_index);
        let label=meta.and_then(|meta|meta["modelLabel"].as_str()).map(str::to_owned).unwrap_or_else(||format!("{} ({})",message["model"].as_str().unwrap_or(""),message["provider"].as_str().unwrap_or("")));
        let mut header=row().w_full().gap(6.0).center_y().flex_wrap().child(text(label).font(rune::TextStyle::new(11.0,400.0)).color(k.c.text_faint));
        if let Some(count)=meta.and_then(|meta|meta["estimatedTokens"].as_u64()).filter(|count|*count>0){header=header.child(row().gap(2.0).center_y().help(tr("i18n.estimatedTokens")).child(icon(&crate::message_metadata::TOKEN_ARROW,10.0).color(k.c.text_base)).child(text(count.to_string()).font(rune::TextStyle::new(11.0,400.0)).color(k.c.text_base)));}
        bubble=bubble.child(header);
    }
    {
        let mut has_images = false;
        let mut strip = row().gap(6.0).flex_wrap();
        for (index, id) in crate::attachments::image_ids(message)
            .into_iter()
            .enumerate()
        {
            if role == "assistant"
                && block_range.as_ref().is_some_and(|range| {
                    !message["content"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .enumerate()
                        .any(|(index, block)| {
                            range.contains(&index) && block["nativeImage"].as_str() == Some(id)
                        })
                })
            {
                continue;
            }
            if let Some(image) = s.images.sent.get(id) {
                has_images = true;
                let id = id.to_owned();
                strip = strip.child(
                    {
                        let scale = (240.0 / image.size.0.max(image.size.1).max(1) as f32).min(1.0);
                        crate::attachments::thumbnail(image, k, 240.0)
                            .size(image.size.0 as f32 * scale, image.size.1 as f32 * scale)
                    }
                    .role("button")
                    .label(&image.name)
                    .hit()
                    .on_press(move |s: &mut AppState| s.show_image(&id))
                    .key(format!("message-image-{index}")),
                );
            }
        }
        if has_images {
            bubble = bubble.child(strip);
        }
    }
    bubble = bubble.child(
        body.on_selection_change(move |s: &mut AppState, change, tx| {
            s.capture_quote(message_index, change, tx)
        }),
    );
    if !is_user {
        if !crate::message_metadata::live(s,message_index)&&message["stopReason"]=="error"{let error=s.message_metadata(message_index).and_then(|meta|meta["error"].as_str()).unwrap_or_else(||message["errorMessage"].as_str().map(crate::composer::js_trim).filter(|text|!text.is_empty()).unwrap_or("Unknown provider error"));let red=rune::color::hex("#ef4444").unwrap();bubble=bubble.child(col().w_full().px(10.0).py(7.0).radius(6.0).border(1.0,red.alpha(0.3)).fill(red.alpha(0.07)).role("alert").key(format!("message-error-{message_index}-{}",block_range.as_ref().map(|range|range.start.to_string()).unwrap_or_else(||"full".into()))).child(text(format!("{} {}",tr("message.errorLabel"),error)).font(rune::TextStyle::new(12.0,400.0).mono().lh(18.0)).color(red).wrap().selectable(true)));}
        if show_usage&&!s.written_files(message_index).is_empty(){bubble=bubble.child(crate::linked_files_view::written(s,message_index,k));}
        bubble = bubble.child(crate::message_actions::footer(
            s,
            message,
            message_index,
            block_range.as_ref(),
            show_usage,
            k,
        ).mt(if show_usage&&!s.written_files(message_index).is_empty(){-4.0}else{0.0}));
    }
    let content = if is_user {
        row().w_full().child(row().grow(1.0)).child(
            col()
                .max_w(chat_width * 0.85).min_w(0.0).shrink()
                .items_end()
                .gap(3.0)
                .hover_group()
                .child(
                    bubble
                        .max_h(300.0)
                        .scroll(ScrollSpec::default())
                        .key(format!("user-bubble-{message_index}")),
                )
                .child(crate::message_actions::footer(
                    s,
                    message,
                    message_index,
                    block_range.as_ref(),
                    show_usage,
                    k,
                )),
        )
    } else {
        bubble.w_full().hover_group()
    };
    col()
        .w_full()
        .px(16.0)
        .py(12.0)
        .items_center()
        .fill(if is_user{k.c.text_accent.alpha(0.1*crate::session_search::highlight(s,message_index,None))}else{rune::Color::TRANSPARENT})
        .child(col().w_full().max_w(chat_width).child(content))
}
fn composer(s: &AppState, k: &Kit, layers: &mut Vec<El>, selected: rune::Color, tool:rune::Color) -> El {
    crate::composer::view(s, k, layers);
    let mut input_kit = k.clone();
    let mut metrics = k
        .metrics
        .text_area
        .unwrap_or_else(|| rune_kit::TextAreaMetrics::kit(k));
    metrics.style =
        rune::TextStyle::new(s.preferences.font_size, 400.0).lh(s.preferences.font_size * 1.6);
    metrics.padding = 0.0;
    input_kit.metrics.text_area = Some(metrics);
    let model = crate::model_picker::view(
        s,
        k,
        layers,
        crate::model_picker::Target::Chat,
        s.phase != Phase::Idle || s.commands.busy,
    );
    let thinking = crate::thinking::view(s, k, layers, selected);
    let tools = crate::tool_presets::view(s, k, layers, selected);
    let shell_mode=crate::chat_shell::mode(s);
    let can_send = s.phase == Phase::Idle
        && !s.commands.busy
        && !s.tools.switching
        && s.client.is_some()
        && s.images.pending == 0
        && (!s.draft.text.trim().is_empty() || !s.images.items.is_empty());
    let action = if s.phase == Phase::Running && crate::chat_shell::running(s) {
        row()
    } else if s.phase == Phase::Running {
        crate::queue::actions(s, k)
    } else {
        row()
            .role("button")
            .label(tr("发送"))
            .focusable(true)
            .h(34.0)
            .px(14.0)
            .gap(6.0)
            .center_y()
            .radius(8.0)
            .fill(if can_send {
                k.c.text_accent
            } else {
                k.c.text_accent.alpha(0.05)
            })
            .hover_fill(if can_send {
                k.c.text_accent.alpha(0.9)
            } else {
                k.c.text_accent.alpha(0.05)
            })
            .disabled(!can_send)
            .hit()
            .on_press(|s: &mut AppState| s.send())
            .child(icon(&icons::SEND, 14.0).color(if can_send {
                k.c.text_contrast
            } else {
                k.c.text_muted
            }))
            .child(
                text(tr("发送"))
                    .font(rune::TextStyle::new(13.0, 600.0))
                    .color(if can_send {
                        k.c.text_contrast
                    } else {
                        k.c.text_muted
                    }),
            )
            .key("send")
    };
    col()
        .w_full()
        .pl(16.0)
        .pr(52.0)
        .pb(8.0)
        .items_center()
        .fill(k.c.bg_base)
        .child(
            col()
                .w_full()
                .max_w(s.preferences.width)
                .gap(8.0)
                .children(
                    (!s.notice.is_empty()
                        && !(s.phase == Phase::Running && s.notice.starts_with("正在")))
                    .then(|| {
                        text(s.composer_notice())
                            .font(k.ty.small)
                            .color(k.c.text_muted)
                            .wrap()
                            .w_full()
                            .key("status")
                    }),
                )
                .children(crate::queue::view(s, k))
                .children(crate::run_feedback::banners(s,k))
                .children(
                    (!s.images.items.is_empty() || s.images.pending > 0)
                        .then(|| crate::attachments::draft_view(s, k)),
                )
                .child(
                    row()
                        .w_full()
                        .center_y()
                        .radius(14.0)
                        .fill(k.c.bg_base)
                        .border(
                            1.0,
                            if shell_mode.is_some(){tool} else if s.phase == Phase::Running && !crate::chat_shell::running(s) {
                                rune::color::hex("#eab308").unwrap().alpha(0.4)
                            } else if s.draft.focused {
                                k.c.text_accent
                            } else {
                                k.c.border_weak
                            },
                        )
                        .shadow(
                            0.0,
                            if s.draft.focused { 3.0 } else { 0.0 },
                            k.c.text_accent
                                .alpha(if s.draft.focused { 0.16 } else { 0.0 }),
                        )
                        .pl(14.0)
                        .pr(10.0)
                        .py(10.0)
                        .gap(8.0)
                        .child(
                            TextArea::new(&s.draft)
                                .disabled(s.commands.busy)
                                .label(tr("消息"))
                                .placeholder(tr(if crate::chat_shell::running(s){"chat.agentPlaceholder"}else if s.phase == Phase::Running {
                                    "chat.steerPlaceholder"
                                } else {
                                    "chat.messagePlaceholder"
                                }))
                                .width(None)
                                .auto_grow(1, 8)
                                .plain()
                                .on_edit(|s: &mut AppState| &mut s.draft)
                                .on_key(|s: &mut AppState, key, tx| s.composer_key(key, tx))
                                .on_input_paste(|s: &mut AppState, content, _| {
                                    s.paste_image(content)
                                })
                                .build(&input_kit)
                                .grow(1.0)
                                .min_w(0.0)
                                .key("composer"),
                        )
                        .child(action.self_end())
                        .key("composer-anchor")
                        .on_layout(|s: &mut AppState, rect| s.composer.rect = rect),
                )
                .children(shell_mode.as_ref().map(|(_,exclude)|text(format!("{} · {}",tr("chat.shell"),tr(if *exclude{"chat.outputLocal"}else{"chat.outputModel"}))).font(rune::TextStyle::new(12.0,400.0)).color(if *exclude{k.c.text_muted}else{k.c.text_accent}).w_full().px(8.0).py(4.0).key("shell-mode")))
                .child(
                    row()
                        .w_full()
                        .center_y()
                        .gap(6.0)
                        .child(
                            row()
                                .role("button")
                                .label(tr("添加图片"))
                                .focusable(true)
                                .size(32.0, 32.0)
                                .center()
                                .radius(6.0)
                                .hover_fill(k.c.hover)
                                .disabled(
                                    s.commands.busy
                                        || s.images.items.len() + s.images.pending
                                            >= crate::attachments::MAX_IMAGES,
                                )
                                .hit()
                                .on_press_tx(|s: &mut AppState, tx| {
                                    if !s.commands.busy {
                                        s.pick_images(tx);
                                    }
                                })
                                .child(icon(&icons::IMAGE, 18.0).color(k.c.text_muted))
                                .key("attach-images"),
                        )
                        .child(model)
                        .child(row().grow(1.0))
                        .child(if s.phase == Phase::Running {
                            crate::queue::stop(k)
                        } else {
                            row().child(thinking).child(tools).child(crate::run_feedback::button(s,k))
                        })
                        .child(crate::audio::view(s, k)),
                ),
        )
}
pub fn view(s: &AppState, cx: &mut Cx<AppState>) -> El {
    crate::i18n::activate_native(&s.preferences.locale);
    crate::i18n::scoped(&s.preferences.locale, || view_inner(s, cx))
}
fn view_inner(s: &AppState, cx: &mut Cx<AppState>) -> El {
    let theme = theme::build(&s.theme, cx.system_dark());
    let k = &theme.kit;
    let mut layers = vec![];
    crate::session_info::view(s, k, &mut layers);
    crate::system_info::view(s, k, &mut layers, theme.selected);
    crate::branches_view::view(s,k,&mut layers);
    crate::agent_family_view::view(s,k,&mut layers);
    let empty = crate::home::is_empty(s);
    let body = col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .child(
            (if empty {
                col().grow(1.0).min_h(0.0)
            } else {
                transcript(s, &theme)
            })
            .on_layout(|s: &mut AppState, rect| s.extension_dialog.bounds = rect),
        )
        .children(empty.then(|| crate::home::header(s, k)))
        .child(composer(s, k, &mut layers, theme.selected,theme.tool))
        .children(crate::extension_status::view(s, k, cx.system_reduced_motion() || cx.is_reduced_motion()))
        .children(empty.then(|| col().grow(1.0).min_h(0.0)))
        .key("chat-drop-target")
        .hit()
        .accepts_files(|path| crate::attachments::mime(path).is_some())
        .on_drop_files(|s: &mut AppState, paths, tx| {
            s.add_image_paths(paths.to_vec());
            tx.focus("composer", false);
        })
        .on_drop_hover(|s: &mut AppState, hovered, _| s.images.hovered = hovered)
        .border(if s.images.hovered { 2.0 } else { 0.0 }, k.c.text_accent);
    let compact = s.workspace.viewport[0] < 960.0;
    let sidebar_width = if s.sidebar.is_open() {
        s.sidebar.width()
    } else {
        0.0
    };
    let max_width = if compact {
        (s.workspace.viewport[0] - 32.0).min(1200.0)
    } else {
        (s.workspace.viewport[0] - sidebar_width - 420.0)
            .max(300.0)
            .min(1200.0)
    };
    let panel_width = s.workspace.width.clamp(300.0, max_width);
    let main = col()
        .w_full()
        .h_full()
        .min_h(0.0)
        .fill(k.c.bg_base)
        .child(toolbar(s, k))
        .child(body);
    let mut base = row().w_full().h_full().fill(k.c.bg_base);
    if s.sidebar.is_open() {
        let grip = col()
            .key("sidebar-resizer")
            .w(3.0)
            .h_full()
            .absolute((s.sidebar.width() - 3.0).max(0.0), 0.0)
            .fill(k.c.border_weak)
            .role("separator")
            .label(tr("调整侧栏宽度"))
            .focusable(true)
            .cursor(rune::Cursor::ResizeEw)
            .hit()
            .on_drag(
                |s: &mut AppState, drag: &mut rune::Drag, tx| match drag.phase {
                    rune::Phase::Down => s.sidebar_drag_origin = s.sidebar.width(),
                    rune::Phase::Move => {
                        s.sidebar.set_width(s.sidebar_drag_origin + drag.dx);
                        tx.instant();
                    }
                    rune::Phase::Up => {
                        if drag.cancelled() {
                            s.sidebar.set_width(s.sidebar_drag_origin);
                        }
                    }
                },
            )
            .on_double_press(|s: &mut AppState| s.sidebar.set_width(theme::SIDEBAR_WIDTH));
        base = base
            .child(
                col()
                    .w(s.sidebar.width())
                    .h_full()
                    .child(sidebar(s, &theme,&mut layers)),
            )
            .child(grip);
    }
    let mut content = row()
        .grow(1.0)
        .min_w(0.0)
        .h_full()
        .child(main.grow(1.0).min_w(0.0));
    if s.workspace.open && !compact {
        content = content
            .child(
                col()
                    .key("workspace-resizer")
                    .w(3.0)
                    .h_full()
                    .fill(k.c.border_weak)
                    .role("separator")
                    .label(tr("调整文件面板宽度"))
                    .focusable(true)
                    .cursor(rune::Cursor::ResizeEw)
                    .hit()
                    .on_drag(
                        |s: &mut AppState, drag: &mut rune::Drag, tx| match drag.phase {
                            rune::Phase::Down => s.workspace.drag_origin = s.workspace.width,
                            rune::Phase::Move => {
                                s.workspace.width =
                                    (s.workspace.drag_origin - drag.dx).clamp(300.0, 1200.0);
                                tx.instant();
                            }
                            rune::Phase::Up => {
                                if drag.cancelled() {
                                    s.workspace.width = s.workspace.drag_origin;
                                }
                            }
                        },
                    ),
            )
            .child(crate::terminal_view::pane(s, k).w(panel_width));
    }
    let mut base = base.child(content);
    if s.workspace.open && compact {
        base = base
            .child(
                col()
                    .absolute(0.0, 0.0)
                    .w_full()
                    .h_full()
                    .fill(rune::Color::BLACK.alpha(0.2))
                    .hit()
                    .on_press(AppState::hide_workspace)
                    .key("workspace-backdrop"),
            )
            .child(
                crate::terminal_view::pane(s, k)
                    .absolute(s.workspace.viewport[0] - panel_width, 0.0)
                    .w(panel_width),
            );
    }
    let base = base.on_layout(|s: &mut AppState, rect| s.workspace.viewport = [rect[2], rect[3]]);
    let mut chat_layers=Vec::new();
    crate::chat_minimap::preview(s,k,&mut chat_layers);
    crate::notices::view(s,k,cx.system_reduced_motion() || cx.is_reduced_motion(),&mut chat_layers);
    chat_layers.extend(layers);layers=chat_layers;
    crate::settings::view(s, k, &mut layers);
    crate::projects_view::picker(s,k,&mut layers);
    crate::quotes::view(s, cx, k, &mut layers);
    crate::attachments::viewer(s, k, &mut layers);
    crate::extension_dialog::view(s, k, &mut layers);
    crate::custom_ui_view::view(s,k,&mut layers);
    crate::chat_trust_view::view(s,k,&mut layers);
    rune_kit::root(base, layers)
        .on_key_preview(AppState::global_key_preview)
        .on_key(AppState::global_key)
}
