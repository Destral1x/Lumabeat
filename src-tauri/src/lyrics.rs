use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize, Default)]
pub struct Line {
    pub t: f64,
    pub text: String,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LyricsPayload {
    pub key: String,
    pub loading: bool,
    pub found: bool,
    pub instrumental: bool,
    pub synced: Vec<Line>,
    pub plain: String,
}

fn cache() -> &'static Mutex<HashMap<String, LyricsPayload>> {
    static CACHE: OnceLock<Mutex<HashMap<String, LyricsPayload>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cached(key: &str) -> Option<LyricsPayload> {
    cache().lock().ok().and_then(|c| c.get(key).cloned())
}

// Re-send the cached lyrics so a window opened later catches up
pub fn resend(app: &AppHandle, key: &str) {
    if let Some(p) = cached(key) {
        let _ = app.emit("lyrics", p);
    }
}

fn parse_ts(tag: &str) -> Option<f64> {
    let (m, s) = tag.split_once(':')?;
    let m: f64 = m.parse().ok()?;
    let s: f64 = s.parse().ok()?;
    Some(m * 60.0 + s)
}

fn parse_lrc(text: &str) -> Vec<Line> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut times = Vec::new();
        while rest.starts_with('[') {
            match rest.find(']') {
                Some(end) => {
                    if let Some(t) = parse_ts(&rest[1..end]) {
                        times.push(t);
                    }
                    rest = &rest[end + 1..];
                }
                None => break,
            }
        }
        let line = rest.trim().to_string();
        for t in times {
            out.push(Line {
                t,
                text: line.clone(),
            });
        }
    }
    out.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap_or(std::cmp::Ordering::Equal));
    out
}

fn get_json(url: &str, params: &[(&str, &str)]) -> Option<Value> {
    let mut req = ureq::get(url)
        .set(
            "User-Agent",
            "lumabeat/0.2 (https://github.com/Destral1x/lumabeat)",
        )
        .timeout(Duration::from_secs(8));
    for (k, v) in params {
        req = req.query(k, v);
    }
    req.call().ok()?.into_json::<Value>().ok()
}

fn clean_title(title: &str) -> String {
    let mut t = title;
    for sep in [" (", " [", " - "] {
        if let Some(i) = t.find(sep) {
            t = &t[..i];
        }
    }
    t.trim().to_string()
}

fn search(artist: &str, title: &str, duration: f64) -> Option<Value> {
    let q = format!("{artist} {title}");
    let v = get_json("https://lrclib.net/api/search", &[("q", q.as_str())])?;
    let arr = v.as_array()?;
    let mut best: Option<&Value> = None;
    for item in arr {
        let has_synced = item
            .get("syncedLyrics")
            .and_then(|s| s.as_str())
            .map_or(false, |s| !s.is_empty());
        if !has_synced {
            continue;
        }
        let d = item.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0);
        if duration <= 0.0 || (d - duration).abs() <= 5.0 {
            best = Some(item);
            break;
        }
    }
    best.cloned().or_else(|| arr.first().cloned())
}

fn to_payload(v: &Value) -> LyricsPayload {
    let synced_text = v.get("syncedLyrics").and_then(|s| s.as_str()).unwrap_or("");
    let plain = v
        .get("plainLyrics")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let instrumental = v
        .get("instrumental")
        .and_then(|b| b.as_bool())
        .unwrap_or(false);
    let synced = parse_lrc(synced_text);
    LyricsPayload {
        key: String::new(),
        loading: false,
        found: !synced.is_empty() || !plain.is_empty() || instrumental,
        instrumental,
        synced,
        plain,
    }
}

fn fetch(artist: &str, title: &str, album: &str, duration: f64) -> LyricsPayload {
    let dur = duration.round() as i64;
    let dur_s = dur.to_string();
    let mut params: Vec<(&str, &str)> = vec![("artist_name", artist), ("track_name", title)];
    if !album.is_empty() {
        params.push(("album_name", album));
    }
    if dur > 0 {
        params.push(("duration", dur_s.as_str()));
    }

    let cleaned = clean_title(title);
    let record = get_json("https://lrclib.net/api/get", &params)
        .filter(|v| v.is_object())
        .or_else(|| search(artist, title, duration))
        .or_else(|| {
            if cleaned != title {
                search(artist, &cleaned, duration)
            } else {
                None
            }
        });

    match record {
        Some(v) => to_payload(&v),
        None => LyricsPayload::default(),
    }
}

pub fn request(
    app: AppHandle,
    key: String,
    artist: String,
    title: String,
    album: String,
    duration: f64,
) {
    if let Some(p) = cached(&key) {
        let _ = app.emit("lyrics", p);
        return;
    }
    let _ = app.emit(
        "lyrics",
        LyricsPayload {
            key: key.clone(),
            loading: true,
            ..Default::default()
        },
    );
    thread::spawn(move || {
        let mut payload = fetch(&artist, &title, &album, duration);
        payload.key = key.clone();
        if let Ok(mut c) = cache().lock() {
            c.insert(key, payload.clone());
        }
        println!(
            "[lumabeat] lyrics for {artist} - {title}: found={}, synced lines={}",
            payload.found,
            payload.synced.len()
        );
        let _ = app.emit("lyrics", payload);
    });
}
