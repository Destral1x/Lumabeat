use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

static ENABLED: AtomicBool = AtomicBool::new(true);
static DELAY_MS: AtomicU64 = AtomicU64::new(12_000);
static DOCKED: AtomicBool = AtomicBool::new(false);
static WAKE: AtomicBool = AtomicBool::new(false);

// how much of the player stays visible at the screen edge (css px)
const STRIP_CSS_PX: f64 = 14.0;
const SLIDE_MS: u64 = 420;

pub fn configure(enabled: bool, delay_ms: u64) {
    ENABLED.store(enabled, Ordering::Relaxed);
    DELAY_MS.store(delay_ms.clamp(3_000, 120_000), Ordering::Relaxed);
}

pub fn is_docked() -> bool {
    DOCKED.load(Ordering::Relaxed)
}

// asks the docked player to slide back out (used by the hotkey)
pub fn wake() {
    WAKE.store(true, Ordering::Relaxed);
}

struct Rect {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl Rect {
    fn contains(&self, px: f64, py: f64) -> bool {
        px >= self.x as f64
            && px < (self.x + self.w) as f64
            && py >= self.y as f64
            && py < (self.y + self.h) as f64
    }

    fn intersects(&self, o: &Rect) -> bool {
        self.x < o.x + o.w && o.x < self.x + self.w && self.y < o.y + o.h && o.y < self.y + self.h
    }
}

fn monitor_rect(m: &Monitor) -> Rect {
    let p = m.position();
    let s = m.size();
    Rect {
        x: p.x,
        y: p.y,
        w: s.width as i32,
        h: s.height as i32,
    }
}

// Picks the nearest free edge (left, right or top). The bottom edge is skipped
// because the taskbar covers it. Edges shared with another monitor are skipped,
// otherwise the hidden part of the window would show up on that monitor.
fn dock_target(
    win: &WebviewWindow,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
) -> Option<(PhysicalPosition<i32>, &'static str)> {
    let monitors = win.available_monitors().ok()?;
    let rects: Vec<Rect> = monitors.iter().map(monitor_rect).collect();
    let (w, h) = (size.width as i32, size.height as i32);
    let cx = (pos.x + w / 2) as f64;
    let cy = (pos.y + h / 2) as f64;
    let cur = rects.iter().position(|r| r.contains(cx, cy)).unwrap_or(0);
    let m = rects.get(cur)?;

    let strip = (STRIP_CSS_PX * win.scale_factor().unwrap_or(1.0)).round() as i32;
    let (l, t, r) = (m.x, m.y, m.x + m.w);
    let y = pos.y.clamp(t, (t + m.h - h).max(t));
    let x = pos.x.clamp(l, (r - w).max(l));

    let mut cands = [
        ("left", (pos.x - l).abs(), PhysicalPosition::new(l - w + strip, y)),
        ("right", (r - (pos.x + w)).abs(), PhysicalPosition::new(r - strip, y)),
        ("top", (pos.y - t).abs(), PhysicalPosition::new(x, t - h + strip)),
    ];
    cands.sort_by_key(|c| c.1);

    for (edge, _, target) in cands {
        let hidden = Rect {
            x: target.x,
            y: target.y,
            w,
            h,
        };
        let clash = rects.iter().enumerate().any(|(i, rc)| i != cur && rc.intersects(&hidden));
        if !clash {
            return Some((target, edge));
        }
    }
    None
}

fn slide(win: &WebviewWindow, from: PhysicalPosition<i32>, to: PhysicalPosition<i32>) {
    let start = Instant::now();
    loop {
        let t = (start.elapsed().as_millis() as f64 / SLIDE_MS as f64).min(1.0);
        let e = 1.0 - (1.0 - t).powi(3);
        let x = from.x as f64 + (to.x - from.x) as f64 * e;
        let y = from.y as f64 + (to.y - from.y) as f64 * e;
        let _ = win.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
        if t >= 1.0 {
            break;
        }
        thread::sleep(Duration::from_millis(8));
    }
}

fn emit_state(win: &WebviewWindow, docked: bool, edge: &str) {
    let _ = win.emit("dock-state", serde_json::json!({ "docked": docked, "edge": edge }));
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let mut docked = false;
        let mut edge: &'static str = "right";
        let mut home = PhysicalPosition::new(0, 0);
        let mut last_active = Instant::now();

        loop {
            thread::sleep(Duration::from_millis(60));
            let Some(win) = app.get_webview_window("player") else {
                continue;
            };
            let (Ok(pos), Ok(size), Ok(cursor)) =
                (win.outer_position(), win.outer_size(), win.cursor_position())
            else {
                continue;
            };
            let rect = Rect {
                x: pos.x,
                y: pos.y,
                w: size.width as i32,
                h: size.height as i32,
            };
            let inside = rect.contains(cursor.x, cursor.y);
            let visible = win.is_visible().unwrap_or(false);

            DOCKED.store(docked, Ordering::Relaxed);
            if !docked {
                WAKE.store(false, Ordering::Relaxed);
            }

            if !ENABLED.load(Ordering::Relaxed) || !visible {
                if docked {
                    if visible {
                        slide(&win, pos, home);
                    } else {
                        let _ = win.set_position(home);
                    }
                    docked = false;
                    emit_state(&win, false, edge);
                }
                last_active = Instant::now();
                continue;
            }

            if docked {
                if inside || WAKE.swap(false, Ordering::Relaxed) {
                    emit_state(&win, false, edge);
                    slide(&win, pos, home);
                    docked = false;
                    last_active = Instant::now();
                }
            } else if inside {
                last_active = Instant::now();
            } else if last_active.elapsed() >= Duration::from_millis(DELAY_MS.load(Ordering::Relaxed)) {
                match dock_target(&win, pos, size) {
                    Some((target, e)) => {
                        let hidden = Rect {
                            x: target.x,
                            y: target.y,
                            w: rect.w,
                            h: rect.h,
                        };
                        if hidden.contains(cursor.x, cursor.y) {
                            last_active = Instant::now();
                            continue;
                        }
                        home = pos;
                        edge = e;
                        emit_state(&win, true, edge);
                        slide(&win, pos, target);
                        docked = true;
                    }
                    None => last_active = Instant::now(),
                }
            }
        }
    });
}
