use super::*;
use rune::{Env, Runtime, TextEdit};
use serde_json::json;

#[test]
fn interactive_wait_supports_unbounded_user_response_and_backend_disconnect() {
    let (tx, rx) = std::sync::mpsc::channel();
    tx.send(17).unwrap();
    assert_eq!(rx.recv_timeout(std::time::Duration::MAX).unwrap(), 17);
    drop(tx);
    assert_eq!(
        rx.recv_timeout(std::time::Duration::MAX),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
    );
}

fn fixture(messages: usize) -> AppState {
    let mut s = AppState::new();
    s.phase = state::Phase::Idle;
    s.notice.clear();
    s.theme = "light".into();
    s.messages=(0..messages).map(|i|json!({"role":if i%2==0 {"user"}else{"assistant"},"content":[{"type":"text","text":format!("消息 {i}\n\nA paragraph with `code` and 中文内容。\n")}]})).collect();
    s
}
#[test]
fn reconnect_snapshot_restores_partial_and_preserves_new_draft() {
    let mut state = fixture(0);
    state.draft = TextEdit::new("new draft");
    state.agent(json!({"type":"native_context","messages":[{"role":"user","content":"same","timestamp":1},{"role":"assistant","content":[{"type":"text","text":"prefix "}],"timestamp":2}],"hasMore":true,"isStreaming":true}));
    assert_eq!(state.draft.text, "new draft");
    assert_eq!(state.messages.len(), 2);
    assert!(state.entry_ids.is_empty());
    assert!(state.has_more);
    state.agent(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"suffix"}}));
    assert_eq!(state.messages[1]["content"][0]["text"], "prefix suffix");
}
#[test]
fn live_user_delivery_replaces_only_initial_optimistic_echo() {
    let mut state = fixture(0);
    state.draft = TextEdit::new("same");
    let _job = state.begin_initial_submission("same".into(), vec![]);
    state.agent(json!({"type":"message_end","message":{"role":"user","content":[{"type":"text","text":"same"}],"timestamp":1}}));
    assert_eq!(state.messages.len(), 1);
    assert!(state.messages[0].get("nativePendingEcho").is_none());
    state.agent(json!({"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"answer"}]}}));
    state.agent(json!({"type":"message_end","message":{"role":"user","content":[{"type":"text","text":"same"}],"timestamp":2}}));
    assert_eq!(state.messages.len(), 3);
    assert_eq!(state.messages[2]["timestamp"], 2);
}
#[test]
fn transformed_live_user_text_and_new_draft_survive_acceptance() {
    let mut state = fixture(0);
    let _job = state.begin_initial_submission("/skill:demo args".into(), vec![]);
    state.draft = TextEdit::new("new draft");
    state.agent(json!({"type":"message_end","message":{"role":"user","content":"expanded skill text","timestamp":1}}));
    assert_eq!(state.draft.text, "new draft");
    assert_eq!(state.messages.len(), 1);
    assert_eq!(state.messages[0]["content"], "expanded skill text");
}
#[test]
fn injected_live_user_without_an_optimistic_submission_is_visible() {
    let mut state = fixture(0);
    state.agent(json!({"type":"message_end","message":{"role":"user","content":"injected"}}));
    assert_eq!(state.messages.len(), 1);
    assert_eq!(state.messages[0]["content"], "injected");
}
#[test]
fn sidebar_titles_keep_one_line_and_original_fallback_length() {
    assert_eq!(
        view::session_title(&json!({"name":"","firstMessage":"a\nb\tc"})),
        "a b c"
    );
    assert_eq!(
        view::session_title(&json!({"name":"完整名称\n第二行","firstMessage":"ignored"})),
        "完整名称 第二行"
    );
    assert_eq!(
        view::session_title(&json!({"id":"123456789012345"})),
        "123456789012"
    );
    assert_eq!(
        view::session_title(&json!({"firstMessage":"a".repeat(60)})),
        "a".repeat(50)
    );
}
#[test]
fn new_session_only_passes_explicit_model_and_thinking_overrides() {
    let mut state = fixture(0);
    state.cwd = TextEdit::new("project");
    state.models = vec![json!({"provider":"test","id":"model"})];
    let (_, body) = state.startup_request();
    assert!(body.get("provider").is_none());
    assert!(body.get("modelId").is_none());
    assert!(body.get("thinkingLevel").is_none());
    assert_eq!(state.thinking, "auto");
    state.choose_thinking("high");
    let (_, body) = state.startup_request();
    assert_eq!(body["thinkingLevel"], "high");
    state.choose_thinking("auto");
    let (_, body) = state.startup_request();
    assert!(body.get("thinkingLevel").is_none());
    state.startup.model_override = Some(json!({"provider":"test","modelId":"model"}));
    let (_, body) = state.startup_request();
    assert_eq!(body["provider"], "test");
    assert_eq!(body["modelId"], "model");
    assert_eq!(body["modelIdentityVersion"], 1);
    state.cwd = TextEdit::new("other");
    let (_, body) = state.startup_request();
    assert!(body.get("provider").is_none());
    assert!(body.get("thinkingLevel").is_none());
}
#[test]
fn loaded_context_restores_thinking_with_exact_provider_identity() {
    let mut state = AppState::new();
    state.models = vec![
        json!({"provider":"builtin","id":"shared"}),
        json!({"provider":"custom","id":"shared"}),
    ];
    state.thinking = "off".into();
    state.restore_context_choices(
        &json!({"model":{"provider":"custom","modelId":"shared"},"thinkingLevel":"high"}),
    );
    assert_eq!(state.model_index, 1);
    assert_eq!(state.thinking, "high");
}
#[test]
fn desktop_layout_fits_supported_sizes_and_virtual_history() {
    for size in [(1100.0, 650.0), (900.0, 650.0)] {
        let mut rt = Runtime::new(
            fixture(60),
            view::view,
            size,
            Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        let (toolbar, _) = rt.presented("desktop-toolbar").expect("toolbar");
        assert!((toolbar[1] - 0.0).abs() < 0.5);
        assert!((toolbar[3] - 36.0).abs() < 0.5);
        let (composer, _) = rt.presented("composer").expect("composer");
        assert!(composer[1] > 36.0 && composer[1] + composer[3] <= size.1);
        assert!(rt.find("new-session").is_some());
    }
}
#[test]
fn sidebar_history_and_modal_render_without_starting_services() {
    let mut state = fixture(0);
    state.sessions = vec![
        json!({"id":"fixture","cwd":state.cwd.text,"name":"测试历史","modified":"2026-01-01"}),
    ];
    state.dialog = Some(
        json!({"id":"permission","method":"confirm","title":"确认工具执行","message":"允许读取项目文件？"}),
    );
    let mut rt = Runtime::new(
        state,
        view::view,
        (1100.0, 650.0),
        Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.find("allow").is_some());
    assert!(rt.find("deny").is_some());
    assert!(rt.state.client.is_none());
}

#[test]
fn resource_settings_and_file_browser_fit_minimum_window() {
    use crate::settings::Section;
    for size in [(1100.0, 650.0), (900.0, 650.0)] {
        for section in [
            Section::General,
            Section::Models,
            Section::Skills,
            Section::Agents,
            Section::Mcp,
        ] {
            let mut state = fixture(0);
            state.settings_open = true;
            state.settings.section = section;
            state.settings.value = json!({"skills":[{"name":"中文技能","description":"读取项目","filePath":"fixture"}],
                "profiles":[{"name":"分析代理","scope":"global","description":"核对文件"}],
                "config":{"global":{"editable":true,"servers":[{"name":"本地服务","config":{"enabled":true}}]}}});
            let mut rt = Runtime::new(
                state,
                view::view,
                size,
                Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            let (dialog, _) = rt.presented("settings-dialog").expect("settings dialog");
            assert!(dialog[0] >= 0.0 && dialog[0] + dialog[2] <= size.0 + 0.5);
            assert!(dialog[1] >= 0.0 && dialog[1] + dialog[3] <= size.1 + 0.5);
            assert!(rt.find("settings-tab-mcp").is_some());
            rt.update(|state, _| state.settings.trust_dialog = true);
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            assert!(rt.find("confirm-trust").is_some());
            assert!(rt.find("cancel-trust").is_some());
        }
        let mut state = fixture(0);
        state.open_file_path("C:/中文项目/很长的说明文件.txt".into(), None, None);
        state.files.content = "中文正文\n".repeat(50);
        state.files.lines = std::sync::Arc::new(crate::files::line_ranges(&state.files.content));
        state.files.error.clear();
        let mut rt = Runtime::new(
            state,
            view::view,
            size,
            Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        let (close, _) = rt.presented("close-file").expect("return to chat");
        assert!(close[0] + close[2] <= size.0);
        assert!(rt.find("file-tree-toggle").is_some());
        assert!(rt.state.files.content.capacity() > 0);
        rt.state.close_file();
        assert_eq!(rt.state.files.content.capacity(), 0);
        assert!(rt.state.files.tabs.is_empty());
    }
}
#[test]
fn file_selection_mentions_exact_lines_and_scroll_restores() {
    let mut state = fixture(0);
    state.cwd = rune::TextEdit::new("C:/项目");
    state.open_file_path("C:/项目/中文 文件.txt".into(), None, None);
    state.files.content = "first line\nsecond line\n".to_owned() + &"更多内容\n".repeat(100);
    state.files.lines = std::sync::Arc::new(crate::files::line_ranges(&state.files.content));
    state.files.error.clear();
    let mut rt = Runtime::new(state, view::view, (1100.0, 650.0), Env::new(false, 1.0));
    for _ in 0..6 {
        rt.frame(1.0 / 60.0);
    }
    rt.update(|_, tx| tx.select_text("file-line-2", 0..6));
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.selected_text().as_deref(), Some("second"));
    assert_eq!(rt.state.files.selected_lines, Some((2, 2)));
    let (x, y) = rt.find("mention-file").unwrap();
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    for _ in 0..6 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.state.draft.text, "@\"中文 文件.txt\":2 ");
    let (x, y) = rt.find("file-scroll").unwrap();
    rt.wheel(x, y, -500.0);
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    let before = rt.state.files.active().unwrap().scroll.get();
    assert!(before[1] > 20.0, "{before:?}");
    rt.update(|s, _| s.hide_workspace());
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    rt.update(|s, _| {
        s.toggle_workspace();
        s.files.content = "first line\nsecond line\n".to_owned() + &"更多内容\n".repeat(100);
        s.files.lines = std::sync::Arc::new(crate::files::line_ranges(&s.files.content));
        s.files.error.clear();
    });
    for _ in 0..6 {
        rt.frame(1.0 / 60.0);
    }
    rt.update(|s, tx| {
        s.file_tick(tx);
    });
    for _ in 0..10 {
        rt.frame(1.0 / 60.0);
    }
    let after = rt.state.files.active().unwrap().scroll.get();
    assert!(
        (after[1] - before[1]).abs() < 2.0,
        "{before:?} -> {after:?}"
    );
}
#[test]
fn terminal_panel_preserves_chat_and_fits_split_and_overlay_sizes() {
    for size in [(1100.0, 650.0), (900.0, 650.0), (1440.0, 900.0)] {
        let mut state = fixture(8);
        state.workspace.open = true;
        let mut tab = crate::terminal::Tab::new("fixture".into(), "C:/中文项目".into());
        tab.screen.feed("\x1b[31m中文终端\x1b[0m".as_bytes());
        state.workspace.tabs.push(tab);
        state.workspace.active = Some("fixture".into());
        let mut rt = Runtime::new(
            state,
            view::view,
            size,
            Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..6 {
            rt.frame(1.0 / 60.0);
        }
        for key in ["terminal-grid", "restart-terminal", "close-terminal-0"] {
            let (rect, _) = rt.presented(key).expect(key);
            assert!(
                rect[0] >= -0.1
                    && rect[1] >= -0.1
                    && rect[0] + rect[2] <= size.0 + 0.1
                    && rect[1] + rect[3] <= size.1 + 0.1,
                "{key} at {rect:?} outside {size:?}"
            );
        }
        assert!(rt.find("desktop-toolbar").is_some());
        assert_eq!(rt.find("workspace-backdrop").is_some(), size.0 < 960.0);
    }
}
