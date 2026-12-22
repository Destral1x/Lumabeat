use serde::Serialize;
use std::thread;
use std::time::Duration;
use tauri::{Emitter, Manager};

#[derive(Clone, Serialize)]
struct AudioPayload {
    level: f32,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_ignore_cursor_events(true);
            }

            let handle = app.handle().clone();
            thread::spawn(move || {
                // Stage 1 demo pulse — will be replaced by WASAPI loopback + FFT in Stage 2
                let mut t: f32 = 0.0;
                loop {
                    let level = (t.sin() * 0.5 + 0.5) * 0.8 + 0.1;
                    let _ = handle.emit("audio-level", AudioPayload { level });
                    t += 0.12;
                    thread::sleep(Duration::from_millis(33));
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running lumabeat");
}
