use super::*;

#[test]
fn manual_shell_busy_controls_and_long_cards_fit_both_window_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        let _ = job(&mut s);
        s.draft = TextEdit::new("new draft");
        s.setup(std::sync::Arc::new(|| {}));
        s.messages = vec![
            json!({"role":"bashExecution","command":"long shell 中文参数 ".repeat(80),"output":"truncated","exitCode":0,"truncated":true,"fullOutputPath":"file"}),
        ];
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..8 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.presented("queue-steer").is_none());
        assert!(rt.presented("queue-follow-up").is_none());
        assert!(rt.presented("stop").is_some());
        let (rect, _) = rt.presented("tool-toggle-0-0").unwrap();
        assert!(
            rect[0] >= 260.0 && rect[0] + rect[2] <= width + 1.0,
            "{rect:?}"
        );
        let (rect, _) = rt.presented("shell-full-0").unwrap();
        assert!(rect[1] >= 36.0 && rect[1] + rect[3] < 550.0, "{rect:?}");
        assert!(!rt.state.can_queue());
    }
}
#[test]
fn bang_parser_preserves_js_trim_and_attachments_are_regular_prompts() {
    let mut s = AppState::new();
    for (input, expected) in [
        ("! echo 中文", Some(("echo 中文".into(), false))),
        ("!! echo 中文", Some(("echo 中文".into(), true))),
        ("!", Some(("".into(), false))),
        ("hello", None),
        (
            "\u{feff}!printf a\u{feff}",
            Some(("printf a".into(), false)),
        ),
    ] {
        s.draft = TextEdit::new(input);
        assert_eq!(mode(&s), expected);
    }
    s.draft = TextEdit::new("!echo");
    s.images.items.push(
        crate::attachments::stage(vec![], "image/png".into(), "shell-test.png".into(), false)
            .unwrap(),
    );
    assert_eq!(mode(&s), None);
}
fn job(s: &mut AppState) -> Job {
    s.revision = 7;
    s.selected = "session".into();
    s.shell.revision = 7;
    s.shell.request = 5;
    s.shell.running = true;
    s.phase = Phase::Running;
    s.stream.submissions = 1;
    Job {
        revision: 7,
        request: 5,
        origin: "session".into(),
        session: "session".into(),
        cwd: "C:/fixture".into(),
        submitted: "!!echo 中文".into(),
    }
}
#[test]
fn shell_success_keeps_new_draft_and_does_not_notify_model_completion() {
    let mut s = AppState::new();
    let j = job(&mut s);
    s.draft = TextEdit::new("new draft");
    s.messages = vec![
        json!({"role":"user","content":"old"}),
        json!({"role":"bashExecution","nativeShell":5}),
    ];
    s.entry_ids = vec!["old".into(), "".into()];
    s.shell_done(Done::Executed(j, Ok(())));
    assert_eq!(s.draft.text, "new draft");
    assert_eq!(s.messages.len(), 1);
    assert_eq!(s.entry_ids, vec!["old"]);
    assert!(!running(&s));
    assert!(s.phase == Phase::Idle);
    assert_eq!(s.stream.submissions, 0);
}
#[test]
fn shell_failure_returns_command_before_new_text_and_scopes_old_completions() {
    let mut s = AppState::new();
    let j = job(&mut s);
    s.draft = TextEdit::new("new");
    s.shell_done(Done::Executed(j, Err("refused".into())));
    assert_eq!(s.draft.text, "!!echo 中文\n\nnew");
    assert_eq!(s.notice, "refused");
    let j = job(&mut s);
    s.revision += 1;
    s.selected = "other".into();
    s.draft = TextEdit::new("other draft");
    s.shell_done(Done::Started(j.clone()));
    assert_eq!(s.selected, "other");
    s.shell_done(Done::Executed(j, Err("late".into())));
    assert_eq!(s.draft.text, "other draft");
    assert_eq!(s.drafts["session"].text, "!!echo 中文");
}
#[test]
fn collapsed_shell_projection_drops_output_but_keeps_pending_and_result_distinction() {
    let mut s = AppState::new();
    s.selected = "session".into();
    s.messages.push(json!({"role":"bashExecution","command":"echo 中文","output":"SECRET OUTPUT","exitCode":0,"excludeFromContext":true,"timestamp":42}));
    let closed = item(&s, 0);
    assert_eq!(closed["message"]["output"], "S");
    assert_eq!(closed["message"]["exitCode"], 0);
    assert!(closed.get("fullOutput").is_none());
    s.tool_cards
        .expanded
        .insert(crate::tool_calls::key(&s, 0, 0));
    assert_eq!(item(&s, 0)["message"]["output"], "SECRET OUTPUT");
    s.shell
        .outputs
        .entry(crate::tool_calls::key(&s, 0, 0))
        .or_default()
        .text = Some("full".into());
    assert_eq!(item(&s, 0)["fullOutput"], "full");
}
#[test]
fn old_full_output_response_cannot_replace_other_entry_or_revision() {
    let mut s = AppState::new();
    s.selected = "session".into();
    s.messages
        .push(json!({"role":"bashExecution","fullOutputPath":"file"}));
    let key = crate::tool_calls::key(&s, 0, 0);
    s.shell_done(Done::Output {
        revision: s.revision + 1,
        key: key.clone(),
        path: "file".into(),
        result: Ok("old".into()),
    });
    assert!(s.shell.outputs.is_empty());
    s.shell_done(Done::Output {
        revision: s.revision,
        key: key.clone(),
        path: "different".into(),
        result: Ok("old".into()),
    });
    assert!(s.shell.outputs.is_empty());
    s.shell_done(Done::Output {
        revision: s.revision,
        key: key.clone(),
        path: "file".into(),
        result: Ok("full".into()),
    });
    assert_eq!(s.shell.outputs[&key].text.as_deref(), Some("full"));
}
