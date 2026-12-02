use super::*;
fn state() -> AppState {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.sessions = vec![
        json!({"id":"one","cwd":"C:/repo","name":"stored","firstMessage":"first","messageCount":3}),
        json!({"id":"temporary","transient":true,"cwd":"C:/repo"}),
    ];
    s.cwd = TextEdit::new("C:/repo");
    s
}
#[test]
fn untouched_fallback_or_stored_title_does_not_create_name() {
    let mut s = state();
    s.sidebar_begin_rename("one".into());
    assert_eq!(s.sidebar_actions.edit.text, "stored");
    assert_eq!(s.sidebar_actions.edit.range(), (0, 6));
    s.sidebar_commit_rename();
    assert!(s.sidebar_actions.rename.is_none());
    assert!(s.sidebar_actions.busy.is_none());
    s.sessions[0].as_object_mut().unwrap().remove("name");
    s.sidebar_begin_rename("one".into());
    assert_eq!(s.sidebar_actions.edit.text, "first");
    s.sidebar_commit_rename();
    assert!(s.sidebar_actions.busy.is_none());
    s.sidebar_begin_rename("temporary".into());
    assert!(s.sidebar_actions.rename.is_none());
}
#[test]
fn rename_cancel_no_mutation_and_failure_keeps_typed_value() {
    let mut s = state();
    s.sidebar_begin_rename("one".into());
    s.sidebar_actions.edit = TextEdit::new("new name 中文");
    s.sidebar_cancel_rename();
    assert!(s.sidebar_actions.rename.is_none());
    assert_eq!(s.sessions[0]["name"], "stored");
    s.sidebar_begin_rename("one".into());
    s.sidebar_actions.edit = TextEdit::new("new name 中文");
    s.sidebar_actions.busy = Some("one".into());
    s.sidebar_actions.request = 2;
    s.sidebar_done(Done {
        request: 1,
        id: "one".into(),
        delete: false,
        result: Ok(json!({"ok":true})),
    });
    assert_eq!(s.sidebar_actions.busy.as_deref(), Some("one"));
    s.sidebar_done(Done {
        request: 2,
        id: "one".into(),
        delete: false,
        result: Err("denied".into()),
    });
    assert_eq!(s.sidebar_actions.edit.text, "new name 中文");
    assert_eq!(s.sidebar_actions.rename.as_deref(), Some("one"));
    assert_eq!(s.sidebar_actions.error, "denied");
    assert!(s.sidebar_actions.busy.is_none());
}
#[test]
fn delete_requires_confirmation_and_failure_keeps_retry_controls() {
    let mut s = state();
    s.sidebar_delete_click("one".into(), false);
    assert_eq!(s.sidebar_actions.confirm.as_deref(), Some("one"));
    assert!(s.sidebar_actions.busy.is_none());
    assert_eq!(s.sessions.len(), 2);
    s.sidebar_actions.busy = Some("one".into());
    s.sidebar_actions.request = 1;
    s.sidebar_actions.confirm = None;
    s.sidebar_done(Done {
        request: 1,
        id: "one".into(),
        delete: true,
        result: Err("denied".into()),
    });
    assert_eq!(s.sessions.len(), 2);
    assert_eq!(s.sidebar_actions.confirm.as_deref(), Some("one"));
    assert_eq!(s.sidebar_actions.error, "denied");
}
#[test]
fn delete_removes_all_subagent_descendants_and_keeps_forks_and_foreign_draft() {
    let mut s = state();
    s.sessions.extend([
        json!({"id":"child","relation":{"kind":"subagent","parentSessionId":"one"}}),
        json!({"id":"grandchild","relation":{"kind":"subagent","parentSessionId":"child"}}),
        json!({"id":"fork","relation":{"kind":"fork","originSessionId":"one"}}),
    ]);
    s.selected = "grandchild".into();
    s.quote.busy = true;
    s.startup.promoted = true;
    s.draft = TextEdit::new("deleted draft");
    s.drafts
        .insert("foreign".into(), TextEdit::new("keep foreign"));
    s.sidebar_actions.busy = Some("one".into());
    s.sidebar_actions.request = 1;
    s.sidebar_done(Done {
        request: 1,
        id: "one".into(),
        delete: true,
        result: Ok(json!({"ok":true})),
    });
    assert!(s.selected.is_empty());
    assert_eq!(
        s.sessions
            .iter()
            .filter_map(|s| s["id"].as_str())
            .collect::<Vec<_>>(),
        ["temporary", "fork"]
    );
    assert_eq!(s.drafts["foreign"].text, "keep foreign");
    assert!(!s.drafts.contains_key("grandchild"));
}
#[test]
fn cancelling_confirmation_preserves_hover_with_stationary_pointer() {
    for width in [900.0, 1100.0] {
        let s = state();
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env::new(false, 1.0),
        );
        rt.frame(0.0);
        let (x, y) = rt.find("sidebar-row-one").unwrap();
        rt.pointer_move(x, y);
        rt.frame(0.016);
        assert_eq!(rt.state.sidebar_actions.hover.as_deref(), Some("one"));
        rt.update(|s, _| s.sidebar_delete_click("one".into(), false));
        rt.frame(0.016);
        let (x, y) = rt.find("sidebar-delete-cancel").unwrap();
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        for _ in 0..12 {
            rt.frame(0.016);
        }
        assert!(rt.state.sidebar_actions.confirm.is_none());
        assert_eq!(rt.state.sidebar_actions.hover.as_deref(), Some("one"));
    }
}
#[test]
fn row_and_inline_controls_fit_both_window_sizes() {
    for width in [900.0, 1100.0] {
        for action in [0, 1, 2] {
            let mut s = state();
            s.projects.value =
                json!({"sessions":[{"id":"one","age":"3分钟前","messages":"3 条消息"}]});
            if action == 1 {
                s.sidebar_begin_rename("one".into());
            } else if action == 2 {
                s.sidebar_actions.confirm = Some("one".into());
            } else {
                s.sidebar_actions.hover = Some("one".into());
            }
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env::new(false, 1.0),
            );
            for _ in 0..10 {
                rt.frame(1.0 / 60.0);
            }
            let rect = rt.presented("session-list-viewport").unwrap().0;
            assert!(
                rect[0] >= 0.0 && rect[2] <= 260.1 && rect[1] + rect[3] <= 650.1,
                "{rect:?}"
            );
            if action == 1 {
                let edit = rt.presented("sidebar-rename").unwrap().0;
                assert!(edit[0] + edit[2] <= 260.1, "{edit:?}");
            }
        }
    }
}
