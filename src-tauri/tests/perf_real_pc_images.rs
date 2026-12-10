use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::indexer::{is_supported_image, scan_roots_for_photos_sync};
use vistra_lib::metadata::extract_metadata;
use vistra_lib::protocol::{mime_from_path, resolve_protocol_response, sniff_mime_from_bytes};

fn save_jpeg_bytes(path: &Path, w: u32, h: u32) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(w, h, |x, y| Rgb([(x * 3) as u8, (y * 5) as u8, 160]));
    DynamicImage::ImageRgb8(img)
        .save_with_format(path, ImageFormat::Jpeg)
        .expect("save jpeg");
}

#[test]
fn supports_aviv_avif_jfif_and_svg_extensions_and_protocol() {
    for ext in ["aviv", "avif", "jfif", "svg"] {
        let p = PathBuf::from(format!("sample.{ext}"));
        assert!(is_supported_image(&p), "expected .{ext} to be supported");
    }
    assert_eq!(mime_from_path(Path::new("x.jfif")), "image/jpeg");
    assert_eq!(mime_from_path(Path::new("x.aviv")), "image/avif");
    assert_eq!(mime_from_path(Path::new("x.avif")), "image/avif");
    assert_eq!(mime_from_path(Path::new("x.svg")), "image/svg+xml");

    let dir = tempdir().expect("tempdir");
    let db = LibraryDb::open(&dir.path().join("lib.db")).expect("db");
    let cache = dir.path().join("cache");
    let src = dir.path().join("formats");
    fs::create_dir_all(&src).expect("mkdir");

    // 1. Real .jfif (JPEG content)
    save_jpeg_bytes(&src.join("photo.jfif"), 64, 48);

    // 2. .aviv with real AVIF ISOBMFF ftyp + ispe dimensions (320x240)
    let mut avif_stub = Vec::new();
    avif_stub.extend_from_slice(&[0, 0, 0, 16]);
    avif_stub.extend_from_slice(b"ftypavif");
    avif_stub.extend_from_slice(&[0, 0, 0, 0]);
    avif_stub.extend_from_slice(&[0, 0, 0, 20]);
    avif_stub.extend_from_slice(b"ispe");
    avif_stub.extend_from_slice(&[0, 0, 0, 0]);
    avif_stub.extend_from_slice(&320u32.to_be_bytes());
    avif_stub.extend_from_slice(&240u32.to_be_bytes());
    fs::write(src.join("sample.aviv"), &avif_stub).expect("write aviv");
    fs::write(src.join("sample2.avif"), &avif_stub).expect("write avif");

    // 3. .svg with viewBox dimensions
    fs::write(
        src.join("vector.svg"),
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><circle cx="400" cy="300" r="180"/></svg>"#,
    )
    .expect("write svg");

    // Excluded noisy directory inside root should be skipped
    let ignored_nm = src.join("node_modules");
    fs::create_dir_all(&ignored_nm).expect("nm");
    save_jpeg_bytes(&ignored_nm.join("ignored.jpg"), 16, 16);

    let cancel = AtomicBool::new(false);
    let summary =
        scan_roots_for_photos_sync(&db, &cache, std::slice::from_ref(&src), &cancel, |_| {})
            .expect("scan formats");
    assert_eq!(
        summary.indexed, 4,
        "should index jfif, aviv, avif, svg and skip node_modules"
    );

    let items = db
        .query_photos(&PhotoQuery::default())
        .expect("query")
        .items;
    let jfif = items
        .iter()
        .find(|i| i.extension == "jfif")
        .expect("jfif item");
    assert_eq!((jfif.width, jfif.height), (64, 48));

    let aviv = items
        .iter()
        .find(|i| i.extension == "aviv")
        .expect("aviv item");
    assert_eq!((aviv.width, aviv.height), (320, 240));
    let aviv_resp =
        resolve_protocol_response(&db, &cache, &format!("/image/{}", aviv.id)).expect("aviv proto");
    assert_eq!(aviv_resp.mime_type, "image/avif");
    assert_eq!(sniff_mime_from_bytes(&aviv_resp.bytes), Some("image/avif"));

    let svg = items
        .iter()
        .find(|i| i.extension == "svg")
        .expect("svg item");
    assert_eq!((svg.width, svg.height), (800, 600));
    let svg_resp =
        resolve_protocol_response(&db, &cache, &format!("/thumb/{}", svg.id)).expect("svg proto");
    assert_eq!(svg_resp.mime_type, "image/svg+xml");
}

