use super::*;
fn state() -> AppState {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.cwd = rune::TextEdit::new("C:/project");
    s.trust = Trust {
        cwd: "C:/project".into(),
        value: json!({"requiresTrust":true,"trusted":false}),
        request: 1,
        ..Default::default()
    };
    s
}
#[test]
fn trust_warning_uses_only_real_booleans_and_dialog_cancel_never_grants() {
    let mut s = state();
    assert!(s.trust.warning());
    s.open_chat_trust();
    assert!(s.trust.open);
    s.close_chat_trust();
    assert!(!s.trust.open);
    assert_eq!(s.trust.value["trusted"], false);
    for value in [
        Value::Null,
        json!({"requiresTrust":true,"trusted":true}),
        json!({"requiresTrust":false,"trusted":false}),
        json!({"requiresTrust":"true","trusted":false}),
    ] {
        s.trust.value = value;
        assert!(!s.trust.warning());
    }
}
#[test]
fn trust_targets_current_chat_cwd_before_explicit_worktree_selection() {
    let mut s = state();
    s.selected = "chat".into();
    s.startup.promoted = true;
    s.sessions = vec![json!({"id":"chat","cwd":"C:/chat"})];
    assert_eq!(cwd(&s), "C:/chat");
    s.sessions.clear();
    s.session_info_loaded(&json!({"info":{"cwd":"C:/loaded"}}));
    assert_eq!(cwd(&s), "C:/loaded");
    s.startup.promoted = false;
    assert_eq!(cwd(&s), "C:/project");
}
#[test]
fn stale_trust_result_cannot_touch_new_cwd_or_new_request() {
    let mut s = state();
    for (request, cwd) in [(0, "C:/project"), (1, "C:/old")] {
        s.chat_trust_done(Done {
            request,
            cwd: cwd.into(),
            mutation: true,
            result: Ok(json!({"requiresTrust":true,"trusted":true})),
        });
        assert!(s.trust.warning());
    }
    s.cwd = rune::TextEdit::new("C:/changed");
    s.chat_trust_done(Done {
        request: 1,
        cwd: "C:/project".into(),
        mutation: true,
        result: Ok(json!({"requiresTrust":true,"trusted":true})),
    });
    assert!(s.trust.warning());
}
#[test]
fn trust_error_retains_dialog_and_busy_prevents_cancel() {
    let mut s = state();
    s.open_chat_trust();
    s.trust.busy = true;
    s.close_chat_trust();
    assert!(s.trust.open);
    s.chat_trust_done(Done {
        request: 1,
        cwd: "C:/project".into(),
        mutation: true,
        result: Err("Wait for active session".into()),
    });
    assert!(!s.trust.busy);
    assert!(s.trust.open);
    assert!(s.trust.warning());
    assert_eq!(s.trust.error, "Wait for active session");
}
#[test]
fn trust_success_reloads_current_session_and_preserves_text_and_image_draft() {
    let mut s = state();
    s.selected = "chat".into();
    s.startup.promoted = true;
    s.draft = rune::TextEdit::new("draft 中文");
    s.trust.open = true;
    let revision = s.revision;
    s.chat_trust_done(Done {
        request: 1,
        cwd: "C:/project".into(),
        mutation: true,
        result: Ok(json!({"requiresTrust":true,"trusted":true})),
    });
    assert!(!s.trust.open);
    assert!(!s.trust.warning());
    assert_eq!(s.selected, "chat");
    assert!(s.revision > revision);
    assert_eq!(s.draft.text, "draft 中文");
}
#[test]
fn chat_trust_dialog_remains_bounded_for_long_paths_errors_and_both_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = state();
        s.trust.open = true;
        s.trust.cwd = "C:/项目/".repeat(100);
        s.trust.error = "error 中文 ".repeat(100);
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env::new(false, 1.0),
        );
        for _ in 0..90 {
            rt.frame(0.016);
        }
        let r = rt.presented("chat-project-trust-dialog").unwrap().0;
        assert_eq!(r[2], 440.0);
        assert!(
            r[0] >= 16.0 && r[1] >= 16.0 && r[1] + r[3] <= 634.1,
            "{r:?}"
        );
        for key in ["chat-confirm-trust", "chat-cancel-trust"] {
            let b = rt.presented(key).unwrap().0;
            assert!(
                b[1] >= r[1] && b[1] + b[3] <= r[1] + r[3],
                "{key} {b:?} {r:?}"
            );
        }
    }
}
