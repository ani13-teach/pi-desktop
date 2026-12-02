use super::*;
fn shortcut() -> KeyEvent {
    KeyEvent {
        key: Key::Command('n'),
        mods: rune::Mods {
            ctrl: true,
            alt: true,
            ..Default::default()
        },
    }
}
#[test]
fn new_shortcut_reaches_composer_and_preserves_previous_text_and_images() {
    for width in [900.0, 1100.0] {
        let mut s = AppState::new();
        s.setup(std::sync::Arc::new(|| {}));
        s.phase = Phase::Idle;
        s.cwd = rune::TextEdit::new(r"C:\fixture");
        s.selected = "old".into();
        s.startup.promoted = true;
        s.draft = rune::TextEdit::new("old draft");
        s.images.items.push(
            crate::attachments::stage(vec![], "image/png".into(), "shortcut.png".into(), false)
                .unwrap(),
        );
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
        rt.update(|_, tx| tx.focus("composer", false));
        rt.frame(0.0);
        rt.key(shortcut());
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.selected.is_empty());
        assert_eq!(rt.state.drafts["old"].text, "old draft");
        assert_eq!(rt.state.image_drafts["old"].len(), 1);
        assert!(rt.state.draft.text.is_empty());
        assert!(
            rt.state.draft.focused,
            "new session composer did not regain focus: {:?}",
            rt.presented_focus_key()
        );
    }
}
#[test]
fn active_modal_blocks_background_shortcut_and_escape_only_closes_dialog() {
    let mut s = AppState::new();
    s.setup(std::sync::Arc::new(|| {}));
    s.phase = Phase::Idle;
    s.cwd = rune::TextEdit::new(r"C:\fixture");
    s.selected = "old".into();
    s.draft = rune::TextEdit::new("keep");
    s.trust.open = true;
    s.trust.cwd = r"C:\fixture".into();
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (900.0, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..5 {
        rt.frame(1.0 / 60.0);
    }
    rt.key(shortcut());
    rt.frame(0.0);
    assert_eq!(rt.state.selected, "old");
    assert_eq!(rt.state.draft.text, "keep");
    assert!(rt.state.trust.open);
    rt.key(KeyEvent {
        key: Key::Escape,
        mods: Default::default(),
    });
    rt.frame(0.0);
    assert!(!rt.state.trust.open);
    assert_eq!(rt.state.selected, "old");
}
#[test]
fn new_shortcut_requires_both_control_and_alt_and_current_project() {
    let mut s = AppState::new();
    s.setup(std::sync::Arc::new(|| {}));
    s.phase = Phase::Idle;
    s.selected = "old".into();
    s.cwd = rune::TextEdit::new(r"C:\fixture");
    let mut rt = rune::Runtime::new(
        s,
        crate::view::view,
        (900.0, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    rt.update(|_, tx| tx.focus("composer", false));
    rt.frame(0.0);
    for mods in [
        rune::Mods {
            ctrl: true,
            ..Default::default()
        },
        rune::Mods {
            alt: true,
            ..Default::default()
        },
    ] {
        rt.key(KeyEvent {
            key: Key::Text("n".into()),
            mods,
        });
        rt.frame(0.0);
        assert_eq!(rt.state.selected, "old");
    }
    rt.update(|s, _| s.cwd = rune::TextEdit::new(""));
    rt.key(shortcut());
    rt.frame(0.0);
    assert_eq!(rt.state.selected, "old");
}
