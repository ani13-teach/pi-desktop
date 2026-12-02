use super::*;
#[test]
fn link_tabs_are_distinct_from_source_and_media_preview() {
    let mut s = AppState::new();
    s.cwd.text = "C:/project".into();
    s.open_linked_path("C:/project/test.pdf".into(), "origin".into());
    assert_eq!(s.files.active().unwrap().id, "explorer:C:/project/test.pdf");
    assert!(!crate::preview::wanted(&s));
    assert!(s.files.active().unwrap().location.is_some());
    s.open_file_path("C:/project/test.pdf".into(), Some("origin".into()), None);
    assert_eq!(s.files.tabs.len(), 2);
    assert!(crate::preview::wanted(&s));
}
#[test]
fn linked_response_requires_active_tab_request_and_origin_session() {
    let mut s = AppState::new();
    s.open_linked_path("C:/project/x.txt".into(), "origin".into());
    let tab = s.files.active().unwrap().id.clone();
    let request = s.files.active().unwrap().location.as_ref().unwrap().request;
    let value = json!({"directory":"C:/project","address":"C:/project","parentDirectory":"C:/","entries":[{"name":"x.txt","isDir":false}],"selectedName":"x.txt"});
    s.linked_done(Done::Directory {
        locale: "zh-CN".into(),
        tab: tab.clone(),
        session: "wrong".into(),
        request,
        result: Ok(value.clone()),
    });
    assert!(s.files.active().unwrap().location.as_ref().unwrap().loading);
    s.linked_done(Done::Directory {
        locale: "zh-CN".into(),
        tab: tab.clone(),
        session: "origin".into(),
        request: request + 1,
        result: Ok(value.clone()),
    });
    assert!(s.files.active().unwrap().location.as_ref().unwrap().loading);
    s.linked_done(Done::Directory {
        locale: "zh-CN".into(),
        tab: tab.clone(),
        session: "origin".into(),
        request,
        result: Ok(value),
    });
    let data = s.files.active().unwrap().location.as_ref().unwrap();
    assert!(!data.loading);
    assert_eq!(data.selected.as_deref(), Some("x.txt"));
    s.suspend_file();
    s.linked_done(Done::Directory {
        locale: "zh-CN".into(),
        tab,
        session: "origin".into(),
        request,
        result: Err("late".into()),
    });
    assert!(s.files.current.is_none());
}
#[test]
fn single_click_waits_and_navigation_or_double_click_cancels_pending_preview() {
    let mut s = AppState::new();
    s.selected = "origin".into();
    s.revision = 3;
    s.links.pending = Some((
        3,
        "origin".into(),
        "C:/x.txt".into(),
        Instant::now() + Duration::from_secs(30),
    ));
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (900.0, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    rt.frame(0.0);
    rt.update(|s, tx| {
        assert!(!s.linked_tick(tx));
        assert!(s.files.tabs.is_empty());
        s.revision += 1;
        assert!(!s.linked_tick(tx));
        assert!(s.links.pending.is_none());
        s.links.pending = Some((
            s.revision,
            s.selected.clone(),
            "C:/x.txt".into(),
            Instant::now() - Duration::from_secs(1),
        ));
        assert!(s.linked_tick(tx));
        assert_eq!(s.files.active().unwrap().id, "explorer:C:/x.txt");
        s.links.pending = Some((
            s.revision,
            s.selected.clone(),
            "C:/y.txt".into(),
            Instant::now() - Duration::from_secs(1),
        ));
        s.linked_reveal("C:/y.txt".into(), s.selected.clone());
        assert!(s.links.pending.is_none());
    });
}
#[test]
fn directory_controls_and_keyboard_open_fit_both_window_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.selected = "origin".into();
        s.draft = TextEdit::new("keep draft");
        s.open_linked_path("C:/项目/x.ts".into(), "origin".into());
        let data = s.files.active_mut().unwrap().location.as_mut().unwrap();
        data.loading = false;
        data.directory = "C:/项目".into();
        data.address = TextEdit::new("C:/项目");
        data.parent = "C:/".into();
        data.selected = Some("x.ts".into());
        data.entries = vec![json!({"name":"x.ts","isDir":false,"icon":"typescript"})];
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..4 {
            rt.frame(0.016);
        }
        for key in [
            "linked-parent",
            "linked-address",
            "linked-refresh",
            "linked-contents",
        ] {
            let rect = rt.presented(key).expect(key).0;
            assert!(
                rect[0] >= 0.0
                    && rect[0] + rect[2] <= width + 0.1
                    && rect[1] >= 0.0
                    && rect[1] + rect[3] <= 650.1,
                "{width} {key}: {rect:?}"
            );
        }
        rt.update(|_, tx| tx.focus("linked-contents", true));
        rt.frame(0.0);
        assert_eq!(
            rt.presented_focus_key(),
            Some("linked-contents"),
            "width {width}"
        );
        rt.key(rune::KeyEvent {
            key: rune::Key::Enter,
            mods: Default::default(),
        });
        rt.frame(0.0);
        assert_eq!(rt.state.files.active().unwrap().id, "file:C:/项目/x.ts");
        assert_eq!(rt.state.files.tabs.len(), 2);
        assert_eq!(rt.state.draft.text, "keep draft");
    }
}
#[test]
fn foreign_locale_directory_reloads_and_stale_reveal_failure_stays_out_of_new_chat() {
    let mut s = AppState::new();
    s.preferences.locale = "zh-CN".into();
    s.selected = "origin".into();
    s.revision = 4;
    s.open_linked_path("C:/project/x.txt".into(), "origin".into());
    let tab = s.files.active().unwrap().id.clone();
    let request = s.files.active().unwrap().location.as_ref().unwrap().request;
    s.linked_done(Done::Directory {
        tab,
        session: "origin".into(),
        locale: "en".into(),
        request,
        result: Err("old language".into()),
    });
    let data = s.files.active().unwrap().location.as_ref().unwrap();
    assert!(data.loading);
    assert!(data.error.is_empty());
    assert!(data.request > request);
    s.notice = "keep notice".into();
    s.linked_done(Done::Revealed {
        revision: 3,
        session: "origin".into(),
        locale: "zh-CN".into(),
        result: Err("old result".into()),
    });
    assert_eq!(s.notice, "keep notice");
    s.linked_done(Done::Revealed {
        revision: 4,
        session: "origin".into(),
        locale: "zh-CN".into(),
        result: Err("未找到".into()),
    });
    assert!(s.notice.contains("无法在文件资源管理器中定位路径：未找到"));
}
#[test]
fn returning_to_linked_tab_remounts_original_requested_path_like_electron() {
    let mut s = AppState::new();
    s.open_linked_path("C:/project/x.txt".into(), "origin".into());
    s.load_linked("C:/project/sub".into());
    let id = s.files.active().unwrap().id.clone();
    s.open_file_path("C:/project/source.txt".into(), Some("origin".into()), None);
    s.select_workspace_tab(id);
    assert_eq!(
        s.files
            .active()
            .unwrap()
            .location
            .as_ref()
            .unwrap()
            .requested,
        "C:/project/x.txt"
    );
}
