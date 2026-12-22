mod audio;
mod lyrics;
#[cfg(windows)]
mod media;
mod overlay;
mod tray;

use std::sync::mpsc::Sender;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, PhysicalPosition, WindowEvent};

pub struct ControlTx(pub Mutex<Option<Sender<String>>>);

// actions: "toggle", "next", "prev", "seek:<seconds>"
#[tauri::command]
fn media_control(action: String, state: tauri::State<ControlTx>) {
    if let Ok(guard) = state.0.lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.send(action);
        }
    }
}

#[tauri::command]
fn app_command(app: AppHandle, cmd: String) {
    match cmd.as_str() {
        "toggle-light" => {
            let visible = !overlay::is_visible(&app);
            overlay::set_visible(&app, visible);
        }
        "toggle-player" => tray::toggle_window(&app, "player"),
        "open-settings" => tray::show_window(&app, "settings"),
        "quit" => app.exit(0),
        _ => {}
    }
}

#[tauri::command]
fn monitor_count(app: AppHandle) -> usize {
    app.available_monitors().map(|m| m.len()).unwrap_or(1)
}

fn place_player(app: &AppHandle) {
    if let (Some(w), Ok(Some(m))) = (app.get_webview_window("player"), app.primary_monitor()) {
        if let Ok(size) = w.outer_size() {
            let p = m.position();
            let s = m.size();
            let x = p.x + s.width as i32 - size.width as i32 - 24;
            let y = p.y + s.height as i32 - size.height as i32 - 72;
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
    }
}

fn hide_on_close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let w2 = w.clone();
        w.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = w2.hide();
            }
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ControlTx(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            media_control,
            app_command,
            monitor_count
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            overlay::create_all(&handle)?;
            tray::init(&handle)?;
            place_player(&handle);
            hide_on_close(&handle, "settings");
            hide_on_close(&handle, "player");
            audio::start(handle.clone());
            #[cfg(windows)]
            {
                let tx = media::start(handle.clone());
                if let Ok(mut guard) = app.state::<ControlTx>().0.lock() {
                    *guard = Some(tx);
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running lumabeat");
}
