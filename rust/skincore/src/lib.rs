//! SkinMaker core — Rust engine.
//!
//! 1:1 API parity with `shared/core.mjs` (the JS reference implementation).
//! Keep function names snake_case ↔ camelCase isomorphic:
//! `flood_fill` ↔ `floodFill`, `unwrap_box` ↔ `unwrapBox`, …
//! `tools/parity-check.mjs` verifies the symbol lists match.
//!
//! std-only on purpose: compiles anywhere with a stock Rust toolchain,
//! no crates.io access needed.

pub const API_VERSION: u32 = 1;
pub const CORE_NAME: &str = "skincore";

/* ----------------------------- Color ----------------------------- */

pub type Rgba = [u8; 4];

pub fn hex_to_rgb(hex: &str) -> Rgba {
    let h = hex.trim_start_matches('#');
    let full: String = if h.len() == 3 {
        h.chars().map(|c| format!("{c}{c}")).collect()
    } else {
        h.to_string()
    };
    let n = u32::from_str_radix(&full, 16).unwrap_or(0);
    [((n >> 16) & 255) as u8, ((n >> 8) & 255) as u8, (n & 255) as u8, 255]
}

pub fn rgb_to_hex(r: f64, g: f64, b: f64) -> String {
    let cl = |v: f64| v.round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", cl(r), cl(g), cl(b))
}

pub fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (f64, f64, f64) {
    let (r, g, b) = (r as f64 / 255.0, g as f64 / 255.0, b as f64 / 255.0);
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let d = max - min;
    let h = if d == 0.0 {
        0.0
    } else if max == r {
        (((g - b) / d) % 6.0) * 60.0
    } else if max == g {
        ((b - r) / d + 2.0) * 60.0
    } else {
        ((r - g) / d + 4.0) * 60.0
    };
    let h = if h < 0.0 { h + 360.0 } else { h };
    let s = if max == 0.0 { 0.0 } else { d / max };
    (h, s, max)
}

