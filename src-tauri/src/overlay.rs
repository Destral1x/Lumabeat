use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

// One transparent, click-through window per monitor: overlay-0, overlay-1, ...
pub fn create_all(app: &AppHandle) -> tauri::Result<()> {
    let monitors = app.available_monitors()?;
    for (i, m) in monitors.iter().enumerate() {
        let label = format!("overlay-{i}");
        if app.get_webview_window(&label).is_some() {
            continue;
        }
        let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
            .title("lumabeat overlay")
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(false)
            .focused(false)
            .build()?;
        let _ = win.set_position(*m.position());
        let _ = win.set_size(*m.size());
        let _ = win.set_ignore_cursor_events(true);
    }
    Ok(())
}

pub fn set_visible(app: &AppHandle, visible: bool) {
    for (label, w) in app.webview_windows() {
        if label.starts_with("overlay-") {
            if visible {
                let _ = w.show();
                let _ = w.set_ignore_cursor_events(true);
            } else {
                let _ = w.hide();
            }
        }
    }
}

pub fn is_visible(app: &AppHandle) -> bool {
    app.webview_windows()
        .iter()
        .filter(|(label, _)| label.starts_with("overlay-"))
        .any(|(_, w)| w.is_visible().unwrap_or(true))
}
