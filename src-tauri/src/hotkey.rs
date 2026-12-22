use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static CURRENT: Mutex<Option<Shortcut>> = Mutex::new(None);

pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if !matches!(event.state(), ShortcutState::Pressed) {
                return;
            }
            let ours = CURRENT
                .lock()
                .ok()
                .and_then(|g| g.as_ref().map(|s| s == shortcut))
                .unwrap_or(false);
            if ours {
                crate::on_hotkey(app);
            }
        })
        .build()
}

// Replaces the registered shortcut. An empty string switches the hotkey off.
// If the new one cannot be registered the old one stays active.
pub fn set(app: &AppHandle, combo: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let mut cur = CURRENT.lock().map_err(|e| e.to_string())?;
    let combo = combo.trim();

    let next: Option<Shortcut> = if combo.is_empty() {
        None
    } else {
        Some(
            combo
                .parse::<Shortcut>()
                .map_err(|e| format!("Invalid shortcut: {e}"))?,
        )
    };

    if let Some(old) = cur.clone() {
        let _ = gs.unregister(old);
    }
    if let Some(sc) = next.clone() {
        if let Err(e) = gs.register(sc) {
            if let Some(old) = cur.clone() {
                let _ = gs.register(old);
            }
            return Err(format!("Cannot register {combo}: {e}"));
        }
    }
    *cur = next;
    Ok(())
}
