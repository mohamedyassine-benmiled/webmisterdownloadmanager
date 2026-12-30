//! Fork-owned Web source collection. Keep remote.rs's translation hook one line long.
pub(crate) fn page_sources() -> std::collections::BTreeSet<String> {
    let html = include_str!("../../../../remote/web/index.html");
    let scripts = [
        include_str!("../../../../remote/web/app.js"),
        include_str!("../../../../remote/web/core.js"),
        include_str!("../../../../remote/web/api.js"),
        include_str!("../../../../remote/web/overlays.js"),
        include_str!("../../../../remote/web/list.js"),
        include_str!("../../../../remote/web/window.js"),
        include_str!("../../../../remote/web/add.js"),
        include_str!("../../../../remote/web/settings.js"),
    ];
    let mut sources = std::collections::BTreeSet::new();
    for attr in [
        "data-t=\"",
        "data-ta=\"",
        "data-tp=\"",
        "data-t-placeholder=\"",
        "data-t-label=\"",
        "data-t-title=\"",
    ] {
        for part in html.split(attr).skip(1) {
            sources.insert(part.split('"').next().unwrap_or_default().to_owned());
        }
    }
    for js in scripts {
        for call in ["T('", "F('"] {
            for part in js.split(call).skip(1) {
                sources.insert(part.split('\'').next().unwrap_or_default().to_owned());
            }
        }
    }
    for field in super::specs() {
        for key in ["label", "section"] {
            if let Some(text) = field[key].as_str() {
                sources.insert(text.to_owned());
            }
        }
    }
    sources
}
