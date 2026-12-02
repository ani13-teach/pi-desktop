use super::*;
#[test]
fn unsaved_general_changes_wait_for_confirmation_and_keep_current_session() {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.selected = "keep".into();
    s.settings_open = true;
    s.general.open(&s.preferences);
    s.general.draft.theme = "rose".into();
    s.close_settings();
    assert!(s.settings_open);
    assert!(s.general.discard);
    s.new_session();
    assert_eq!(s.selected, "keep");
    s.general.open(&s.preferences);
    s.close_settings();
    assert!(!s.settings_open);
}
#[test]
fn partial_tool_saves_remain_recorded_and_old_responses_do_not_apply() {
    let mut s = AppState::new();
    s.general.open(&s.preferences);
    s.general.draft.theme = "pine".into();
    s.general.code = Some(true);
    s.general.baseline_code = Some(false);
    s.settings.request = 2;
    s.settings.busy = true;
    s.general_saved(Saved {
        request: 1,
        code: Some(true),
        shell: None,
        preferences: Some(s.general.draft.clone()),
        error: String::new(),
        reload_needed: false,
    });
    assert_eq!(s.theme, "auto");
    assert!(s.settings.busy);
    s.general_saved(Saved {
        request: 2,
        code: Some(true),
        shell: None,
        preferences: None,
        error: "disk unavailable".into(),
        reload_needed: true,
    });
    assert_eq!(s.general.baseline_code, Some(true));
    assert!(s.general.dirty());
    assert!(s.general.reload_needed);
    assert_eq!(s.theme, "auto");
    let preferences = s.general.draft.clone();
    s.general_saved(Saved {
        request: 2,
        code: Some(true),
        shell: None,
        preferences: Some(preferences),
        error: String::new(),
        reload_needed: false,
    });
    assert!(!s.general.dirty());
    assert_eq!(s.theme, "pine");
    assert_eq!(s.settings.notice, "已保存");
}
#[test]
fn general_controls_and_discard_fit_supported_windows() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.settings_open = true;
        s.settings.section = crate::settings::Section::General;
        s.general.open(&s.preferences);
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..5 {
            rt.frame(1.0 / 60.0);
        }
        for key in ["general-save", "general-reset", "general-theme-rose"] {
            let (rect, _) = rt.presented(key).expect(key);
            assert!(
                rect[0] >= 0.0
                    && rect[1] >= 0.0
                    && rect[0] + rect[2] <= width + 0.1
                    && rect[1] + rect[3] <= 650.1,
                "{key} {rect:?}"
            );
        }
        rt.update(|s, _| {
            s.general.draft.theme = "rose".into();
            s.close_settings();
        });
        for _ in 0..5 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.find("general-discard").is_some());
        assert!(rt.find("general-keep-editing").is_some());
    }
}
