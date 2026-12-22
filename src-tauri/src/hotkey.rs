use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

// action name ("player", "settings") and the shortcut registered for it
static CURRENT: Mutex<Vec<(String, Shortcut)>> = Mutex::new(Vec::new());

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if !matches!(event.state(), ShortcutState::Pressed) {
                return;
            }
            let action = CURRENT.lock().ok().and_then(|g| {
                g.iter()
                    .find(|(_, s)| s == shortcut)
                    .map(|(a, _)| a.clone())
            });
            if let Some(a) = action {
                crate::on_hotkey(app, &a);
            }
        })
        .build()
}

// Replaces the shortcut of one action. An empty string switches it off.
// If the new one cannot be registered the old one stays active.
pub fn set(app: &AppHandle, action: &str, combo: &str) -> Result<(), String> {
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

    if let Some(sc) = &next {
        if cur.iter().any(|(a, s)| a.as_str() != action && s == sc) {
            return Err("This shortcut is already used for another lumabeat action".to_string());
        }
    }

    let old = cur
        .iter()
        .find(|(a, _)| a.as_str() == action)
        .map(|(_, s)| s.clone());
    if let Some(o) = old.clone() {
        let _ = gs.unregister(o);
    }
    if let Some(sc) = next.clone() {
        if let Err(e) = gs.register(sc) {
            if let Some(o) = old {
                let _ = gs.register(o);
            }
            return Err(format!("Cannot register {combo}: {e}"));
        }
    }

    cur.retain(|(a, _)| a.as_str() != action);
    if let Some(sc) = next {
        cur.push((action.to_string(), sc));
    }
    Ok(())
}
