use rune::{El, icon};
use rune_kit::Kit;
mod resource {
    include!("../resources/file-icons.rs");
}
pub fn view(name: &str, size: f32, k: &Kit) -> El {
    icon(resource::get(name, k.dark), size).color(k.c.text_muted)
}
#[cfg(test)]
mod tests {
    #[test]
    fn original_svg_masks_are_preserved() {
        let light = super::resource::get("typescript", false);
        let dark = super::resource::get("typescript", true);
        assert!(light.body.contains("#1e66f5"));
        assert_ne!(light.body, dark.body);
        assert_eq!(light.view, 16.0);
        assert!(std::ptr::eq(
            super::resource::get("missing", false),
            super::resource::get("_file", false)
        ));
    }
}
