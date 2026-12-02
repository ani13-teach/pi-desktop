use super::*;
#[test]
fn typed_path_must_be_opened_before_selection_and_cancel_invalidates_reads() {
    let mut s = AppState::new();
    s.projects.picker.open = true;
    s.projects.picker.current = "C:/repo".into();
    s.projects.picker.path = TextEdit::new("C:/repo");
    assert!(s.projects.picker.can_select());
    s.projects.picker.path = TextEdit::new("C:/other");
    assert!(!s.projects.picker.can_select());
    let request = s.projects.picker.request;
    s.close_project_picker();
    s.projects_done(Done::Browse(
        request,
        Ok(json!({"path":"C:/late","directories":[]})),
    ));
    assert_eq!(s.projects.picker.current, "C:/repo");
    assert_eq!(s.projects.picker.path.text, "C:/other");
}
#[test]
fn failed_validation_retains_input_and_stale_reply_cannot_switch_project() {
    let mut s = AppState::new();
    s.cwd = TextEdit::new("C:/original");
    s.projects.picker.open = true;
    s.projects.picker.request = 2;
    s.projects.picker.busy = true;
    s.projects.picker.path = TextEdit::new("C:/typed");
    s.projects_done(Done::Validate(
        1,
        Ok(json!({"cwd":"C:/late","projectRoot":"C:/late","projectKey":"late"})),
    ));
    assert_eq!(s.cwd.text, "C:/original");
    assert!(s.projects.picker.busy);
    s.projects_done(Done::Validate(2, Err("denied".into())));
    assert_eq!(s.projects.picker.path.text, "C:/typed");
    assert!(s.projects.picker.open);
    assert!(!s.projects.picker.busy);
    assert_eq!(s.projects.picker.error, "denied");
}
#[test]
fn same_project_keeps_chat_and_cross_project_restores_only_matching_remembered_session() {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.cwd = TextEdit::new("C:/repo");
    s.startup.promoted = true;
    s.selected = "main".into();
    s.draft = TextEdit::new("main draft");
    s.projects.value = json!({"key":"repo","root":"C:/repo"});
    let revision = s.revision;
    s.apply_project("C:/linked".into(), "C:/repo".into(), "repo".into());
    assert_eq!(s.selected, "main");
    assert_eq!(s.draft.text, "main draft");
    assert_eq!(s.revision, revision);
    s.sessions = vec![json!({"id":"other","cwd":"C:/other","projectKey":"other"})];
    s.projects.memory = json!({"other":"other"});
    s.apply_project("C:/other".into(), "C:/other".into(), "other".into());
    assert_eq!(s.selected, "other");
    assert!(s.drafts.contains_key("main"));
    assert_eq!(s.cwd.text, "C:/other");
    s.projects.value = json!({"key":"other"});
    s.projects.memory = json!({"empty":"other"});
    s.apply_project("C:/empty".into(), "C:/empty".into(), "empty".into());
    assert!(s.selected.is_empty());
}
#[test]
fn failed_or_missing_restore_keeps_fresh_directory_draft() {
    let mut s = AppState::new();
    s.cwd = TextEdit::new("C:/project");
    s.projects.memory = json!({"project":"missing"});
    s.worktrees.drafts.insert(
        crate::worktrees::path_key("C:/project"),
        (TextEdit::new("parked fresh draft"), vec![]),
    );
    s.restore_project_fresh_draft("C:/project");
    assert_eq!(s.draft.text, "parked fresh draft");
    s.draft.text.push_str(" new typing");
    let revision = s.revision;
    s.projects_done(Done::Restore {
        revision,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "missing".into(),
        result: Err("offline".into()),
    });
    assert_eq!(s.draft.text, "parked fresh draft new typing");
    assert_eq!(s.projects.memory["project"], "missing");
    s.projects_done(Done::Restore {
        revision,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "missing".into(),
        result: Ok(json!({"sessions":[]})),
    });
    assert_eq!(s.draft.text, "parked fresh draft new typing");
    assert!(s.projects.memory.get("project").is_none());
}
#[test]
fn project_switch_clears_old_file_tabs_only_across_projects() {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.cwd = TextEdit::new("C:/repo");
    s.startup.promoted = true;
    s.selected = "chat".into();
    s.projects.value = json!({"root":"C:/repo","key":"repo"});
    let file = crate::files::FileTab::new("C:/repo/a.txt".into(), "C:/repo".into(), "chat".into());
    s.workspace.active = Some(file.id.clone());
    s.files.current = Some(file.id.clone());
    s.files.content = "kept".into();
    s.files.tabs.push(file);
    s.workspace.open = true;
    s.apply_project("C:/linked".into(), "C:/repo".into(), "repo".into());
    assert_eq!(s.files.tabs.len(), 1);
    assert!(s.workspace.open);
    assert_eq!(s.files.content, "kept");
    s.apply_project("C:/other".into(), "C:/other".into(), "other".into());
    assert!(s.files.tabs.is_empty());
    assert!(!s.workspace.open);
    assert!(s.files.content.is_empty());
}
#[test]
fn restore_checks_live_catalog_and_ignores_late_switches() {
    let mut s = AppState::new();
    s.cwd = TextEdit::new("C:/project");
    s.projects.memory = json!({"project":"removed"});
    let revision = s.revision;
    s.projects_done(Done::Restore {
        revision: revision + 1,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "removed".into(),
        result: Ok(json!({"sessions":[]})),
    });
    assert_eq!(s.projects.memory["project"], "removed");
    s.projects_done(Done::Restore {
        revision,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "removed".into(),
        result: Err("offline".into()),
    });
    assert_eq!(s.projects.memory["project"], "removed");
    s.projects_done(Done::Restore {
        revision,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "removed".into(),
        result: Ok(json!({"sessions":[{"id":"removed","cwd":"C:/other","projectKey":"other"}]})),
    });
    assert!(s.projects.memory.get("project").is_none());
    assert!(s.selected.is_empty());
    s.draft = TextEdit::new("typing while restoring");
    s.projects_done(Done::Restore {
        revision,
        cwd: "C:/project".into(),
        project: "project".into(),
        id: "valid".into(),
        result: Ok(json!({"sessions":[{"id":"valid","cwd":"C:/project","projectKey":"project"}]})),
    });
    assert_eq!(s.selected, "valid");
    assert_eq!(
        s.worktrees.drafts[&crate::worktrees::path_key("C:/project")]
            .0
            .text,
        "typing while restoring"
    );
}
#[test]
fn session_version_changes_only_with_list_content() {
    let mut s = AppState::new();
    let before = signature(&s);
    let rows = vec![json!({"id":"one","cwd":"C:/one"})];
    s.update_sessions(rows.clone());
    assert_ne!(signature(&s), before);
    let version = s.sessions_version;
    s.update_sessions(rows.clone());
    assert_eq!(s.sessions_version, version);
    let mut rows = rows;
    rows[0]["name"] = "renamed".into();
    s.update_sessions(rows);
    assert_eq!(s.sessions_version, version + 1);
}
#[test]
fn display_reply_checks_request_and_current_source() {
    let mut s = AppState::new();
    s.projects.value = json!({"key":"kept"});
    s.projects.working = Some(2);
    let before = source(&s);
    s.cwd = TextEdit::new("changed");
    s.projects_done(Done::Display(2, before, Ok(json!({"key":"stale"}))));
    assert_eq!(s.projects.value["key"], "kept");
    assert!(s.projects.working.is_none());
    assert!(s.projects.due.is_some());
}
#[test]
fn recent_project_selection_preserves_last_custom_and_parked_fresh_draft() {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Idle;
    s.cwd = TextEdit::new("C:/old");
    s.projects.last_custom = "C:/custom".into();
    s.sessions = vec![json!({"id":"remembered","cwd":"C:/target","projectKey":"target"})];
    s.projects.memory = json!({"target":"remembered"});
    s.worktrees.drafts.insert(
        crate::worktrees::path_key("C:/target"),
        (TextEdit::new("fresh target draft"), vec![]),
    );
    s.apply_project("C:/target".into(), "C:/target".into(), "target".into());
    assert_eq!(s.selected, "remembered");
    assert_eq!(s.projects.last_custom, "C:/custom");
    assert_eq!(
        s.worktrees.drafts[&crate::worktrees::path_key("C:/target")]
            .0
            .text,
        "fresh target draft"
    );
}
#[test]
fn project_menu_remains_anchored_and_bounded_at_both_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.projects.open = true;
        s.projects.value = json!({"root":"C:/0","key":"0","showFilter":true,"projects":(0..10).map(|i|json!({"root":format!("C:/{i}"),"key":i.to_string(),"label":format!("C:/{i}")})).collect::<Vec<_>>()});
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..20 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.projects.open);
        let anchor = rt.presented("open-project-trigger").unwrap().0;
        let content = rt.presented("open-project-content").unwrap().0;
        let list = rt.presented("project-list").unwrap().0;
        assert!(
            content[0] >= 0.0
                && content[0] + content[2] <= width
                && content[1] >= anchor[1] + anchor[3] + 3.0,
            "{anchor:?} {content:?}"
        );
        assert!(list[3] <= 325.1, "{list:?}");
        assert!(rt.presented("project-filter").is_some());
        rt.update(|s, _| {
            s.projects.open = false;
            s.projects.picker.open = true;
        });
        rt.frame(1.0 / 60.0);
        assert!(
            rt.presented("open-project-content")
                .is_none_or(|(_, opacity)| opacity <= 0.001),
            "Closed project menu remains above dialog"
        );
        assert!(rt.presented("directory-picker-panel").is_some());
    }
}
#[test]
fn workspace_memory_preserves_unknown_fields_and_rejects_new_versions() {
    let path = std::env::temp_dir().join(format!(
        "pi-native-workspace-{}-{}.json",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::write(
        &path,
        r#"{"version":1,"custom":42,"workspaces":{"future":"keep"}}"#,
    )
    .unwrap();
    crate::preferences::save_projects(
        &path,
        &json!({"lastOpen":{"repo":"session"},"lastCustom":"C:/中文"}),
    )
    .unwrap();
    let value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(value["custom"], 42);
    assert_eq!(value["workspaces"]["future"], "keep");
    let mut p = Projects::default();
    p.load(&value["workspaces"]);
    assert_eq!(p.memory["repo"], "session");
    assert_eq!(p.last_custom, "C:/中文");
    std::fs::write(&path, r#"{"version":2,"future":true}"#).unwrap();
    assert!(crate::preferences::save_projects(&path, &json!({})).is_err());
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        r#"{"version":2,"future":true}"#
    );
    std::fs::remove_file(path).unwrap();
}
#[test]
fn directory_dialog_has_fixed_footer_and_bounded_body_at_both_sizes() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.projects.picker.open = true;
        s.projects.picker.current = "C:/repo".into();
        s.projects.picker.path = TextEdit::new("C:/repo");
        s.projects.picker.directories = (0..100)
            .map(|i| json!({"path":format!("C:/repo/目录-{i}"),"name":format!("目录-{i}")}))
            .collect();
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
        let panel = rt.presented("directory-picker-panel").unwrap().0;
        let footer = rt.presented("directory-picker-footer").unwrap().0;
        let list = rt.presented("directory-picker-list").unwrap().0;
        assert!(panel[2] <= 520.1 && panel[3] <= 620.1, "{panel:?}");
        assert!(
            footer[1] >= panel[1] && footer[1] + footer[3] <= panel[1] + panel[3] + 1.0,
            "{footer:?}"
        );
        assert!(
            list[3] < panel[3] && list[1] + list[3] <= footer[1] + 1.0,
            "{list:?} {footer:?}"
        );
    }
}
