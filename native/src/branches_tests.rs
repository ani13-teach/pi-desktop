use super::*;
fn state() -> AppState {
    let mut s = AppState::new();
    s.phase = Phase::Idle;
    s.selected = "one".into();
    s.startup.promoted = true;
    s.branches.display = json!({"hasBranches":true,"rows":[{"id":"leaf-a","label":"First branch 中文","role":"user","active":true,"onPath":true,"skipped":2,"last":false,"lines":[]},{"id":"leaf-b","label":"Second branch 中文","role":"user","active":false,"onPath":false,"skipped":0,"last":true,"lines":[]}]});
    s
}
#[test]
fn stale_tree_projection_does_not_clear_new_session_pending_request() {
    let mut s = state();
    s.revision = 8;
    s.branches.version = 3;
    s.branches.request = 1;
    s.branches.working = Some(1);
    s.branches_done(Done::Display {
        revision: 7,
        version: 3,
        request: 1,
        result: Ok(json!({"hasBranches":false,"rows":[]})),
    });
    assert_eq!(s.branches.working, Some(1));
    s.branches_done(Done::Display {
        revision: 8,
        version: 3,
        request: 1,
        result: Ok(json!({"hasBranches":false,"rows":[]})),
    });
    assert!(s.branches.working.is_none());
    assert_eq!(s.branches.display["hasBranches"], false);
}
#[test]
fn navigation_keeps_text_images_and_discards_previous_leaf_responses() {
    let mut s = state();
    s.draft = rune::TextEdit::new("branch draft 中文");
    s.messages = vec![json!({"role":"user","content":"old question"})];
    s.entry_ids = vec!["old-user".into()];
    s.has_more = true;
    s.history.cursor = Some("old-user".into());
    s.history.ticket = 42;
    s.branches.open = true;
    s.select_branch("leaf-b".into());
    assert!(s.branches.loading);
    let request = s.branches.selection;
    s.branches_done(Done::Context {
        revision: s.revision + 1,
        request,
        session: "one".into(),
        leaf: "leaf-b".into(),
        result: Ok(json!({"context":{"messages":[]}})),
    });
    assert!(s.branches.loading);
    assert_eq!(s.messages.len(), 1);
    s.branches_done(Done::Context{revision:s.revision,request,session:"one".into(),leaf:"leaf-b".into(),result:Ok(json!({"context":{"messages":[{"role":"user","content":"branch question"},{"role":"assistant","content":[{"type":"text","text":"branch answer"}]}],"entryIds":["new-user","leaf-b"],"hasMore":false}}))});
    assert!(!s.branches.loading);
    assert_eq!(s.active_leaf.as_deref(), Some("leaf-b"));
    assert_eq!(s.entry_ids, ["new-user", "leaf-b"]);
    assert_eq!(s.draft.text, "branch draft 中文");
    assert!(!s.has_more);
    assert!(s.history.cursor.is_none());
    assert_eq!(s.history.ticket, 43);
    assert!(s.branches.open);
}
#[test]
fn failure_keeps_branch_and_retry_available_and_new_session_closes_panel() {
    let mut s = state();
    s.active_leaf = Some("leaf-a".into());
    s.select_branch("leaf-b".into());
    s.branches_done(Done::Context {
        revision: s.revision,
        request: s.branches.selection,
        session: "one".into(),
        leaf: "leaf-b".into(),
        result: Err("read failed".into()),
    });
    assert!(!s.branches.loading);
    assert_eq!(s.active_leaf.as_deref(), Some("leaf-a"));
    assert_eq!(s.branches.error, "read failed");
    s.toggle_branches();
    s.new_session();
    assert!(!s.branches.open);
    assert!(s.branches.display.is_null());
}
#[test]
fn branch_and_system_tools_stats_panels_are_mutually_exclusive() {
    let mut s = state();
    s.inspection.active = Some(crate::system_info::Tab::Tools);
    s.session_info.open = true;
    s.toggle_branches();
    assert!(s.branches.open);
    assert!(s.inspection.active.is_none());
    assert!(!s.session_info.open);
    s.toggle_system_info(false);
    assert!(!s.branches.open);
    s.toggle_branches();
    s.open_session_info(json!({}));
    assert!(!s.branches.open);
    assert!(s.session_info.open);
}
#[test]
fn upper_branch_remains_clickable_after_selecting_a_nested_row() {
    let mut s = state();
    s.branches.open = true;
    s.branches.display["rows"] = json!([{"id":"parent","label":"Parent","role":"user","active":false,"onPath":true,"skipped":1,"last":true,"lines":[]},{"id":"nested","label":"Nested","role":"user","active":true,"onPath":true,"skipped":1,"last":true,"lines":[false]}]);
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (900.0, 650.0),
        rune::Env::new(false, 1.0),
    );
    for _ in 0..90 {
        rt.frame(0.016);
    }
    for id in ["nested", "parent", "nested"] {
        let (x, y) = rt.find(&format!("branch-row-{id}")).unwrap();
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(0.016);
        assert!(rt.state.branches.loading, "{id}");
        rt.update(|s, _| {
            s.branches.loading = false;
            s.branches_changed();
        });
        for _ in 0..15 {
            rt.frame(0.016);
        }
    }
}
#[test]
fn branch_panel_is_chat_width_bounded_and_scrolls_at_both_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = state();
        s.branches.open = true;
        s.branches.display["rows"]=Value::Array((0..30).map(|i|json!({"id":format!("leaf-{i}"),"label":"长分支预览".repeat(40),"role":"user","active":i==0,"onPath":i==0,"skipped":5,"last":false,"lines":[true,false]})).collect());
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env::new(false, 1.0),
        );
        for _ in 0..90 {
            rt.frame(0.016);
        }
        let panel = rt.presented("branches-panel").unwrap().0;
        assert!(
            panel[0] >= 259.0 && panel[0] + panel[2] <= width + 0.1 && panel[3] <= 260.1,
            "{panel:?}"
        );
        assert_eq!(panel[1], 36.0);
        let area = rt.presented("branches-list").unwrap().0;
        assert!(area[3] > panel[3]);
    }
}
