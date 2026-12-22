use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::SampleFormat;
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use serde::Serialize;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const FFT_SIZE: usize = 2048;
const HOP: usize = 1024;
const BANDS: usize = 32;

#[derive(Clone, Serialize)]
struct AudioPayload {
    level: f32,
    bass: f32,
    mid: f32,
    treble: f32,
    beat: bool,
    bands: Vec<f32>,
}

struct Analyzer {
    app: AppHandle,
    channels: usize,
    sample_rate: f32,
    buf: Vec<f32>,
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    peaks: [f32; 3],
    band_peak: f32,
    bass_avg: f32,
    last_beat: Instant,
}

impl Analyzer {
    fn new(app: AppHandle, channels: usize, sample_rate: f32) -> Self {
        let fft = FftPlanner::<f32>::new().plan_fft_forward(FFT_SIZE);
        let window = (0..FFT_SIZE)
            .map(|i| {
                0.5 - 0.5
                    * (2.0 * std::f32::consts::PI * i as f32 / (FFT_SIZE as f32 - 1.0)).cos()
            })
            .collect();
        Self {
            app,
            channels: channels.max(1),
            sample_rate,
            buf: Vec::with_capacity(FFT_SIZE * 2),
            fft,
            window,
            peaks: [1e-3; 3],
            band_peak: 1e-3,
            bass_avg: 0.0,
            last_beat: Instant::now(),
        }
    }

    fn push(&mut self, data: &[f32]) {
        for frame in data.chunks(self.channels) {
            let sum: f32 = frame.iter().sum();
            self.buf.push(sum / frame.len() as f32);
        }
        while self.buf.len() >= FFT_SIZE {
            self.analyze();
            self.buf.drain(..HOP);
        }
    }

    fn analyze(&mut self) {
        let mut spec: Vec<Complex<f32>> = self.buf[..FFT_SIZE]
            .iter()
            .zip(self.window.iter())
            .map(|(s, w)| Complex::new(s * w, 0.0))
            .collect();
        self.fft.process(&mut spec);

        let bin_hz = self.sample_rate / FFT_SIZE as f32;
        let band = |lo: f32, hi: f32| -> f32 {
            let a = ((lo / bin_hz).ceil() as usize).max(1);
            let b = ((hi / bin_hz).floor() as usize)
                .min(FFT_SIZE / 2 - 1)
                .max(a);
            let sum: f32 = spec[a..=b].iter().map(|c| c.norm_sqr()).sum();
            (sum / (b - a + 1) as f32).sqrt() / FFT_SIZE as f32
        };

        let raw = [band(20.0, 150.0), band(150.0, 2000.0), band(2000.0, 10000.0)];

        // Auto gain: slowly decaying peak per band
        let mut norm = [0.0f32; 3];
        for i in 0..3 {
            self.peaks[i] = (self.peaks[i] * 0.997).max(raw[i]).max(1e-3);
            norm[i] = if raw[i] < 1e-4 {
                0.0
            } else {
                (raw[i] / self.peaks[i]).clamp(0.0, 1.0)
            };
        }
        norm[0] = norm[0].powf(1.5);

        // 32 log-spaced spectrum bands, 30 Hz .. 12 kHz
        let (lo, hi) = (30.0f32, 12000.0f32);
        let mut bands: Vec<f32> = (0..BANDS)
            .map(|b| {
                let f0 = lo * (hi / lo).powf(b as f32 / BANDS as f32);
                let f1 = lo * (hi / lo).powf((b + 1) as f32 / BANDS as f32);
                band(f0, f1)
            })
            .collect();
        let frame_max = bands.iter().cloned().fold(0.0f32, f32::max);
        self.band_peak = (self.band_peak * 0.997).max(frame_max).max(1e-3);
        for v in bands.iter_mut() {
            *v = if *v < 1e-4 {
                0.0
            } else {
                (*v / self.band_peak).clamp(0.0, 1.0).powf(0.7)
            };
        }

        let beat = norm[0] > self.bass_avg * 1.3 + 0.12
            && self.last_beat.elapsed() > Duration::from_millis(180);
        if beat {
            self.last_beat = Instant::now();
        }
        self.bass_avg = self.bass_avg * 0.9 + norm[0] * 0.1;

        let level = (norm[0] * 0.6 + norm[1] * 0.3 + norm[2] * 0.1).clamp(0.0, 1.0);
        let _ = self.app.emit(
            "audio-level",
            AudioPayload {
                level,
                bass: norm[0],
                mid: norm[1],
                treble: norm[2],
                beat,
                bands,
            },
        );
    }
}

pub fn start(app: AppHandle) {
    thread::spawn(move || loop {
        if let Err(e) = run(app.clone()) {
            eprintln!("[lumabeat] audio capture error: {e}");
        }
        thread::sleep(Duration::from_secs(2));
    });
}

// Loopback on Windows: build an input stream on the default OUTPUT device.
fn run(app: AppHandle) -> Result<(), String> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| "no default output device".to_string())?;
    let config = device.default_output_config().map_err(|e| e.to_string())?;
    let channels = config.channels() as usize;
    let rate = config.sample_rate().0 as f32;
    let fmt = config.sample_format();
    let stream_config: cpal::StreamConfig = config.into();

    let mut analyzer = Analyzer::new(app, channels, rate);
    let err_fn = |e| eprintln!("[lumabeat] stream error: {e}");

    let stream = match fmt {
        SampleFormat::F32 => device.build_input_stream(
            &stream_config,
            move |d: &[f32], _: &cpal::InputCallbackInfo| analyzer.push(d),
            err_fn,
            None,
        ),
        SampleFormat::I16 => device.build_input_stream(
            &stream_config,
            move |d: &[i16], _: &cpal::InputCallbackInfo| {
                let v: Vec<f32> = d.iter().map(|s| *s as f32 / 32768.0).collect();
                analyzer.push(&v);
            },
            err_fn,
            None,
        ),
        other => return Err(format!("unsupported sample format: {other:?}")),
    }
    .map_err(|e| e.to_string())?;

    stream.play().map_err(|e| e.to_string())?;
    println!("[lumabeat] capturing system audio: {rate} Hz, {channels} ch, {fmt:?}");

    // cpal::Stream is not Send, so keep this thread alive to own it
    loop {
        thread::sleep(Duration::from_secs(3600));
    }
}
