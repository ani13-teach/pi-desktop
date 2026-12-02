use super::*;

#[test]
fn extension_ui_string_messages_are_not_attachment_messages() {
    for mut message in [json!("Confirm this request"), Value::Null, json!(12)] {
        let original = message.clone();
        let mut images = Vec::new();
        prepare_message_images(&mut message, &mut images);
        assert_eq!(message, original);
        assert!(images.is_empty());
    }
}

#[test]
fn chat_drop_and_paste_enter_attachment_worker() {
    let mut state = AppState::new();
    state.phase = crate::state::Phase::Idle;
    state.notice.clear();
    state.setup(Arc::new(|| {}));
    let mut rt = rune::Runtime::new(
        state,
        crate::view::view,
        (1100.0, 650.0),
        rune::Env {
            system_dark: false,
            scale: 1.0,
        },
    );
    for _ in 0..5 {
        rt.frame(1.0 / 60.0);
    }
    let (rect, _) = rt.presented("chat-drop-target").unwrap();
    let at = Some((rect[0] + rect[2] / 2.0, rect[1] + rect[3] / 2.0));
    rt.drag_files(vec![PathBuf::from("C:/fixture.png")], at);
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    assert!(
        rt.state.images.hovered,
        "drop target {rect:?} did not receive hover"
    );
    rt.drop_files(vec![PathBuf::from("C:/fixture.png")], at);
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.state.images.pending, 1);
    let (rect, _) = rt.presented("composer").unwrap();
    let (x, y) = (rect[0] + rect[2] / 2.0, rect[1] + rect[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    rt.paste_content(
        rune::ClipboardContent::new("")
            .with_image(rune::ClipboardImage::from_png(png(2, 2)).unwrap()),
    );
    for _ in 0..3 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.state.images.pending, 2);
}

fn png(width: u32, height: u32) -> Vec<u8> {
    let image = image::RgbaImage::from_fn(width, height, |x, y| {
        image::Rgba([(x % 255) as u8, (y % 255) as u8, 90, 255])
    });
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
    bytes.into_inner()
}
#[test]
fn staged_images_snapshot_source_and_remove_files_when_released() {
    let original = png(320, 160);
    let image = stage(
        original.clone(),
        "image/png".into(),
        "中文 图片.png".into(),
        true,
    )
    .unwrap();
    let path = image.file.path.clone();
    let root = path.parent().unwrap().to_owned();
    assert_eq!(std::fs::read(&path).unwrap(), original);
    assert!(image.thumbnail.is_some());
    let other = image.clone();
    drop(image);
    assert!(path.exists());
    drop(other);
    assert!(!path.exists());
    assert!(!root.exists());
    assert!(
        stage(
            vec![0; MAX_BYTES + 1],
            "image/png".into(),
            "大图片".into(),
            true
        )
        .is_err()
    );
}
#[test]
fn large_static_images_compress_to_original_limits_but_gif_bytes_stay_unchanged() {
    let mut bytes = png(1600, 800);
    bytes.resize(1024 * 1024 + 1, 0);
    let compressed = stage(bytes, "image/png".into(), "大图.png".into(), true).unwrap();
    assert_eq!(compressed.mime, "image/jpeg");
    let image = decode(&std::fs::read(&compressed.file.path).unwrap()).unwrap();
    assert_eq!((image.width(), image.height()), (1024, 512));
    let mut gif = Cursor::new(Vec::new());
    image::RgbaImage::new(2, 2)
        .write_to(&mut gif, image::ImageFormat::Gif)
        .unwrap();
    let mut bytes = gif.into_inner();
    bytes.resize(1024 * 1024 + 1, 0);
    let image = stage(bytes.clone(), "image/gif".into(), "动图.gif".into(), true).unwrap();
    assert_eq!(image.mime, "image/gif");
    assert_eq!(std::fs::read(&image.file.path).unwrap(), bytes);
}
#[test]
fn snapshot_acceptance_preserves_new_images_and_stale_results_cannot_repopulate() {
    let first = stage(png(4, 4), "image/png".into(), "first".into(), false).unwrap();
    let second = stage(png(5, 5), "image/png".into(), "second".into(), false).unwrap();
    let mut state = AppState::new();
    state.images.items = vec![first.clone(), second.clone()];
    state.images.accepted(std::slice::from_ref(&first.id));
    assert_eq!(state.images.items[0].id, second.id);
    assert!(state.images.sent.contains_key(&first.id));
    let generation = state.images.generation;
    state.images.clear();
    state.attachment_event(AttachmentEvent::Added(generation, 1, vec![Ok(second)]));
    assert!(state.images.items.is_empty());
    assert_eq!(state.images.pending, 0);
    state.images.retain_messages(&[]);
    assert!(state.images.sent.is_empty());
}
#[test]
fn history_converts_sdk_and_browser_base64_to_disk_and_releases_blobs() {
    let base64 = STANDARD.encode(png(20, 10));
    let mut message = json!({"role":"user","content":[{"type":"text","text":"中文"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":base64}}]});
    let mut images = Vec::new();
    prepare_message_images(&mut message, &mut images);
    assert_eq!(images.len(), 1);
    assert!(!crate::state::message_text(&message).contains("[图片]"));
    assert!(message["content"][1]["source"].is_null());
    assert_eq!(image_ids(&message), vec![images[0].id.as_str()]);
    let mut message = json!({"role":"toolResult","content":[{"type":"image","data":STANDARD.encode(png(2,2)),"mimeType":"image/png"}]});
    prepare_message_images(&mut message, &mut images);
    assert_eq!(images.len(), 2);
}
#[test]
fn image_strip_wraps_at_supported_sizes_and_remove_is_clickable() {
    for width in [900.0, 1100.0] {
        let mut state = AppState::new();
        state.phase = crate::state::Phase::Idle;
        state.notice.clear();
        for _ in 0..MAX_IMAGES {
            state
                .images
                .items
                .push(stage(png(2, 2), "image/png".into(), "图片".into(), false).unwrap());
        }
        let mut rt = rune::Runtime::new(
            state,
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
        for key in [
            "draft-image-0",
            "draft-image-9",
            "remove-image-9",
            "composer",
            "attach-images",
        ] {
            let (rect, _) = rt.presented(key).expect(key);
            assert!(
                rect[0] >= 0.0
                    && rect[1] >= 0.0
                    && rect[0] + rect[2] <= width + 0.1
                    && rect[1] + rect[3] <= 650.1,
                "{key} {rect:?}"
            );
        }
        let (rect, _) = rt.presented("remove-image-9").unwrap();
        let (x, y) = (rect[0] + rect[2] / 2.0, rect[1] + rect[3] / 2.0);
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.frame(1.0 / 60.0);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
        assert_eq!(rt.state.images.items.len(), 9);
    }
}