pub fn hsv_to_rgb(h: f64, s: f64, v: f64) -> (f64, f64, f64) {
    let c = v * s;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = v - c;
    let (r, g, b) = match h {
        h if h < 60.0 => (c, x, 0.0),
        h if h < 120.0 => (x, c, 0.0),
        h if h < 180.0 => (0.0, c, x),
        h if h < 240.0 => (0.0, x, c),
        h if h < 300.0 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    ((r + m) * 255.0, (g + m) * 255.0, (b + m) * 255.0)
}

pub fn shade(rgba: Rgba, amount: f64) -> Rgba {
    let f = 1.0 + amount;
    [
        ((rgba[0] as f64) * f).min(255.0) as u8,
        ((rgba[1] as f64) * f).min(255.0) as u8,
        ((rgba[2] as f64) * f).min(255.0) as u8,
        rgba[3],
    ]
}

/* --------------------------- Texture ---------------------------- */

pub fn create_texture(w: usize, h: usize, rgba: Rgba) -> Vec<u8> {
    let mut buf = vec![0u8; w * h * 4];
    for px in buf.chunks_exact_mut(4) {
        px.copy_from_slice(&rgba);
    }
    buf
}

#[inline]
pub fn pixel_index(x: usize, y: usize, w: usize) -> usize {
    (y * w + x) * 4
}

pub fn get_pixel(buf: &[u8], w: usize, x: usize, y: usize) -> Rgba {
    let i = pixel_index(x, y, w);
    [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}

pub fn set_pixel(buf: &mut [u8], w: usize, x: usize, y: usize, rgba: Rgba) {
    let i = pixel_index(x, y, w);
    buf[i..i + 4].copy_from_slice(&rgba);
}

pub fn fill_rect(buf: &mut [u8], w: usize, h: usize, x0: i64, y0: i64, rw: i64, rh: i64, rgba: Rgba) {
    for y in y0.max(0)..(y0 + rh).min(h as i64) {
        for x in x0.max(0)..(x0 + rw).min(w as i64) {
            set_pixel(buf, w, x as usize, y as usize, rgba);
        }
    }
}

pub fn flood_fill(buf: &mut [u8], w: usize, h: usize, x: usize, y: usize, rgba: Rgba, tolerance: u8) -> u32 {
    if x >= w || y >= h {
        return 0;
    }
    let target = get_pixel(buf, w, x, y);
    if target == rgba {
        return 0;
    }
    let matches = |px: &Rgba| -> bool {
        (0..4).all(|c| (px[c] as i16 - target[c] as i16).unsigned_abs() as u8 <= tolerance)
    };
    let mut stack = vec![(x, y)];
    let mut painted = 0u32;
    while let Some((cx, cy)) = stack.pop() {
        if cx >= w || cy >= h {
            continue;
        }
        let px = get_pixel(buf, w, cx, cy);
        if !matches(&px) {
            continue;
        }
        set_pixel(buf, w, cx, cy, rgba);
        painted += 1;
        if cx + 1 < w { stack.push((cx + 1, cy)); }
        if cx > 0 { stack.push((cx - 1, cy)); }
        if cy + 1 < h { stack.push((cx, cy + 1)); }
        if cy > 0 { stack.push((cx, cy - 1)); }
    }
    painted
}

pub fn mirror_x(buf: &mut [u8], w: usize, h: usize) {
    let half = w / 2;
    for y in 0..h {
        for x in 0..half {
            let src = pixel_index(x, y, w);
            let dst = pixel_index(w - 1 - x, y, w);
            let px = [buf[src], buf[src + 1], buf[src + 2], buf[src + 3]];
            buf[dst..dst + 4].copy_from_slice(&px);
        }
    }
}

pub fn mirror_y(buf: &mut [u8], w: usize, h: usize) {
    let half = h / 2;
    for y in 0..half {
        for x in 0..w {
            let src = pixel_index(x, y, w);
            let dst = pixel_index(x, h - 1 - y, w);
            let px = [buf[src], buf[src + 1], buf[src + 2], buf[src + 3]];
            buf[dst..dst + 4].copy_from_slice(&px);
        }
    }
}

pub fn replace_color(buf: &mut [u8], from: Rgba, to: Rgba, tolerance: u8) -> u32 {
    let mut n = 0;
    for px in buf.chunks_exact_mut(4) {
        if (0..4).all(|c| (px[c] as i16 - from[c] as i16).unsigned_abs() as u8 <= tolerance) {
            px.copy_from_slice(&to);
            n += 1;
        }
    }
    n
}

pub fn auto_palette(buf: &[u8], max: usize) -> Vec<Rgba> {
    use std::collections::HashMap;
    let mut counts: HashMap<[u8; 3], u32> = HashMap::new();
    for px in buf.chunks_exact(4) {
        if px[3] < 128 { continue; }
        *counts.entry([px[0], px[1], px[2]]).or_insert(0) += 1;
    }
    let mut v: Vec<([u8; 3], u32)> = counts.into_iter().collect();
    v.sort_by(|a, b| b.1.cmp(&a.1));
    v.truncate(max);
    v.into_iter().map(|(c, _)| [c[0], c[1], c[2], 255]).collect()
}

pub fn quantize(buf: &mut [u8], palette: &[Rgba]) {
    for px in buf.chunks_exact_mut(4) {
        if px[3] < 128 { continue; }
        let mut best = 0usize;
        let mut best_d = f64::INFINITY;
        for (i, c) in palette.iter().enumerate() {
            let d = (px[0] as f64 - c[0] as f64).powi(2)
                + (px[1] as f64 - c[1] as f64).powi(2)
                + (px[2] as f64 - c[2] as f64).powi(2);
            if d < best_d { best_d = d; best = i; }
        }
        let c = palette[best];
        px[0] = c[0]; px[1] = c[1]; px[2] = c[2];
    }
}

/* ------------------------------ Noise ---------------------------- */

fn fract(v: f64) -> f64 {
    v - v.floor()
}

pub fn noise2d(x: f64, y: f64, seed: f64) -> f64 {
    fract((x * 12.9898 + y * 78.233 + seed * 4.1414).sin() * 43758.5453)
}

pub fn value_noise(x: f64, y: f64, seed: f64) -> f64 {
    let (xi, yi) = (x.floor(), y.floor());
    let (xf, yf) = (x - xi, y - yi);
    let u = xf * xf * (3.0 - 2.0 * xf);
    let v = yf * yf * (3.0 - 2.0 * yf);
    let a = noise2d(xi, yi, seed);
    let b = noise2d(xi + 1.0, yi, seed);
    let c = noise2d(xi, yi + 1.0, seed);
    let d = noise2d(xi + 1.0, yi + 1.0, seed);
    a * (1.0 - u) * (1.0 - v) + b * u * (1.0 - v) + c * (1.0 - u) * v + d * u * v
}

pub fn fbm(x: f64, y: f64, seed: f64, octaves: u32) -> f64 {
    let (mut sum, mut amp, mut freq) = (0.0, 0.5, 1.0);
    for o in 0..octaves {
        sum += value_noise(x * freq, y * freq, seed + (o as f64) * 101.0) * amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    sum
}

/* --------------------------- UV / boxes -------------------------- */

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct BoxUv {
    pub up: Rect,
    pub down: Rect,
    pub right: Rect,
    pub front: Rect,
    pub left: Rect,
    pub back: Rect,
}

pub fn unwrap_box(u: u32, v: u32, w: u32, h: u32, d: u32) -> BoxUv {
    BoxUv {
        up: Rect { x: u + d, y: v, w, h: d },
        down: Rect { x: u + d + w, y: v, w, h: d },
        right: Rect { x: u, y: v + d, w: d, h },
        front: Rect { x: u + d, y: v + d, w, h },
        left: Rect { x: u + d + w, y: v + d, w: d, h },
        back: Rect { x: u + d + w + d, y: v + d, w, h },
    }
}

pub fn box_footprint(w: u32, h: u32, d: u32) -> (u32, u32) {
    (2 * d + 2 * w, d + h)
}

/// Shelf-pack cuboid UV footprints into free texels (mirrors `autoPlaceUV`).
pub fn auto_place_uv(boxes: &[(String, u32, u32, u32)], tex_w: usize, tex_h: usize) -> Vec<(String, (u32, u32))> {
    let mut occupancy = vec![false; tex_w * tex_h];
    let mut placed = Vec::new();
    for (id, w, h, d) in boxes {
        let (fw, fh) = box_footprint(*w, *h, *d);
        let mut found: Option<(u32, u32)> = None;
        'search: for y in 0..=(tex_h as u32).saturating_sub(fh) {
            for x in 0..=(tex_w as u32).saturating_sub(fw) {
                let ok = (y..y + fh).all(|yy| {
                    (x..x + fw).all(|xx| !occupancy[(yy as usize) * tex_w + xx as usize])
                });
                if ok {
                    found = Some((x, y));
                    break 'search;
                }
            }
        }
        if let Some((x, y)) = found {
            for yy in y..y + fh {
                for xx in x..x + fw {
                    occupancy[(yy as usize) * tex_w + xx as usize] = true;
                }
            }
            placed.push((id.clone(), (x, y)));
        }
    }
    placed
}

/* --------------------- Procedural generation ---------------------- */

/// Color story per preset (hex), mirroring `PRESET_PALETTES` in core.mjs.
pub struct Palette {
    pub skin: &'static str,
    pub shirt: &'static str,
    pub pants: &'static str,
    pub shoes: &'static str,
    pub hair: &'static str,
    pub eyes: &'static str,
    pub accent: &'static str,
}

pub fn preset_palette(preset: &str) -> Palette {
    match preset {
        "zombie" => Palette { skin: "#568f3f", shirt: "#2e6b6b", pants: "#34437c", shoes: "#2b2b2b", hair: "#274d1c", eyes: "#111111", accent: "#7db85c" },
        "knight" => Palette { skin: "#b4886b", shirt: "#9aa4b0", pants: "#5c6672", shoes: "#3b414a", hair: "#2c2620", eyes: "#2a3c8c", accent: "#d8dde3" },
        "robot" => Palette { skin: "#8d99a6", shirt: "#5b6b7d", pants: "#3d4a58", shoes: "#242c35", hair: "#39424c", eyes: "#21e6c1", accent: "#21e6c1" },
        "robot-gold" => Palette { skin: "#c9a24b", shirt: "#8a6b26", pants: "#5d4715", shoes: "#3c2e0c", hair: "#e8c96a", eyes: "#21c1e6", accent: "#ffe08a" },
        "ninja" => Palette { skin: "#b4886b", shirt: "#23262c", pants: "#17191d", shoes: "#0d0e11", hair: "#101114", eyes: "#c22c2c", accent: "#b33636" },
        "astronaut" => Palette { skin: "#e8e4dd", shirt: "#e9edf2", pants: "#c8d0d8", shoes: "#7d8791", hair: "#5a4632", eyes: "#2f5e8c", accent: "#e2574c" },
        "farmer" => Palette { skin: "#c8976b", shirt: "#7b9c4e", pants: "#6b5136", shoes: "#4a3722", hair: "#6b4a24", eyes: "#3a6b2c", accent: "#d9b06c" },
        "mage" => Palette { skin: "#d9c2b0", shirt: "#3a2e66", pants: "#251d45", shoes: "#171130", hair: "#cfcfe6", eyes: "#8f5fe8", accent: "#a97dff" },
        "neon" => Palette { skin: "#2b2b33", shirt: "#18e0c8", pants: "#26262e", shoes: "#0f0f14", hair: "#ff2e88", eyes: "#21f0ff", accent: "#ff2e88" },
        _ => Palette { skin: "#b4886b", shirt: "#00afaf", pants: "#3b3b7f", shoes: "#6b4f3a", hair: "#3a2a1a", eyes: "#2a3c8c", accent: "#008f8f" },
    }
}

/// Standard Minecraft skin layout: (part, u, v, w, h, d) at texture origin.
pub const MC_LAYOUT: &[(&str, u32, u32, u32, u32, u32)] = &[
    ("head", 0, 0, 8, 8, 8),
    ("body", 16, 16, 8, 12, 4),
    ("rightArm", 40, 16, 4, 12, 4),
    ("rightLeg", 0, 16, 4, 12, 4),
    ("leftLeg", 16, 48, 4, 12, 4),
    ("leftArm", 32, 48, 4, 12, 4),
    ("hat", 32, 0, 8, 8, 8),
    ("jacket", 16, 32, 8, 12, 4),
    ("rightSleeve", 40, 32, 4, 12, 4),
    ("leftSleeve", 48, 48, 4, 12, 4),
    ("rightPants", 0, 32, 4, 12, 4),
    ("leftPants", 0, 48, 4, 12, 4),
];

fn mulberry32(seed: u64) -> impl FnMut() -> f64 {
    let mut a = seed as u32;
    move || {
        a = a.wrapping_add(0x6D2B79F5);
        let mut t = a;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

/// Nearest-neighbor rescale (parity with `scaleTexture` in core.mjs).
pub fn scale_texture(buf: &[u8], sw: usize, sh: usize, dw: usize, dh: usize) -> Vec<u8> {
    let mut out = vec![0u8; dw * dh * 4];
    for y in 0..dh {
        let sy = ((y * sh) / dh).min(sh - 1);
        for x in 0..dw {
            let sx = ((x * sw) / dw).min(sw - 1);
            let si = pixel_index(sx, sy, sw);
            let di = pixel_index(x, y, dw);
            out[di..di + 4].copy_from_slice(&buf[si..si + 4]);
        }
    }
    out
}

/// Generate a character skin texture procedurally (deterministic per preset+seed).
/// Behavioral parity with `generatePresetTexture` in core.mjs — painted on the
/// 64 layout, then nearest-scaled for 128x128 (Bedrock-HD) or other squares.
/// Arms are the wide (Steve, 4px) variant; see `generate_preset_texture_with`.
pub fn generate_preset_texture(preset: &str, seed: u64, w: usize, h: usize) -> Vec<u8> {
    generate_preset_texture_with(preset, seed, w, h, false)
}

/// As `generate_preset_texture`, with `slim` selecting the Alex 3px-arm layout.
pub fn generate_preset_texture_with(preset: &str, seed: u64, w: usize, h: usize, slim: bool) -> Vec<u8> {
    let base = generate_base_64(preset, seed, slim);
    if w == 64 && h == 64 {
        base
    } else {
        scale_texture(&base, 64, 64, w, h)
    }
}

fn generate_base_64(preset: &str, seed: u64, slim: bool) -> Vec<u8> {
    let (w, h) = (64usize, 64usize);
    let arm_w: u32 = if slim { 3 } else { 4 };
    let is_arm = |part: &str| matches!(part, "rightArm" | "leftArm" | "rightSleeve" | "leftSleeve");
    let pal = preset_palette(preset);
    let (skin, shirt, pants, shoes, hair, _eyes, accent) = (
        hex_to_rgb(pal.skin), hex_to_rgb(pal.shirt), hex_to_rgb(pal.pants),
        hex_to_rgb(pal.shoes), hex_to_rgb(pal.hair), hex_to_rgb(pal.eyes), hex_to_rgb(pal.accent),
    );
    let mut buf = create_texture(w, h, [0, 0, 0, 0]);
    let mut rand = mulberry32(seed.wrapping_mul(2654435761));

    // Base fills per part — second-layer shells (jacket, sleeves, pants) stay
    // transparent so the overlay reads as 3D depth; their accents come below.
    for (part, u, v, pw, ph, pd) in MC_LAYOUT {
        if matches!(*part, "jacket" | "rightSleeve" | "leftSleeve" | "rightPants" | "leftPants") {
            continue;
        }
        let pw_eff = if slim && is_arm(part) { arm_w } else { *pw };
        let part_color = match *part {
            "head" | "rightArm" | "leftArm" => {
                if *part == "head" { skin } else { shirt }
            }
            "hat" => hair,
            "body" => shirt,
            "rightLeg" | "leftLeg" => pants,
            _ => shirt,
        };
        let uv = unwrap_box(*u, *v, pw_eff, *ph, *pd);
        for r in [uv.up, uv.down, uv.right, uv.front, uv.left, uv.back] {
            fill_rect(&mut buf, w, h, r.x as i64, r.y as i64, r.w as i64, r.h as i64, part_color);
        }
    }

    // Overlay accents: sleeve + pants cuffs, jacket collar & zip
    let uv_of = |part: &str| {
        let (_, u, v, pw, ph, pd) = *MC_LAYOUT.iter().find(|p| p.0 == part).unwrap();
        let pw_eff = if slim && is_arm(part) { arm_w } else { pw };
        unwrap_box(u, v, pw_eff, ph, pd)
    };
    for part in ["rightSleeve", "leftSleeve"] {
        let uv = uv_of(part);
        for f in [uv.right, uv.front, uv.left, uv.back] {
            fill_rect(&mut buf, w, h, f.x as i64, (f.y + f.h - 2) as i64, f.w as i64, 2, shade(shirt, -0.18));
        }
    }
    for part in ["rightPants", "leftPants"] {
        let uv = uv_of(part);
        for f in [uv.right, uv.front, uv.left, uv.back] {
            fill_rect(&mut buf, w, h, f.x as i64, (f.y + f.h - 2) as i64, f.w as i64, 2, shade(pants, -0.18));
        }
    }
    let jacket = uv_of("jacket").front;
    fill_rect(&mut buf, w, h, jacket.x as i64, jacket.y as i64, jacket.w as i64, 1, shade(shirt, -0.22));
    fill_rect(&mut buf, w, h, (jacket.x + 3) as i64, (jacket.y + 1) as i64, 2, 8, accent);

    // Shoes on both legs
    for (u, v) in [(0u32, 16u32), (16, 48)] {
        let uv = unwrap_box(u, v, 4, 12, 4);
        fill_rect(&mut buf, w, h, uv.front.x as i64, (uv.front.y + uv.front.h - 2) as i64, uv.front.w as i64, 2, shoes);
        fill_rect(&mut buf, w, h, uv.back.x as i64, (uv.back.y + uv.back.h - 2) as i64, uv.back.w as i64, 2, shoes);
        fill_rect(&mut buf, w, h, uv.down.x as i64, uv.down.y as i64, uv.down.w as i64, uv.down.h as i64, shade(shoes, -0.2));
    }

    // Face: eyes + mouth + hair fringe (head front rect at 8,8 8x8)
    let head = unwrap_box(0, 0, 8, 8, 8);
    let white = [242u8, 242, 242, 255];
    let eye = hex_to_rgb(pal.eyes);
    set_pixel(&mut buf, w, (head.front.x + 1) as usize, (head.front.y + 3) as usize, white);
    set_pixel(&mut buf, w, (head.front.x + 2) as usize, (head.front.y + 3) as usize, eye);
    set_pixel(&mut buf, w, (head.front.x + 5) as usize, (head.front.y + 3) as usize, white);
    set_pixel(&mut buf, w, (head.front.x + 4) as usize, (head.front.y + 3) as usize, eye);
    fill_rect(&mut buf, w, h, (head.front.x + 1) as i64, (head.front.y + 6) as i64, 6, 1, shade(skin, -0.45));
    fill_rect(&mut buf, w, h, head.front.x as i64, head.front.y as i64, 8, 2, hair);
    fill_rect(&mut buf, w, h, head.up.x as i64, head.up.y as i64, 8, 8, shade(hair, 0.1));

    // Collar + accent stripe
    let body = unwrap_box(16, 16, 8, 12, 4);
    fill_rect(&mut buf, w, h, (body.front.x + 2) as i64, body.front.y as i64, 4, 1, shade(skin, -0.1));
    fill_rect(&mut buf, w, h, (body.front.x + 3) as i64, (body.front.y + 4) as i64, 2, 6, accent);

    // Hands at arm ends
    for (u, v) in [(40u32, 16u32), (32, 48)] {
        let uv = unwrap_box(u, v, arm_w, 12, 4);
        for r in [uv.front, uv.back, uv.right, uv.left] {
            fill_rect(&mut buf, w, h, r.x as i64, (r.y + r.h - 3) as i64, r.w as i64, 3, skin);
        }
    }

    // Deterministic fabric noise
    for y in 0..h {
        for x in 0..w {
            let px = get_pixel(&buf, w, x, y);
            if px[3] < 128 {
                continue;
            }
            let n = fbm(x as f64 * 0.35, y as f64 * 0.35, seed as f64, 3) - 0.5;
            let jitter = (rand() - 0.5) * 6.0;
            set_pixel(&mut buf, w, x, y, [
                (px[0] as f64 + n * 14.0 + jitter).clamp(0.0, 255.0) as u8,
                (px[1] as f64 + n * 14.0 + jitter).clamp(0.0, 255.0) as u8,
                (px[2] as f64 + n * 14.0 + jitter).clamp(0.0, 255.0) as u8,
                px[3],
            ]);
        }
    }

    // Preset extras
    match preset {
        "knight" => {
            fill_rect(&mut buf, w, h, head.front.x as i64, head.front.y as i64, 8, 2, accent);
        }
        "robot" | "robot-gold" => {
            fill_rect(&mut buf, w, h, (head.front.x + 1) as i64, (head.front.y + 3) as i64, 6, 2, accent);
            fill_rect(&mut buf, w, h, (body.front.x + 1) as i64, (body.front.y + 8) as i64, 6, 1, accent);
        }
        "ninja" => {
            fill_rect(&mut buf, w, h, head.front.x as i64, (head.front.y + 2) as i64, 8, 3, shirt);
        }
        "astronaut" => {
            fill_rect(&mut buf, w, h, head.front.x as i64, (head.front.y + 1) as i64, 8, 5, hex_to_rgb("#26364a"));
            fill_rect(&mut buf, w, h, (head.front.x + 1) as i64, (head.front.y + 2) as i64, 6, 3, hex_to_rgb("#4a7ba6"));
        }
        _ => {}
    }

    buf
}

/* ---------------------------- Validation -------------------------- */

/// Validate a project from raw facts (mirrors `validateProject` in core.mjs).
pub fn validate_project(
    format: Option<&str>,
    texture_w: u32,
    texture_h: u32,
    elements: &[(String, [f64; 3], [f64; 3])],
) -> Vec<String> {
    let mut errors = Vec::new();
    if format.is_none() || format.unwrap().is_empty() {
        errors.push("missing format".into());
    }
    if texture_w == 0 || texture_h == 0 {
        errors.push("texture without size".into());
    } else {
        if texture_w != texture_h && texture_h != 32 {
            errors.push("texture must be square or 64x32 legacy".into());
        }
        if !matches!(texture_w, 32 | 64 | 128) {
            errors.push("texture width must be 32, 64 or 128".into());
        }
    }
    let mut seen = std::collections::HashSet::new();
    for (id, from, to) in elements {
        if id.is_empty() {
            errors.push("element without id".into());
        }
        if !seen.insert(id.clone()) {
            errors.push(format!("duplicate element id {id}"));
        }
        for i in 0..3 {
            if from[i] > to[i] {
                errors.push(format!("element {id}: from > to on axis {i}"));
            }
        }
    }
    errors
}

/* ----------------------------- Tests ----------------------------- */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_roundtrip() {
        assert_eq!(hex_to_rgb("#3e90ff"), [0x3e, 0x90, 0xff, 255]);
        assert_eq!(rgb_to_hex(62.0, 144.0, 255.0), "#3e90ff");
    }

    #[test]
    fn unwrap_matches_minecraft_head() {
        let b = unwrap_box(0, 0, 8, 8, 8);
        assert_eq!(b.up, Rect { x: 8, y: 0, w: 8, h: 8 });
        assert_eq!(b.front, Rect { x: 8, y: 8, w: 8, h: 8 });
        assert_eq!(b.back, Rect { x: 24, y: 8, w: 8, h: 8 });
    }

    #[test]
    fn flood_fill_fills_region() {
        let mut buf = create_texture(4, 4, [0, 0, 0, 255]);
        set_pixel(&mut buf, 4, 2, 2, [255, 0, 0, 255]);
        let n = flood_fill(&mut buf, 4, 4, 0, 0, [0, 255, 0, 255], 0);
        assert_eq!(n, 15);
        assert_eq!(get_pixel(&buf, 4, 2, 2), [255, 0, 0, 255]);
    }

    #[test]
    fn mirror_x_symmetry() {
        let mut buf = create_texture(4, 1, [0, 0, 0, 255]);
        set_pixel(&mut buf, 4, 0, 0, [9, 9, 9, 255]);
        mirror_x(&mut buf, 4, 1);
        assert_eq!(get_pixel(&buf, 4, 3, 0), [9, 9, 9, 255]);
    }

    #[test]
    fn noise_deterministic() {
        assert_eq!(noise2d(1.0, 2.0, 3.0), noise2d(1.0, 2.0, 3.0));
    }

    #[test]
    fn scale_texture_nearest() {
        let src = create_texture(2, 2, [1, 2, 3, 255]);
        let big = scale_texture(&src, 2, 2, 4, 4);
        assert_eq!(get_pixel(&big, 4, 0, 0), [1, 2, 3, 255]);
        assert_eq!(get_pixel(&big, 4, 1, 1), [1, 2, 3, 255]);
        assert_eq!(get_pixel(&big, 4, 3, 3), [1, 2, 3, 255]);
    }

    #[test]
    fn generate_128_fills_scaled_layout() {
        let buf = generate_preset_texture("steve", 1, 128, 128);
        assert_eq!(buf.len(), 128 * 128 * 4);
        assert_eq!(get_pixel(&buf, 128, 16, 16)[3], 255); // scaled head-front origin
    }

    #[test]
    fn generate_slim_arms_layout() {
        let wide = generate_preset_texture("steve", 1, 64, 64);
        let slim = generate_preset_texture_with("steve", 1, 64, 64, true);
        assert_eq!(get_pixel(&wide, 64, 55, 20)[3], 255); // 4px arm back paints x=55
        assert_eq!(get_pixel(&slim, 64, 55, 20)[3], 0); // 3px arm leaves x=55 empty
        assert_eq!(get_pixel(&slim, 64, 44, 20)[3], 255); // slim arm front painted
    }
}
