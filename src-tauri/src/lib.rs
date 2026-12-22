mod audio;
mod dock;
#[cfg(windows)]
mod hotkey;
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

#[tauri::command]
fn dock_config(enabled: bool, delay_sec: f64) {
    dock::configure(enabled, (delay_sec * 1000.0) as u64);
}

// Registers a global hotkey. action is "player" (default) or "settings". Empty combo = off.
#[tauri::command]
fn set_hotkey(app: AppHandle, combo: String, action: Option<String>) -> Result<(), String> {
    #[cfg(windows)]
    {
        hotkey::set(&app, action.as_deref().unwrap_or("player"), &combo)
    }
    #[cfg(not(windows))]
    {
        let _ = (&app, &combo, &action);
        Ok(())
    }
}

// Called when a registered hotkey is pressed
#[cfg(windows)]
pub(crate) fn on_hotkey(app: &AppHandle, action: &str) {
    match action {
        "settings" => tray::show_window(app, "settings"),
        _ => {
            // a docked player slides out, otherwise show or hide it
            let visible = app
                .get_webview_window("player")
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false);
            if visible && dock::is_docked() {
                dock::wake();
            } else {
                tray::toggle_window(app, "player");
            }
        }
    }
}

// Starts the NSIS uninstaller that sits next to the installed lumabeat.exe
#[tauri::command]
fn uninstall(app: AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let uninstaller = exe
        .parent()
        .map(|dir| dir.join("uninstall.exe"))
        .filter(|path| path.exists())
        .ok_or_else(|| "uninstall.exe not found. It exists only in an installed build.".to_string())?;
    std::process::Command::new(uninstaller)
        .spawn()
        .map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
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
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(hotkey::plugin());

    builder
        .manage(ControlTx(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            media_control,
            app_command,
            monitor_count,
            dock_config,
            set_hotkey,
            uninstall
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            #[cfg(windows)]
            {
                use tauri_plugin_autostart::MacosLauncher;
                handle.plugin(tauri_plugin_autostart::init(
                    MacosLauncher::LaunchAgent,
                    None,
                ))?;
                handle.plugin(tauri_plugin_updater::Builder::new().build())?;
                handle.plugin(tauri_plugin_process::init())?;
            }
            overlay::create_all(&handle)?;
            tray::init(&handle)?;
            place_player(&handle);
            hide_on_close(&handle, "settings");
            hide_on_close(&handle, "player");
            dock::start(handle.clone());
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
