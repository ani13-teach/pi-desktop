use super::*;
fn request(id: &str, lines: &[&str]) -> Value {
    json!({"method":"custom","id":id,"lines":lines})
}
#[test]
fn same_request_preserves_collapse_and_old_close_never_closes_current() {
    let mut s = AppState::new();
    s.receive_custom_ui(request("a", &["one"]));
    s.custom_ui.collapsed = true;
    let epoch = s.custom_ui.epoch;
    s.receive_custom_ui(request("a", &["two"]));
    assert!(s.custom_ui.collapsed);
    assert_eq!(s.custom_ui.epoch, epoch);
    s.receive_custom_ui(request("b", &["new"]));
    assert!(!s.custom_ui.collapsed);
    s.receive_custom_ui(json!({"id":"a","closed":true}));
    assert_eq!(id(&s.custom_ui), "b");
    s.receive_custom_ui(json!({"id":"b","closed":true}));
    assert!(s.custom_ui.request.is_none());
}
#[test]
fn old_display_and_input_results_cannot_change_new_request_or_session() {
    let mut s = AppState::new();
    s.selected = "fixture".into();
    s.receive_custom_ui(request("a", &["one"]));
    let epoch = s.custom_ui.epoch;
    s.custom_ui.working = Some(1);
    s.receive_custom_ui(request("a", &["two"]));
    s.custom_done(Done::Display(
        s.revision,
        epoch,
        "a".into(),
        1,
        Ok(json!({"display":{"text":"old"},"summary":"old"})),
    ));
    assert!(s.custom_ui.display.is_null());
    assert!(s.custom_ui.due.is_some());
    s.receive_custom_ui(request("b", &["new"]));
    s.custom_ui.sending = true;
    s.custom_done(Done::Input(
        s.revision,
        epoch,
        s.selected.clone(),
        Err("old".into()),
    ));
    assert!(s.custom_ui.sending && !s.custom_ui.error);
    let epoch = s.custom_ui.epoch;
    s.custom_done(Done::Input(
        s.revision + 1,
        epoch,
        s.selected.clone(),
        Err("old session".into()),
    ));
    assert!(s.custom_ui.sending && !s.custom_ui.error);
}
#[test]
fn custom_input_keeps_exact_sequence_and_closing_clears_unsent_bytes() {
    let mut s = AppState::new();
    s.custom_input("ignored".into());
    assert!(s.custom_ui.queue.is_empty());
    s.receive_custom_ui(request("a", &["one"]));
    for data in ["a", "\x1b[A", "中文🙂", "\x1b[200~paste\nmore\x1b[201~"] {
        s.custom_input(data.into());
    }
    assert_eq!(
        s.custom_ui
            .queue
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>(),
        ["a", "\x1b[A", "中文🙂", "\x1b[200~paste\nmore\x1b[201~"]
    );
    s.receive_custom_ui(json!({"id":"a","closed":true}));
    assert!(s.custom_ui.queue.is_empty());
}
#[test]
fn original_key_sequences_differ_from_pty_modifiers() {
    let input = |key, mods| key_data(&KeyEvent { key, mods });
    let mods = rune::Mods {
        shift: true,
        ..Default::default()
    };
    assert_eq!(input(Key::Enter, mods).as_deref(), Some("\n"));
    assert_eq!(input(Key::Up, mods).as_deref(), Some("\x1b[A"));
    let mods = rune::Mods {
        alt: true,
        ..Default::default()
    };
    assert_eq!(input(Key::Left, mods).as_deref(), Some("\x1bb"));
    assert_eq!(input(Key::Backspace, mods).as_deref(), Some("\x1b\x7f"));
    let mods = rune::Mods {
        ctrl: true,
        cmd: true,
        ..Default::default()
    };
    assert_eq!(input(Key::Command('c'), mods).as_deref(), Some("\x03"));
    assert_eq!(input(Key::Command('v'), mods), None);
    assert_eq!(
        input(Key::Delete, Default::default()).as_deref(),
        Some("\x1b[3~")
    );
}
#[test]
fn extension_editor_inserts_at_original_selection_and_keeps_tail() {
    let mut s = AppState::new();
    s.draft = TextEdit::new("中文🙂OLDtail");
    s.draft.set_selection(10, 13);
    s.extension_editor_text("new");
    assert_eq!(s.draft.text, "中文🙂 newtail");
    assert_eq!(s.draft.focus, 14);
    assert!(s.custom_ui.editor_focus);
}
fn runtime(width: f32) -> rune::Runtime<AppState> {
    let mut s = AppState::new();
    s.selected = "fixture".into();
    s.phase = crate::state::Phase::Running;
    s.receive_custom_ui(request("a", &["raw"]));
    s.custom_ui.display = json!({"text":format!("Custom HEAD 中文 <b>literal</b>{}\n{}"," wide".repeat(100),(0..80).map(|i|format!("Custom row {i}")).collect::<Vec<_>>().join("\n")),"runs":[]});
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (width, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..12 {
        rt.frame(1.0 / 60.0);
    }
    rt
}
#[test]
fn panel_fits_chat_bounds_and_has_two_scroll_directions_at_both_sizes() {
    for width in [900.0, 1100.0] {
        let rt = runtime(width);
        let bounds = rt.state.extension_dialog.bounds;
        let card = rt.presented("custom-card").unwrap().0;
        let body = rt.presented("custom-scroll").unwrap().0;
        let text = rt.presented("custom-text").unwrap().0;
        assert!(
            card[0] >= bounds[0] + 19.0 && card[0] + card[2] <= bounds[0] + bounds[2] - 19.0,
            "{card:?} {bounds:?}"
        );
        assert!(
            card[1] >= bounds[1] + 19.0 && card[1] + card[3] <= bounds[1] + bounds[3] - 19.0,
            "{card:?} {bounds:?}"
        );
        assert!(text[2] > body[2] && text[3] > body[3], "{text:?} {body:?}");
        assert!(rt.presented("custom-close").is_some());
    }
}
#[test]
fn custom_hidden_field_sends_keys_and_composition_once_then_close_waits_for_sdk() {
    let mut rt = runtime(900.0);
    rt.update(|_, tx| tx.focus("custom-input", false));
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.state.custom_ui.input.focused);
    rt.key(KeyEvent {
        key: Key::Down,
        mods: Default::default(),
    });
    rt.frame(1.0 / 60.0);
    rt.ime(rune::Ime::Preedit("zhong".into(), Some((5, 5)), Vec::new()));
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.custom_ui.queue.len(), 1);
    rt.ime(rune::Ime::Commit("中文🙂".into()));
    rt.frame(1.0 / 60.0);
    assert_eq!(
        rt.state
            .custom_ui
            .queue
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>(),
        ["\x1b[B", "中文🙂"]
    );
    let (x, y) = rt.find("custom-close").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.custom_ui.request.is_some());
    assert_eq!(rt.state.custom_ui.queue.back().unwrap(), "\x03");
}
