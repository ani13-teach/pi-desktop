use super::*;
fn view(s: &AppState, _: &mut rune::Cx<AppState>) -> rune::El {
    markdown(s, 0, 0, "[file link](./report.md)",&rune_kit::Kit::neutral(false))
        .selectable(true)
        .build(&rune_kit::Kit::neutral(false))
        .w(300.0)
        .key("document")
}
fn runtime() -> rune::Runtime<AppState> {
    let mut s = AppState::new();
    s.cwd.text = "C:/project".into();
    s.selected = "origin".into();
    s.revision = 3;
    s.messages = vec![json!({"role":"assistant","content":[{"type":"text","text":"link"}]})];
    s.entry_ids = vec!["entry".into()];
    let mut rt = rune::Runtime::new(
        s,
        view,
        (400.0, 100.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..3 {
        rt.frame(0.016);
    }
    rt
}
fn click(rt: &mut rune::Runtime<AppState>) {
    let rect = rt.presented("document").unwrap().0;
    let y = rect[1] + 8.0;
    rt.pointer_down(rect[0] + 15.0, y);
    rt.pointer_up(rect[0] + 15.0, y);
    rt.frame(0.0);
}
#[test]
fn pointer_link_delays_preview_and_second_same_link_becomes_system_action() {
    let mut rt = runtime();
    click(&mut rt);
    assert!(rt.state.chat_links.current.is_some());
    let first = rt.state.chat_links.current.clone().unwrap();
    assert!(!first.keyboard);
    assert!(!first.system);
    rt.update(|s, tx| {
        s.chat_link_done(Done {
            action: first.clone(),
            result: Ok(json!({"kind":"local","path":"C:/project/report.md"})),
        });
        assert!(s.chat_links_tick(tx));
        assert!(!s.linked_tick(tx));
        assert!(s.files.tabs.is_empty());
    });
    click(&mut rt);
    let second = rt.state.chat_links.current.clone().unwrap();
    assert!(second.system);
    assert!(second.request > first.request);
    rt.update(|s, tx| {
        s.chat_link_done(Done {
            action: first,
            result: Ok(json!({"kind":"local","path":"C:/old.md"})),
        });
        assert!(s.chat_links.ready.is_none());
        s.chat_link_done(Done {
            action: second,
            result: Ok(json!({"kind":"local","path":"C:/project/report.md"})),
        });
        assert!(s.chat_links_tick(tx));
        assert!(!s.linked_tick(tx));
        assert!(s.files.tabs.is_empty());
    });
}
#[test]
fn external_link_goes_to_system_url_without_creating_file_tab() {
    let mut rt = runtime();
    click(&mut rt);
    let action = rt.state.chat_links.current.clone().unwrap();
    rt.update(|s, tx| {
        s.chat_link_done(Done {
            action,
            result: Ok(json!({"kind":"external","href":"https://example.com/docs"})),
        });
        assert!(s.chat_links_tick(tx));
        assert!(!s.linked_tick(tx));
        assert!(s.files.tabs.is_empty());
    });
    rt.frame(0.0);
    assert_eq!(rt.take_url_requests(), ["https://example.com/docs"]);
    rt.frame(0.0);
    assert!(rt.take_url_requests().is_empty());
}
#[test]
fn keyboard_link_opens_immediately_and_keeps_draft() {
    let mut rt = runtime();
    rt.state.draft.text = "draft".into();
    rt.key(rune::KeyEvent {
        key: rune::Key::Tab,
        mods: Default::default(),
    });
    rt.frame(0.0);
    rt.key(rune::KeyEvent {
        key: rune::Key::Enter,
        mods: Default::default(),
    });
    rt.frame(0.0);
    let action = rt
        .state
        .chat_links
        .current
        .clone()
        .expect("keyboard did not activate link");
    assert!(action.keyboard);
    rt.update(|s, tx| {
        s.chat_link_done(Done {
            action,
            result: Ok(json!({"kind":"local","path":"C:/project/report.md"})),
        });
        assert!(s.chat_links_tick(tx));
    });
    assert_eq!(
        rt.state.files.active().unwrap().id,
        "explorer:C:/project/report.md"
    );
    assert_eq!(rt.state.draft.text, "draft");
}
#[test]
fn old_link_resolution_and_deferred_action_do_not_cross_session_or_revision() {
    let mut rt = runtime();
    click(&mut rt);
    let old = rt.state.chat_links.current.clone().unwrap();
    rt.update(|s, tx| {
        s.revision += 1;
        s.chat_link_done(Done {
            action: old,
            result: Ok(json!({"kind":"local","path":"C:/old.md"})),
        });
        assert!(!s.chat_links_tick(tx));
        assert!(s.files.tabs.is_empty());
        assert!(s.chat_links.current.is_none());
    });
}
#[test]
fn written_file_activation_invalidates_pending_markdown_reply() {
    let mut rt = runtime();
    click(&mut rt);
    let old = rt.state.chat_links.current.clone().unwrap();
    rt.update(|s, tx| {
        s.linked_click("C:/written.md".into(), s.selected.clone(), tx);
        s.chat_link_done(Done {
            action: old,
            result: Ok(json!({"kind":"local","path":"C:/old.md"})),
        });
        assert!(!s.chat_links_tick(tx));
        assert_eq!(s.files.active().unwrap().id, "explorer:C:/written.md");
    });
}

#[test]
fn removed_entry_or_changed_directory_cancels_already_scheduled_preview() {
    for remove_entry in [true, false] {
        let mut rt = runtime();
        click(&mut rt);
        let action = rt.state.chat_links.current.clone().unwrap();
        rt.update(|s, tx| {
            s.chat_link_done(Done {
                action,
                result: Ok(json!({"kind":"local","path":"C:/project/report.md"})),
            });
            assert!(s.chat_links_tick(tx));
            if remove_entry {
                s.messages.clear();
                s.entry_ids.clear();
            } else {
                s.cwd.text = "C:/other".into();
            }
            assert!(!s.chat_links_tick(tx));
            assert!(s.chat_links.current.is_none());
            assert!(!s.linked_tick(tx));
            assert!(s.files.tabs.is_empty());
        });
    }
}
#[test]
fn newer_target_replaces_preview_and_modified_local_action_does_not_open() {
    let mut rt = runtime();
    click(&mut rt);
    let old = rt.state.chat_links.current.clone().unwrap();
    rt.update(|s, tx| {
        s.chat_link_done(Done {
            action: old.clone(),
            result: Ok(json!({"kind":"local","path":"C:/old.md"})),
        });
        assert!(s.chat_links_tick(tx));
        s.chat_link("./other.md", &old.source, tx);
        s.chat_link_done(Done {
            action: old,
            result: Ok(json!({"kind":"local","path":"C:/old.md"})),
        });
        assert!(!s.chat_links_tick(tx));
        assert!(!s.linked_tick(tx));
        let mut modified = s.chat_links.current.clone().unwrap();
        modified.modified = true;
        s.chat_link_done(Done {
            action: modified,
            result: Ok(json!({"kind":"local","path":"C:/other.md"})),
        });
        assert!(!s.chat_links_tick(tx));
        assert!(!s.linked_tick(tx));
        assert!(s.files.tabs.is_empty());
    });
}
#[test]
fn dragging_link_still_selects_text_and_plain_double_click_selects_word() {
    let mut rt = runtime();
    let rect = rt.presented("document").unwrap().0;
    let y = rect[1] + 8.0;
    rt.pointer_down(rect[0] + 2.0, y);
    rt.pointer_move(rect[0] + 45.0, y);
    rt.pointer_up(rect[0] + 45.0, y);
    rt.frame(0.0);
    assert!(rt.selected_text().is_some_and(|text| !text.is_empty()));
    assert!(rt.state.chat_links.current.is_none());
    fn plain(_: &AppState, _: &mut rune::Cx<AppState>) -> rune::El {
        rune::text("plain word").selectable(true).key("plain")
    }
    let mut rt = rune::Runtime::new(
        AppState::new(),
        plain,
        (300.0, 80.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    rt.frame(0.0);
    let rect = rt.presented("plain").unwrap().0;
    for _ in 0..2 {
        rt.pointer_down(rect[0] + 8.0, rect[1] + 7.0);
        rt.pointer_up(rect[0] + 8.0, rect[1] + 7.0);
        rt.frame(0.0);
    }
    assert!(
        rt.selected_text()
            .is_some_and(|text| text.trim() == "plain")
    );
}
