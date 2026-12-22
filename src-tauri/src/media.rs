use crate::lyrics;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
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
    key: String,
    active: bool,
    playing: bool,
    title: String,
    artist: String,
    album: String,
    app: String,
    duration: f64,
    cover: Option<String>,
}

#[derive(Clone, Serialize)]
struct PlaybackPayload {
    pos: f64,
    duration: f64,
    playing: bool,
}

#[derive(Default)]
struct Cache {
    key: String,
    cover: Option<String>,
    tries: u32,
    polls: u32,
    lyrics_key: String,
}

fn now_filetime() -> i64 {
    let d = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    (d.as_secs() as i64 + 11_644_473_600) * 10_000_000 + (d.subsec_nanos() / 100) as i64
}

// (position in seconds, duration in seconds)
fn timeline(session: &Session, playing: bool) -> (f64, f64) {
    match session.GetTimelineProperties() {
        Ok(t) => {
            let start = t.StartTime().map(|d| d.Duration).unwrap_or(0);
            let end = t.EndTime().map(|d| d.Duration).unwrap_or(0);
            let pos = t.Position().map(|d| d.Duration).unwrap_or(0);
            let updated = t.LastUpdatedTime().map(|d| d.UniversalTime).unwrap_or(0);

            let mut p = (pos - start) as f64 / 1e7;
            if playing && updated > 0 {
                let elapsed = (now_filetime() - updated) as f64 / 1e7;
                if elapsed > 0.0 && elapsed < 3600.0 {
                    p += elapsed;
                }
            }
            let dur = ((end - start) as f64 / 1e7).max(0.0);
            if dur > 0.0 {
                p = p.min(dur);
            }
            (p.max(0.0), dur.round())
        }
        Err(_) => (0.0, 0.0),
    }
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

fn snapshot(session: &Session, cache: &mut Cache) -> (TrackPayload, f64) {
    let playing = session
        .GetPlaybackInfo()
        .and_then(|i| i.PlaybackStatus())
        .map(|s| s == Status::Playing)
        .unwrap_or(false);
    let app = session
        .SourceAppUserModelId()
        .map(|h| h.to_string())
        .unwrap_or_default();
    let (pos, duration) = timeline(session, playing);

    let props = match session.TryGetMediaPropertiesAsync().and_then(|op| op.join()) {
        Ok(p) => p,
        Err(_) => {
            return (
                TrackPayload {
                    active: true,
                    playing,
                    app,
                    duration,
                    ..Default::default()
                },
                pos,
            )
        }
    };

    let title = props.Title().map(|h| h.to_string()).unwrap_or_default();
    let artist = props.Artist().map(|h| h.to_string()).unwrap_or_default();
    let album = props.AlbumTitle().map(|h| h.to_string()).unwrap_or_default();
    let key = format!("{artist}|{title}|{album}");

    let cache_key = format!("{app}|{key}");
    if cache_key != cache.key {
        cache.key = cache_key;
        cache.cover = None;
        cache.tries = 0;
        cache.polls = 0;
    }
    cache.polls += 1;
    // Some players publish the cover a moment after the title, so retry a few times
    if cache.cover.is_none() && cache.tries < 8 {
        cache.cover = read_cover(&props);
        cache.tries += 1;
    }

    (
        TrackPayload {
            key,
            active: true,
            playing,
            title,
            artist,
            album,
            app,
            duration,
            cover: cache.cover.clone(),
        },
        pos,
    )
}

fn control(session: &Session, cmd: &str) {
    match cmd {
        "toggle" => {
            let _ = session.TryTogglePlayPauseAsync().and_then(|op| op.join());
        }
        "next" => {
            let _ = session.TrySkipNextAsync().and_then(|op| op.join());
        }
        "prev" => {
            let _ = session.TrySkipPreviousAsync().and_then(|op| op.join());
        }
        c if c.starts_with("seek:") => {
            if let Ok(secs) = c[5..].parse::<f64>() {
                let ticks = (secs * 1e7) as i64;
                let _ = session
                    .TryChangePlaybackPositionAsync(ticks)
                    .and_then(|op| op.join());
            }
        }
        _ => {}
    }
}

// Starts the SMTC polling thread and returns the channel used to send controls to it
pub fn start(app: AppHandle) -> Sender<String> {
    let (tx, rx) = mpsc::channel::<String>();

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
            let session = manager.GetCurrentSession().ok();

            while let Ok(cmd) = rx.try_recv() {
                if let Some(s) = session.as_ref() {
                    control(s, &cmd);
                }
            }

            let (next, pos) = match session.as_ref() {
                Some(s) => snapshot(s, &mut cache),
                None => {
                    cache = Cache::default();
                    (TrackPayload::default(), 0.0)
                }
            };

            let _ = app.emit(
                "playback-position",
                PlaybackPayload {
                    pos,
                    duration: next.duration,
                    playing: next.playing,
                },
            );

            // Ask LRCLIB once per track, when the duration is known (or after a few polls)
            let lyrics_key = format!("{}|{}", next.app, next.key);
            if next.active
                && !next.title.is_empty()
                && cache.lyrics_key != lyrics_key
                && (next.duration > 0.0 || cache.polls >= 4)
            {
                cache.lyrics_key = lyrics_key;
                lyrics::request(
                    app.clone(),
                    next.key.clone(),
                    next.artist.clone(),
                    next.title.clone(),
                    next.album.clone(),
                    next.duration,
                );
            }

            if next != last {
                let state = if next.playing {
                    "playing"
                } else if next.active {
                    "paused"
                } else {
                    "no session"
                };
                println!(
                    "[lumabeat] {state}: {} - {} ({}) cover: {}",
                    next.artist,
                    next.title,
                    next.app,
                    next.cover.is_some()
                );
            }

            // Emit on change, and re-emit every 5s so a freshly opened window catches up
            let stale = last_emit.map_or(true, |t| t.elapsed() > Duration::from_secs(5));
            if next != last || stale {
                let _ = app.emit("track-changed", next.clone());
                if stale {
                    lyrics::resend(&app, &next.key);
                }
                last_emit = Some(Instant::now());
                last = next;
            }

            thread::sleep(Duration::from_millis(500));
        }
    });

    tx
}
