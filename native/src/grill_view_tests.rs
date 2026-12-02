use super::*;
use serde_json::json;
fn metadata(screen: &str) -> Value {
    json!({"kind":"pi-grill-me","version":1,"sessionId":"task","revision":"v","screen":screen,"interaction":"inline-v1","heading":"Question 中文","body":"Full text <script>literal</script> 中文🙂\n".repeat(100),"stages":[{"id":"one","title":"使用范围","status":"active"},{"id":"two","title":"实施方案","status":"pending"}],"actions":[{"kind":"answer","option":"A","label":"Only local（推荐）"},{"kind":"answer","option":"B","label":"Together"},{"kind":"pause","option":"pause"},{"kind":"confirm","option":"approve"},{"kind":"edit","option":"edit","targetId":"q0"}]})
}
fn runtime(width: f32) -> rune::Runtime<AppState> {
    let s = crate::grill::test_state(metadata("question"));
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
fn key(rt: &mut rune::Runtime<AppState>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Default::default(),
    });
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
}
#[test]
fn dedicated_cards_keep_footer_inside_chat_at_both_sizes() {
    for width in [900.0, 1100.0] {
        let rt = runtime(width);
        let card = rt.presented("grill-card").expect("card").0;
        let footer = rt.presented("grill-footer").unwrap().0;
        let scroll = rt.presented("grill-scroll").unwrap().0;
        let bounds = rt.state.extension_dialog.bounds;
        assert!(
            card[0] >= bounds[0] && card[0] + card[2] <= bounds[0] + bounds[2] + 0.1,
            "{card:?} {bounds:?}"
        );
        assert!(
            card[1] >= bounds[1] && card[1] + card[3] <= bounds[1] + bounds[3] + 0.1,
            "{card:?} {bounds:?}"
        );
        assert!(
            footer[1] >= scroll[1] + scroll[3] - 0.1
                && footer[1] + footer[3] <= card[1] + card[3] + 0.1,
            "{card:?} {scroll:?} {footer:?}"
        );
        assert!(scroll[3] > 40.0);
        assert!(
            rt.elements()
                .iter()
                .any(|e| e.key.as_deref() == Some("grill-next") && !e.exiting)
        );
        assert!(rt.presented("allow").is_none());
    }
}
#[test]
fn feedback_replaces_approval_and_combined_limit_disables_next() {
    let mut s = crate::grill::test_state(metadata("final-review"));
    s.grill.editor = rune::TextEdit::new("adjust scope");
    s.grill_edit();
    let current = actions(&s, s.grill.meta.as_ref().unwrap());
    assert!(
        current
            .iter()
            .any(|a| a.intent == "feedback" && !a.disabled)
    );
    assert!(
        !current
            .iter()
            .any(|a| a.option.as_deref() == Some("approve"))
    );
    let mut s = crate::grill::test_state(metadata("question"));
    s.grill_choose(Some("A".into()));
    s.grill.editor = rune::TextEdit::new("字".repeat(4000));
    s.grill_edit();
    assert!(
        actions(&s, s.grill.meta.as_ref().unwrap())
            .iter()
            .find(|a| a.intent == "answer")
            .unwrap()
            .disabled
    );
}
#[test]
fn arrows_select_without_submission_enter_does_not_approve_escape_only_collapses() {
    let mut rt = runtime(900.0);
    rt.update(|_, tx| {
        tx.scroll_to_bottom_instant("grill-scroll");
        tx.focus("grill-option-0", true);
    });
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    key(&mut rt, Key::Down);
    assert_eq!(rt.state.grill.selected(), Some("B"));
    assert!(!rt.state.grill.busy);
    key(&mut rt, Key::Enter);
    assert!(!rt.state.grill.busy);
    key(&mut rt, Key::Escape);
    assert!(rt.state.grill.collapsed);
    assert!(rt.state.dialog.is_some());
    assert!(rt.presented("grill-expand").is_some());
    assert!(!rt.state.grill.busy);
}
#[test]
fn tab_cycles_inside_card_and_textarea_enter_remains_a_newline() {
    let mut rt = runtime(900.0);
    rt.update(|s, tx| {
        s.grill_choose(Some("A".into()));
        tx.focus("grill-next", true);
    });
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    key(&mut rt, Key::Tab);
    assert_eq!(rt.presented_focus_key(), Some("grill-collapse"));
    rt.update(|s, tx| {
        s.grill.editor = rune::TextEdit::new("draft");
        s.grill.editor.set_selection(5, 5);
        tx.focus("grill-editor", false);
        tx.scroll_to_bottom_instant("grill-scroll");
    });
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    assert!(
        rt.state.grill.editor.focused,
        "focus {:?} elements {:?}",
        rt.presented_focus_key(),
        rt.elements()
            .iter()
            .filter(|element| element.focused)
            .collect::<Vec<_>>()
    );
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.grill.editor.text, "draft\n");
    assert!(!rt.state.grill.busy);
}
#[test]
fn composition_enter_and_escape_do_not_submit_or_collapse() {
    let mut rt = runtime(900.0);
    rt.update(|_, tx| {
        tx.scroll_to_bottom_instant("grill-scroll");
        tx.focus("grill-editor", false);
    });
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    rt.ime(rune::Ime::Preedit("zhong".into(), Some((5, 5)), Vec::new()));
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.state.grill.editor.preedit().is_some());
    key(&mut rt, Key::Enter);
    key(&mut rt, Key::Escape);
    assert!(!rt.state.grill.collapsed && !rt.state.grill.busy);
    rt.ime(rune::Ime::Commit("中".into()));
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.state.grill.editor.text, "中");
}

#[test]
fn task_bar_only_shows_paused_status_without_raw_json() {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.selected = "fixture".into();
    s.extension_status.display = json!({"present":false,"grillTask":{"status":"paused","title":"Local task","sessionId":"private-wire","revision":"private-revision"}});
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (900.0, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..10 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.presented("grill-resume").is_some());
    assert!(rt.presented("extension-status-text").is_none());
    rt.update(|s, _| s.extension_status.display["grillTask"]["status"] = "open".into());
    for _ in 0..10 {
        rt.frame(1.0 / 60.0);
    }
    assert!(
        rt.elements()
            .iter()
            .all(|e| e.key.as_deref() != Some("grill-resume") || e.exiting)
    );
}
