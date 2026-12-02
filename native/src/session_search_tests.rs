use super::*;
fn result(id: &str, entry: &str) -> Value {
    json!({"results":[{"session":{"id":id,"cwd":"C:/repo","projectKey":"repo","projectRoot":"C:/repo"},"entryId":entry,"blockIndex":0,"title":"title","before":"before ","match":"hit","after":" after","age":"now"}],"truncated":false})
}
#[test]
fn stale_search_cannot_replace_new_query_or_closed_search() {
    let mut s = AppState::new();
    s.search_open = true;
    s.search = rune::TextEdit::new("hit");
    s.session_search.request = 2;
    s.session_search.loading = true;
    let done = |request, query: &str| Done::Results {
        request,
        query: query.into(),
        locale: "zh-CN".into(),
        result: Ok(result("one", "entry")),
    };
    s.projects.home = "home".into();
    s.preferences.locale = "zh-CN".into();
    s.session_search_done(done(1, "hit"));
    assert!(s.session_search.loading);
    s.session_search_done(done(2, "old"));
    assert!(s.session_search.value.is_null());
    s.session_search_done(done(2, "hit"));
    assert_eq!(s.session_search.value["results"][0]["entryId"], "entry");
    s.search_open = false;
    s.session_search_done(Done::Results {
        request: 2,
        query: "hit".into(),
        locale: "zh-CN".into(),
        result: Err("offline".into()),
    });
    assert!(!s.session_search.failed);
}
#[test]
fn search_opens_target_only_after_explicit_selection_and_cancels_on_navigation() {
    let mut s = AppState::new();
    s.phase = Phase::Idle;
    s.cwd = rune::TextEdit::new("C:/repo");
    s.projects.value = json!({"root":"C:/repo","key":"repo"});
    s.session_search.value = result("one", "target");
    assert!(s.session_search.target.is_none());
    s.select_search_result(0);
    assert_eq!(s.selected, "one");
    assert_eq!(s.session_search.target.as_ref().unwrap().entry, "target");
    s.new_session();
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.target.is_none());
    assert!(s.session_search.highlight.is_none());
}
#[test]
fn same_session_search_keeps_loaded_branch_messages_and_revision() {
    let mut s = AppState::new();
    s.phase = Phase::Idle;
    s.cwd = rune::TextEdit::new("C:/repo");
    s.selected = "one".into();
    s.startup.promoted = true;
    s.messages = vec![json!({"role":"assistant","content":"reading here"})];
    s.entry_ids = vec!["reading".into()];
    s.session_search.value = json!({"results":[{"session":{"id":"one","cwd":"C:/repo"},"entryId":"elsewhere","blockIndex":0}]});
    let revision = s.revision;
    s.select_search_result(0);
    assert_eq!(s.revision, revision);
    assert_eq!(s.messages[0]["content"], "reading here");
    assert_eq!(s.entry_ids, ["reading"]);
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.target.is_none());
    assert!(s.session_search.highlight.is_none());
}
#[test]
fn found_target_reveals_process_and_highlight_expires_without_repeat_jump() {
    let mut s = AppState::new();
    s.phase = Phase::Idle;
    s.selected = "one".into();
    s.entry_ids = vec!["u".into(), "a".into(), "end".into()];
    s.messages = vec![
        json!({"role":"user","content":"question"}),
        json!({"role":"assistant","content":[{"type":"text","text":"matched earlier assistant"},{"type":"toolCall","id":"tool","name":"read"}]}),
        json!({"role":"assistant","content":[{"type":"text","text":"final answer"}]}),
    ];
    s.session_search.target = Some(Target {
        revision: s.revision,
        session: "one".into(),
        entry: "a".into(),
        block: 0,
        page: false,
        waiting: false,
        located: false,
    });
    s.session_search_tick(&mut Tx::default());
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.target.is_none());
    assert!(s.process_open.values().any(|open| *open));
    assert!(highlight(&s, 1, Some(0)) > 0.9);
    assert_eq!(highlight(&s, 1, Some(1)), 0.0);
    s.session_search.highlight.as_mut().unwrap().start = Instant::now() - Duration::from_secs(3);
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.highlight.is_none());
}
#[test]
fn unlocated_search_stops_after_one_extra_page_and_waits_for_existing_load() {
    let mut s = AppState::new();
    s.phase = Phase::Idle;
    s.selected = "one".into();
    s.has_more = true;
    s.history.busy = Some(4);
    s.session_search.target = Some(Target {
        revision: s.revision,
        session: "one".into(),
        entry: "missing".into(),
        block: 0,
        page: false,
        waiting: false,
        located: false,
    });
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.target.is_some());
    s.history.busy = None;
    s.session_search.target.as_mut().unwrap().page = true;
    s.session_search_tick(&mut Tx::default());
    assert!(s.session_search.target.is_none());
    assert!(s.session_search.highlight.is_none());
}
#[test]
fn search_results_fit_both_sizes_with_long_unicode_snippets() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.search_open = true;
        s.search = rune::TextEdit::new("hit");
        s.session_search.value = result("one", "entry");
        s.session_search.value["results"][0]["before"] = "中文多字节 before ".repeat(12).into();
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env::new(false, 1.0),
        );
        for _ in 0..10 {
            rt.frame(1.0 / 60.0);
        }
        let rect = rt.presented("session-search-results").unwrap().0;
        assert!(
            rect[0] >= 0.0 && rect[2] <= 260.1 && rect[1] + rect[3] <= 650.1,
            "{rect:?}"
        );
        assert!(rt.presented("session-search-result-one").is_some());
        assert!(rt.presented("session-search-input").is_some());
    }
}
