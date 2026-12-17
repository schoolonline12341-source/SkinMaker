//! skincore CLI — lets the SkinMaker server call the Rust engine per tool,
//! exactly like `shared/core.mjs` is called in the JS fallback.
//!
//! Protocol (JSON on stdout, so the Node bridge can parse it):
//!   skincore engine                     → {"engine":"rust","api":1}
//!   skincore flood-fill --w W --h H --x X --y Y --color '#rrggbb' [--tolerance N] < in.rgba > out.rgba
//!   skincore mirror-x  --w W --h H < in.rgba > out.rgba
//!   skincore auto-palette --w W --h H [--max N]   → {"palette":[...]}
//!
//! Raw textures enter stdin and leave stdout as RGBA bytes; metadata is JSON on
//! stderr-prefixed stdout line? No — simpler: metadata tools print JSON only,
//! transform tools print raw bytes only. The bridge knows which is which.

use skincore::*;
use std::io::{Read, Write};

fn arg(name: &str, args: &[String]) -> Option<String> {
    let flag = format!("--{name}");
    args.iter().position(|a| *a == flag).and_then(|i| args.get(i + 1).cloned())
}

fn arg_or(name: &str, args: &[String], default: String) -> String {
    arg(name, args).unwrap_or(default)
}

fn parse_hex(s: &str) -> Rgba {
    hex_to_rgb(s)
}

fn read_all() -> Vec<u8> {
    let mut buf = Vec::new();
    std::io::stdin().read_to_end(&mut buf).expect("stdin");
    buf
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let tool = args.first().map(String::as_str).unwrap_or("engine");

    match tool {
        "engine" => {
            println!("{{\"engine\":\"rust\",\"api\":{}}}", API_VERSION);
        }
        "flood-fill" => {
            let w: usize = arg_or("w", &args, "64".into()).parse().unwrap();
            let h: usize = arg_or("h", &args, "64".into()).parse().unwrap();
            let x: usize = arg_or("x", &args, "0".into()).parse().unwrap();
            let y: usize = arg_or("y", &args, "0".into()).parse().unwrap();
            let color = parse_hex(&arg_or("color", &args, "#000000".into()));
            let tol: u8 = arg_or("tolerance", &args, "0".into()).parse().unwrap();
            let mut buf = read_all();
            let painted = flood_fill(&mut buf, w, h, x, y, color, tol);
            std::io::stdout().write_all(&buf).unwrap();
            eprintln!("{{\"painted\":{painted}}}");
        }
        "mirror-x" => {
            let w: usize = arg_or("w", &args, "64".into()).parse().unwrap();
            let h: usize = arg_or("h", &args, "64".into()).parse().unwrap();
            let mut buf = read_all();
            mirror_x(&mut buf, w, h);
            std::io::stdout().write_all(&buf).unwrap();
        }
        "mirror-y" => {
            let w: usize = arg_or("w", &args, "64".into()).parse().unwrap();
            let h: usize = arg_or("h", &args, "64".into()).parse().unwrap();
            let mut buf = read_all();
            mirror_y(&mut buf, w, h);
            std::io::stdout().write_all(&buf).unwrap();
        }
        "auto-palette" => {
            let w: usize = arg_or("w", &args, "64".into()).parse().unwrap();
            let h: usize = arg_or("h", &args, "64".into()).parse().unwrap();
            let max: usize = arg_or("max", &args, "12".into()).parse().unwrap();
            let buf = read_all();
            let pal = auto_palette(&buf, max);
            let items: Vec<String> = pal
                .iter()
                .map(|c| format!("[{},{},{},{}]", c[0], c[1], c[2], c[3]))
                .collect();
            println!("{{\"width\":{w},\"height\":{h},\"palette\":[{}]}}", items.join(","));
        }
        "unwrap-box" => {
            let u: u32 = arg_or("u", &args, "0".into()).parse().unwrap();
            let v: u32 = arg_or("v", &args, "0".into()).parse().unwrap();
            let w: u32 = arg_or("w", &args, "8".into()).parse().unwrap();
            let h: u32 = arg_or("h", &args, "8".into()).parse().unwrap();
            let d: u32 = arg_or("d", &args, "8".into()).parse().unwrap();
            let b = unwrap_box(u, v, w, h, d);
            let rect = |r: Rect| format!("{{\"x\":{},\"y\":{},\"w\":{},\"h\":{}}}", r.x, r.y, r.w, r.h);
            println!(
                "{{\"up\":{},\"down\":{},\"right\":{},\"front\":{},\"left\":{},\"back\":{}}}",
                rect(b.up), rect(b.down), rect(b.right), rect(b.front), rect(b.left), rect(b.back)
            );
        }
        "version" => {
            println!("skincore {}", env!("CARGO_PKG_VERSION"));
        }
        other => {
            eprintln!("unknown tool: {other}");
            std::process::exit(2);
        }
    }
}
