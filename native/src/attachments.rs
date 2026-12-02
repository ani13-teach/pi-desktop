use crate::i18n::t as tr;
use crate::state::{AppState, Event};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageDecoder, ImageReader, imageops::FilterType};
use rune::{El, FileDialogOptions, Pixels, SurfaceFit, col, icon, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    sync::Arc,
    thread,
};

#[cfg(test)]
#[path = "attachments_tests.rs"]
mod tests;

pub const MAX_IMAGES: usize = 10;
pub const MAX_BYTES: usize = 10 * 1024 * 1024;

pub struct StoredFile {
    pub path: PathBuf,
    root: PathBuf,
}
impl Drop for StoredFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
        let _ = std::fs::remove_dir(&self.root);
    }
}
#[derive(Clone)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub file: Arc<StoredFile>,
    pub thumbnail: Option<Pixels>,
    pub size: (u32, u32),
}
pub struct Viewer {
    pub image: Attachment,
    pub pixels: Option<Pixels>,
    pub error: String,
}
#[derive(Default)]
pub struct Attachments {
    pub items: Vec<Attachment>,
    pub sent: HashMap<String, Attachment>,
    pub pending: usize,
    pub generation: u64,
    pub hovered: bool,
    pub viewer: Option<Viewer>,
}
pub enum AttachmentEvent {
    Added(u64, usize, Vec<Result<Attachment, String>>),
    History(u64, Vec<Attachment>),
    Viewed(String, Result<Pixels, String>),
}
pub fn mime(path: &Path) -> Option<&'static str> {
    match path
        .extension()?
        .to_string_lossy()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => Some("image/png"),
        "jpg" | "jpeg" | "jfif" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}
