use super::*;
fn state() -> AppState {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.selected = "main".into();
    s.family.value = json!({"count":9,"runningCount":1,"rows":[{"id":"main","main":true,"selected":true,"primary":"主 Agent","secondary":"main question","statusText":"当前","status":"completed"},{"id":"child","main":false,"selected":false,"primary":"nested task 中文","secondary":"coder · 1分钟前","statusText":"失败","status":"failed"}]});
    s
}
#[test]
fn old_revision_request_or_query_does_not_replace_current_family() {
    let mut s = state();
    s.revision = 3;
    s.family.request = 2;
    s.family.pending = Some(2);
    s.family.signature = json!({"query":"new"});
    for (revision, request, signature) in [
        (2, 2, json!({"query":"new"})),
        (3, 1, json!({"query":"new"})),
    ] {
        s.family_done(Done {
            revision,
            request,
            signature,
            result: Ok(json!({"count":0,"rows":[]})),
        });
        assert_eq!(s.family.pending, Some(2));
    }
    s.family_done(Done {
        revision: 3,
        request: 2,
        signature: json!({"query":"old"}),
        result: Ok(json!({"count":0,"rows":[]})),
    });
    assert!(s.family.pending.is_none());
    assert_eq!(s.family.value["count"], 9);
}
#[test]
fn failed_refresh_keeps_rows_and_later_success_closes_missing_family() {
    let mut s = state();
    s.family.open = true;
    s.family.pending = Some(1);
    s.family.signature = json!({});
    s.family_done(Done {
        revision: s.revision,
        request: 1,
        signature: json!({}),
        result: Err("read failed".into()),
    });
    assert_eq!(s.family.value["rows"][1]["id"], "child");
    assert!(s.family.due.is_some());
    assert_eq!(s.family.error, "read failed");
    s.family.pending = Some(2);
    s.family_done(Done {
        revision: s.revision,
        request: 2,
        signature: json!({}),
        result: Ok(json!({"count":0,"rows":[]})),
    });
    assert!(!s.family.open);
    assert!(s.family.error.is_empty());
}
#[test]
fn family_navigation_and_top_panels_preserve_independent_drafts() {
    let mut s = state();
    s.family.open = true;
    s.family.query = TextEdit::new("search");
    s.draft = TextEdit::new("parent draft");
    s.drafts
        .insert("child".into(), TextEdit::new("child draft"));
    s.select("child".into());
    assert!(s.family.open);
    assert_eq!(s.family.query.text, "search");
    assert_eq!(s.draft.text, "child draft");
    assert_eq!(s.drafts["main"].text, "parent draft");
    s.phase = crate::state::Phase::Idle;
    s.select("main".into());
    assert_eq!(s.draft.text, "parent draft");
    s.toggle_branches();
    assert!(!s.family.open);
    s.toggle_family();
    assert!(s.family.open);
    assert!(!s.branches.open);
    assert!(s.family.query.text.is_empty());
    s.toggle_system_info(false);
    assert!(!s.family.open);
    s.toggle_family();
    s.open_session_info(json!({}));
    assert!(!s.family.open);
    s.start_empty_session();
    assert!(s.family.value.is_null());
}
#[test]
fn family_panel_scroll_search_and_long_rows_fit_both_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = state();
        s.family.open = true;
        let mut rows = s.family.value["rows"].as_array().unwrap().clone();
        for n in 0..30 {
            rows.push(json!({"id":format!("row{n}"),"primary":"长子代理工作描述".repeat(50),"secondary":"code · 1分钟前","statusText":"运行中","status":"running"}));
        }
        s.family.value["rows"] = rows.into();
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env::new(false, 1.0),
        );
        for _ in 0..90 {
            rt.frame(0.016);
        }
        let panel = rt.presented("agent-family-panel").unwrap().0;
        assert!(
            panel[0] >= 259.0
                && panel[0] + panel[2] <= width + 0.1
                && panel[1] == 36.0
                && panel[1] + panel[3] <= 650.1,
            "{panel:?}"
        );
        assert_eq!(panel[2], 420.0);
        let input = rt.presented("agent-family-search").unwrap().0;
        assert!(input[0] >= panel[0] && input[0] + input[2] <= panel[0] + panel[2]);
        let row = rt.presented("agent-family-row-main").unwrap().0;
        assert_eq!(row[3], 56.0);
    }
}
