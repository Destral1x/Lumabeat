use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Props,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

#[derive(Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
struct TrackPayload {
    active: bool,
    playing: bool,
    title: String,
    artist: String,
    album: String,
    app: String,
    cover: Option<String>,
}

#[derive(Default)]
struct Cache {
    key: String,
    cover: Option<String>,
    tries: u32,
}

fn read_cover(props: &Props) -> Option<String> {
    let thumb = props.Thumbnail().ok()?;
    let stream = thumb.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 8 * 1024 * 1024 {
        return None;
    }
    let mime = stream
        .ContentType()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let mime = if mime.is_empty() {
        "image/jpeg".to_string()
    } else {
        mime
    };
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    Some(format!("data:{};base64,{}", mime, STANDARD.encode(buf)))
}

fn snapshot(session: &Session, cache: &mut Cache) -> TrackPayload {
    let playing = session
        .GetPlaybackInfo()
        .and_then(|i| i.PlaybackStatus())
        .map(|s| s == Status::Playing)
        .unwrap_or(false);
    let app = session
        .SourceAppUserModelId()
        .map(|h| h.to_string())
        .unwrap_or_default();

    let props = match session.TryGetMediaPropertiesAsync().and_then(|op| op.join()) {
        Ok(p) => p,
        Err(_) => {
            return TrackPayload {
                active: true,
                playing,
                app,
                ..Default::default()
            }
        }
    };

    let title = props.Title().map(|h| h.to_string()).unwrap_or_default();
    let artist = props.Artist().map(|h| h.to_string()).unwrap_or_default();
    let album = props.AlbumTitle().map(|h| h.to_string()).unwrap_or_default();

    let key = format!("{app}|{title}|{artist}|{album}");
    if key != cache.key {
        cache.key = key;
        cache.cover = None;
        cache.tries = 0;
    }
    // Some players publish the cover a moment after the title, so retry a few times
    if cache.cover.is_none() && cache.tries < 6 {
        cache.cover = read_cover(&props);
        cache.tries += 1;
    }

    TrackPayload {
        active: true,
        playing,
        title,
        artist,
        album,
        app,
        cover: cache.cover.clone(),
    }
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }

        let manager = loop {
            match Manager::RequestAsync().and_then(|op| op.join()) {
                Ok(m) => break m,
                Err(e) => {
                    eprintln!("[lumabeat] SMTC manager error: {e}");
                    thread::sleep(Duration::from_secs(3));
                }
            }
        };
        println!("[lumabeat] SMTC connected");

        let mut cache = Cache::default();
        let mut last = TrackPayload::default();
        let mut last_emit: Option<Instant> = None;

        loop {
            let next = match manager.GetCurrentSession() {
                Ok(s) => snapshot(&s, &mut cache),
                Err(_) => {
                    cache = Cache::default();
                    TrackPayload::default()
                }
            };

            // Emit on change, and re-emit every 5s so a freshly loaded webview catches up
            let stale = last_emit.map_or(true, |t| t.elapsed() > Duration::from_secs(5));
            if next != last || stale {
                let _ = app.emit("track-changed", next.clone());
                last_emit = Some(Instant::now());
                last = next;
            }

            thread::sleep(Duration::from_millis(800));
        }
    });
}