fn decode(bytes: &[u8]) -> Result<DynamicImage, String> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
    let orientation = decoder
        .orientation()
        .unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut image = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    image.apply_orientation(orientation);
    Ok(image)
}
fn pixels(image: &DynamicImage, width: u32, height: u32) -> Pixels {
    let rgba = image.thumbnail(width, height).to_rgba8();
    let pixels = Pixels::new();
    pixels.set(rgba.width(), rgba.height(), rgba.into_raw());
    pixels
}
pub fn stage(
    mut bytes: Vec<u8>,
    mut mime: String,
    name: String,
    compress: bool,
) -> Result<Attachment, String> {
    if bytes.len() > MAX_BYTES {
        return Err(format!("{name}：每张图片须为 10MB 或更小"));
    }
    let decoded = decode(&bytes).ok();
    let mut size = decoded
        .as_ref()
        .map(|image| (image.width(), image.height()))
        .unwrap_or((240, 240));
    if compress && bytes.len() > 1024 * 1024 && mime != "image/gif" {
        if let Some(image) = &decoded {
            let scale = (1024.0 / image.width().max(image.height()) as f64).min(1.0);
            let width = (image.width() as f64 * scale).round().max(1.0) as u32;
            let height = (image.height() as f64 * scale).round().max(1.0) as u32;
            let mut rgba = image
                .resize_exact(width, height, FilterType::Lanczos3)
                .to_rgba8();
            for pixel in rgba.pixels_mut() {
                let alpha = pixel[3] as u32;
                for index in 0..3 {
                    pixel[index] =
                        ((pixel[index] as u32 * alpha + 255 * (255 - alpha) + 127) / 255) as u8;
                }
                pixel[3] = 255;
            }
            let rgb = DynamicImage::ImageRgba8(rgba).to_rgb8();
            let mut encoded = Vec::new();
            if image::codecs::jpeg::JpegEncoder::new_with_quality(&mut encoded, 85)
                .encode_image(&rgb)
                .is_ok()
                && encoded.len() < bytes.len()
            {
                bytes = encoded;
                mime = "image/jpeg".into();
                size = (width, height);
            }
        }
    }
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|e| e.to_string())?;
    let id = random
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let root = std::env::temp_dir().join(format!("rust-pi-image-{id}"));
    std::fs::create_dir(&root).map_err(|e| e.to_string())?;
    let file = Arc::new(StoredFile {
        path: root.join("image"),
        root,
    });
    let mut out = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&file.path)
        .map_err(|e| e.to_string())?;
    std::io::Write::write_all(&mut out, &bytes).map_err(|e| e.to_string())?;
    let thumbnail = decoded.as_ref().map(|image| pixels(image, 384, 384));
    Ok(Attachment {
        id,
        name,
        mime,
        file,
        thumbnail,
        size,
    })
}
fn from_path(path: &Path) -> Result<Attachment, String> {
    let mime = mime(path).ok_or("请选择图片")?;
    let source = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let metadata = source.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_BYTES as u64 {
        return Err("每张图片须为文件且为 10MB 或更小".into());
    }
    let mut bytes = Vec::new();
    source
        .take((MAX_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    stage(
        bytes,
        mime.into(),
        path.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        true,
    )
}
pub fn prepare_message_images(message: &mut Value, images: &mut Vec<Attachment>) {
    if !message.is_object() {
        return;
    }
    if let Some(blocks) = message["content"].as_array_mut() {
        for block in blocks {
            if block["type"] != "image" {
                continue;
            }
            let data = block["data"]
                .as_str()
                .or_else(|| block["source"]["data"].as_str());
            let mime = block["mimeType"]
                .as_str()
                .or_else(|| block["source"]["media_type"].as_str())
                .unwrap_or("image/png");
            if let Some(data) = data {
                if let Ok(bytes) = STANDARD.decode(data) {
                    if let Ok(image) = stage(bytes, mime.into(), "图片".into(), false) {
                        *block =
                            json!({"type":"image","nativeImage":image.id,"mimeType":image.mime});
                        images.push(image);
                    }
                }
            }
        }
    }
}
pub fn image_ids(message: &Value) -> Vec<&str> {
    let mut ids = message["nativeImages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>();
    ids.extend(
        message["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|block| block["nativeImage"].as_str()),
    );
    ids
}
impl Attachments {
    pub fn clear(&mut self) {
        self.items.clear();
        self.pending = 0;
        self.generation += 1;
        self.hovered = false;
        self.viewer = None;
    }
    pub fn accepted(&mut self, ids: &[String]) {
        for image in &self.items {
            if ids.contains(&image.id) {
                self.sent.insert(image.id.clone(), image.clone());
            }
        }
        self.items.retain(|image| !ids.contains(&image.id));
    }
    pub fn retain_messages(&mut self, messages: &[Value]) {
        let ids = messages
            .iter()
            .flat_map(image_ids)
            .collect::<std::collections::HashSet<_>>();
        self.sent.retain(|id, _| ids.contains(id.as_str()));
    }
}
impl AppState {
    pub fn pick_images(&mut self, tx: &mut rune::Tx) {
        tx.open_files(
            FileDialogOptions {
                title: crate::i18n::translate(&self.preferences.locale, "添加图片"),
                directory: Some(self.cwd.text.clone().into()),
                ..Default::default()
            }
            .filter(
                crate::i18n::translate(&self.preferences.locale, "图片"),
                &[
                    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "svg",
                ],
            ),
            |s: &mut AppState, result, _| match result {
                Ok(Some(paths)) => s.add_image_paths(paths),
                Err(e) => s.notice = e.to_string(),
                _ => {}
            },
        );
    }
    pub fn add_image_paths(&mut self, paths: Vec<PathBuf>) {
        let available = MAX_IMAGES.saturating_sub(self.images.items.len() + self.images.pending);
        let paths = paths
            .into_iter()
            .filter(|p| mime(p).is_some())
            .collect::<Vec<_>>();
        let reserved = available.min(paths.len());
        if reserved == 0 {
            return;
        }
        let Some(emitter) = self.emitter.clone() else {
            return;
        };
        self.images.pending += reserved;
        let generation = self.images.generation;
        thread::spawn(move || {
            let mut images = Vec::new();
            let mut successes = 0;
            for path in paths {
                let image = from_path(&path);
                if image.is_ok() {
                    successes += 1;
                }
                images.push(image);
                if successes == reserved {
                    break;
                }
            }
            emitter.send(Event::Attachment(AttachmentEvent::Added(
                generation, reserved, images,
            )));
        });
    }
    pub fn paste_image(&mut self, content: &rune::ClipboardContent) -> bool {
        if let Some(image) = content.image() {
            if self.images.items.len() + self.images.pending >= MAX_IMAGES {
                return true;
            }
            let Some(emitter) = self.emitter.clone() else {
                return false;
            };
            let bytes = image.png().to_vec();
            self.images.pending += 1;
            let generation = self.images.generation;
            thread::spawn(move || {
                emitter.send(Event::Attachment(AttachmentEvent::Added(
                    generation,
                    1,
                    vec![stage(
                        bytes,
                        "image/png".into(),
                        "粘贴图片.png".into(),
                        true,
                    )],
                )))
            });
            true
        } else if content.files().iter().any(|p| mime(p).is_some()) {
            self.add_image_paths(content.files().to_vec());
            true
        } else {
            false
        }
    }
    pub fn show_image(&mut self, id: &str) {
        let image = self
            .images
            .items
            .iter()
            .find(|i| i.id == id)
            .or_else(|| self.images.sent.get(id))
            .cloned();
        let (Some(image), Some(emitter)) = (image, self.emitter.clone()) else {
            return;
        };
        self.images.viewer = Some(Viewer {
            image: image.clone(),
            pixels: None,
            error: String::new(),
        });
        thread::spawn(move || {
            let result = std::fs::read(&image.file.path)
                .map_err(|e| e.to_string())
                .and_then(|b| decode(&b))
                .map(|image| pixels(&image, 2400, 1600));
            emitter.send(Event::Attachment(AttachmentEvent::Viewed(image.id, result)));
        });
    }
    pub fn attachment_event(&mut self, event: AttachmentEvent) {
        match event {
            AttachmentEvent::Added(generation, reserved, images)
                if generation == self.images.generation =>
            {
                self.images.pending = self.images.pending.saturating_sub(reserved);
                for image in images {
                    match image {
                        Ok(image) if self.images.items.len() < MAX_IMAGES => {
                            self.images.items.push(image)
                        }
                        Err(e) => self.notice = e,
                        _ => {}
                    }
                }
            }
            AttachmentEvent::History(revision, images) if revision == self.revision => {
                for image in images {
                    self.images.sent.insert(image.id.clone(), image);
                }
            }
            AttachmentEvent::Viewed(id, result) => {
                if let Some(viewer) = &mut self.images.viewer {
                    if viewer.image.id == id {
                        match result {
                            Ok(pixels) => viewer.pixels = Some(pixels),
                            Err(e) => viewer.error = e,
                        }
                    }
                }
            }
            _ => {}
        }
    }
}
pub fn thumbnail(image: &Attachment, k: &Kit, size: f32) -> El {
    let mut el = col()
        .size(size, size)
        .radius(6.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_deep)
        .clip_rounded(6.0);
    if let Some(pixels) = &image.thumbnail {
        el = el.pixels_fit(pixels, SurfaceFit::Fill);
    } else {
        el = el
            .center()
            .child(icon(&crate::icons::FILE, 24.0).color(k.c.text_muted));
    }
    el
}
pub fn draft_view(s: &AppState, k: &Kit) -> El {
    let mut strip = row().w_full().gap(6.0).flex_wrap();
    for (index, image) in s.images.items.iter().enumerate() {
        strip = strip.child(
            col()
                .size(56.0, 56.0)
                .child(
                    thumbnail(image, k, 56.0)
                        .label(&image.name)
                        .key(format!("draft-image-{index}")),
                )
                .child(
                    row()
                        .absolute(44.0, -4.0)
                        .size(16.0, 16.0)
                        .radius(8.0)
                        .fill(k.c.bg_deep)
                        .border(1.0, k.c.border_weak)
                        .center()
                        .role("button")
                        .label(tr("移除图片"))
                        .hit()
                        .on_press(move |s: &mut AppState| {
                            if index < s.images.items.len() {
                                s.images.items.remove(index);
                            }
                        })
                        .child(icon(&crate::icons::CLOSE, 8.0).color(k.c.text_muted))
                        .key(format!("remove-image-{index}")),
                ),
        );
    }
    if s.images.pending > 0 {
        strip = strip.child(
            text(tr("正在读取图片…"))
                .font(k.ty.small)
                .color(k.c.text_muted),
        );
    }
    strip
}
pub fn viewer(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let Some(viewer) = &s.images.viewer else {
        return;
    };
    let scale = ((s.workspace.viewport[0] - 32.0) / viewer.image.size.0.max(1) as f32)
        .min((s.workspace.viewport[1] - 32.0) / viewer.image.size.1.max(1) as f32)
        .min(1.0)
        .max(0.01);
    let body = if let Some(pixels) = &viewer.pixels {
        col()
            .size(
                viewer.image.size.0 as f32 * scale,
                viewer.image.size.1 as f32 * scale,
            )
            .radius(8.0)
            .clip_rounded(8.0)
            .pixels_fit(pixels, SurfaceFit::Fit)
            .hit()
            .on_press(|_: &mut AppState| {})
            .key("image-preview")
    } else {
        text(tr(if viewer.error.is_empty() {
            "正在读取图片…"
        } else {
            &viewer.error
        }))
        .font(k.ty.ui)
        .color(k.c.text_muted)
        .wrap()
    };
    layers.push(
        col()
            .key("image-viewer")
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .center()
            .role("dialog")
            .label(tr("查看图片"))
            .modal(true, |s: &mut AppState| s.images.viewer = None)
            .child(
                col()
                    .absolute(0.0, 0.0)
                    .w_full()
                    .h_full()
                    .fill(rune::color::hex("#000000").unwrap().alpha(0.72))
                    .hit()
                    .on_press(|s: &mut AppState| s.images.viewer = None),
            )
            .child(body)
            .child(
                row()
                    .absolute(s.workspace.viewport[0] - 48.0, 12.0)
                    .size(36.0, 36.0)
                    .radius(6.0)
                    .fill(k.c.bg_deep)
                    .border(1.0, k.c.border_weak)
                    .hover_fill(k.c.hover)
                    .center()
                    .role("button")
                    .label(tr("关闭图片"))
                    .focusable(true)
                    .hit()
                    .on_press(|s: &mut AppState| s.images.viewer = None)
                    .child(icon(&crate::icons::CLOSE, 16.0).color(k.c.text_muted))
                    .key("close-image-preview"),
            ),
    );
}
