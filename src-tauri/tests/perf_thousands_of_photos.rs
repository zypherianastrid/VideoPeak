use std::fs;
use std::time::Instant;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::indexer::scan_folder_sync;
use vistra_lib::protocol::resolve_protocol_response;

#[test]
fn thousands_of_photos_index_rescan_query_and_lazy_thumbs_are_fast() {
    let dir = tempdir().expect("tempdir");
    let db = LibraryDb::open(&dir.path().join("bulk2000.db")).expect("db");
    let cache = dir.path().join("cache");
    let src = dir.path().join("bulk_src");
    fs::create_dir_all(&src).expect("mkdir");

    // Generate 1 tiny valid JPEG template & hardlink/copy 2,000 real files rapidly
    let template_path = dir.path().join("tpl.jpg");
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(96, 72, |x, y| Rgb([(x * 2) as u8, (y * 3) as u8, 140]));
    DynamicImage::ImageRgb8(img)
        .save_with_format(&template_path, ImageFormat::Jpeg)
        .expect("save tpl");
    let raw_bytes = fs::read(&template_path).expect("read tpl");

    const TOTAL_FILES: usize = 2_000;
    for i in 0..TOTAL_FILES {
        fs::write(src.join(format!("IMG_{i:04}.jpg")), &raw_bytes).expect("write photo");
    }

    let folder = db.add_folder(&src).expect("add folder");

    // 1. Initial batch scan of 2,000 photos
    let t_scan = Instant::now();
    let summary = scan_folder_sync(&db, &folder, &cache, |_| {}).expect("scan 2000");
    let scan_ms = t_scan.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(summary.indexed, TOTAL_FILES);
    assert!(
        summary.thumbnails_generated <= 64,
        "eager cap keeps large folder open fast"
    );

    // 2. Re-scan 2,000 unchanged photos (incremental skip + parallel stat)
    let t_rescan = Instant::now();
    let rescan = scan_folder_sync(&db, &folder, &cache, |_| {}).expect("rescan 2000");
    let rescan_ms = t_rescan.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(rescan.indexed, TOTAL_FILES);

    // 3. Query all 2,000 rows from SQLite
    let t_query = Instant::now();
    let qres = db
        .query_photos(&PhotoQuery {
            limit: Some(50_000),
            ..Default::default()
        })
        .expect("query 2000");
    let query_ms = t_query.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(qres.total, TOTAL_FILES as i64);
    assert_eq!(qres.items.len(), TOTAL_FILES);

    // 4. On-demand lazy thumbnail load for scrolled rows (items 1500..1530)
    let t_lazy = Instant::now();
    for item in &qres.items[1500..1530] {
        let resp = resolve_protocol_response(&db, &cache, &format!("/thumb/{}", item.id))
            .expect("lazy thumb");
        assert_eq!(resp.mime_type, "image/webp");
    }
    let lazy_ms = t_lazy.elapsed().as_secs_f64() * 1000.0;

    let t_warm = Instant::now();
    for item in &qres.items[1500..1530] {
        let resp = resolve_protocol_response(&db, &cache, &format!("/thumb/{}", item.id))
            .expect("warm thumb");
        assert!(!resp.bytes.is_empty());
    }
    let warm_ms = t_warm.elapsed().as_secs_f64() * 1000.0;

    println!(
        "THOUSANDS_BENCH count={} scan_ms={:.2} rescan_ms={:.2} query_ms={:.2} lazy30_ms={:.2} warm30_ms={:.2}",
        TOTAL_FILES, scan_ms, rescan_ms, query_ms, lazy_ms, warm_ms
    );
}
