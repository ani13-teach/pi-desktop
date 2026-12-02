use rune::{El, row, text};
use rune_kit::Kit;
mod resource {
    include!("../resources/provider-icons.rs");
}
pub fn view(id: &str, size: f32, k: &Kit) -> El {
    if let Some(icon) = resource::get(id) {
        return rune::icon(icon, size).color(k.c.text_accent);
    }
    let initials = id
        .split(['-', '_'])
        .filter(|part| !part.is_empty())
        .take(2)
        .filter_map(|part| part.chars().next())
        .collect::<String>()
        .to_uppercase();
    row()
        .w(size)
        .h(size)
        .center()
        .radius(4.0)
        .border(1.0, k.c.border_weak)
        .child(
            text(if initials.is_empty() { "?" } else { &initials })
                .font(rune::TextStyle::new((size * 0.42).floor().max(8.0), 700.0))
                .color(k.c.text_muted),
        )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn registry_keeps_aliases_and_original_svg_bodies() {
        assert!(std::ptr::eq(
            resource::get("openai").unwrap(),
            resource::get("openai-codex").unwrap()
        ));
        assert!(resource::get("google").unwrap().body.contains("#4285F4"));
        assert!(resource::get("missing").is_none());
    }
}