#[test]
fn benchmark_real_pc_images_open_and_switch_performance() {
    let mut candidate_roots: Vec<PathBuf> = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let base = PathBuf::from(profile);
        for sub in ["Pictures", "Downloads", "Documents"] {
            let p = base.join(sub);
            if p.is_dir() {
                candidate_roots.push(p);
            }
        }
    }

    let dir = tempdir().expect("tempdir");
    let db = LibraryDb::open(&dir.path().join("pc_bench.db")).expect("db");
    let cache = dir.path().join("cache");
    let cancel = AtomicBool::new(false);

    // Collect up to 24 real local images if present on this PC
    let mut real_samples: Vec<PathBuf> = Vec::new();
    for root in &candidate_roots {
        for entry in walkdir::WalkDir::new(root)
            .max_depth(3)
            .into_iter()
            .flatten()
        {
            if entry.file_type().is_file() && is_supported_image(entry.path()) {
                real_samples.push(entry.path().to_path_buf());
                if real_samples.len() >= 24 {
                    break;
                }
            }
        }
        if real_samples.len() >= 24 {
            break;
        }
    }

    if real_samples.is_empty() {
        let fallback = dir.path().join("fallback");
        fs::create_dir_all(&fallback).expect("mkdir");
        for i in 0..8 {
            save_jpeg_bytes(&fallback.join(format!("sample_{i}.jpg")), 1280, 960);
            real_samples.push(fallback.join(format!("sample_{i}.jpg")));
        }
    }

    let t_scan = Instant::now();
    let folder = db
        .add_folder(real_samples[0].parent().expect("parent"))
        .unwrap_or_else(|_| db.add_folder(dir.path()).expect("fallback folder"));
    let mut photo_ids = Vec::new();
    for p in &real_samples {
        if let Ok(meta) = extract_metadata(p) {
            if let Ok(id) = db.upsert_photo(folder.id, p, &meta, None) {
                photo_ids.push(id);
            }
        }
    }
    let scan_ms = t_scan.elapsed().as_secs_f64() * 1000.0;
    assert!(!photo_ids.is_empty());

    // Measure cold thumbnail + image open + rapid photo switching across real PC images
    let t_cold_thumbs = Instant::now();
    for &id in &photo_ids {
        let _ = resolve_protocol_response(&db, &cache, &format!("/thumb/{id}"));
    }
    let cold_thumb_ms = t_cold_thumbs.elapsed().as_secs_f64() * 1000.0;

    let t_warm_thumbs = Instant::now();
    for &id in &photo_ids {
        let _ = resolve_protocol_response(&db, &cache, &format!("/thumb/{id}"));
    }
    let warm_thumb_ms = t_warm_thumbs.elapsed().as_secs_f64() * 1000.0;

    let mut open_latencies_ms = Vec::new();
    for &id in photo_ids.iter().take(12) {
        let t0 = Instant::now();
        let _detail = db.get_photo_detail(id).expect("detail");
        let payload = resolve_protocol_response(&db, &cache, &format!("/image/{id}")).expect("img");
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        open_latencies_ms.push((id, payload.bytes.len(), payload.mime_type, ms));
    }

    let avg_switch_ms = open_latencies_ms.iter().map(|x| x.3).sum::<f64>()
        / (open_latencies_ms.len().max(1) as f64);

    println!(
        "REAL_PC_BENCH samples={} meta_scan_ms={:.2} cold_thumbs_ms={:.2} warm_thumbs_ms={:.2} avg_open_switch_ms={:.2}",
        photo_ids.len(),
        scan_ms,
        cold_thumb_ms,
        warm_thumb_ms,
        avg_switch_ms
    );
    for (id, bytes, mime, ms) in open_latencies_ms.iter().take(6) {
        println!(
            "  sample id={} bytes={} mime={} switch_read_ms={:.2}",
            id, bytes, mime, ms
        );
    }
    let _ = cancel;
}
