use std::fs;
use std::path::PathBuf;

use image::{DynamicImage, ImageBuffer, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::file_ops::open_external_path_sync;
use vistra_lib::library::indexer::scan_folder_sync;

fn write_tiny_png(path: &PathBuf) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(24, 24, |x, y| Rgb([x as u8 * 8, y as u8 * 8, 200]));
    DynamicImage::ImageRgb8(img).save(path).expect("save png");
}

#[test]
fn external_open_indexes_only_top_level_folder_and_skips_nested_dirs() {
    let tmp = tempdir().expect("tempdir");
    let db_path = tmp.path().join("library.db");
    let cache_dir = tmp.path().join("cache");
    let docs_dir = tmp.path().join("Documents");
    let nested_dir = docs_dir.join("A");
    fs::create_dir_all(&nested_dir).expect("mkdir nested");

    // Create 5 photos in outer Documents folder
    let mut outer_paths = Vec::new();
    for i in 1..=5 {
        let p = docs_dir.join(format!("outer_{i}.png"));
        write_tiny_png(&p);
        outer_paths.push(p);
    }

    // Create 20 photos inside nested Documents/A folder
    let mut nested_paths = Vec::new();
    for i in 1..=20 {
        let p = nested_dir.join(format!("nested_{i}.png"));
        write_tiny_png(&p);
        nested_paths.push(p);
    }

    let db = LibraryDb::open(&db_path).expect("open db");

    // Simulate legacy recursive DB state first, then open outer file externally
    let legacy_folder = db.add_folder(&docs_dir).expect("add legacy folder");
    let legacy_scan =
        scan_folder_sync(&db, &legacy_folder, &cache_dir, |_| {}).expect("legacy scan");
    assert_eq!(legacy_scan.indexed, 25);

    // Clicking a photo directly in Documents switches it to non-recursive outer-only mode
    let opened = open_external_path_sync(&db, &cache_dir, &outer_paths[0]).expect("open external");
    assert_eq!(opened.file_name, "outer_1.png");

    let folder = db
        .find_folder_for_path(&outer_paths[0])
        .expect("find outer")
        .expect("folder present");
    assert!(!folder.recursive);
    assert!(
        db.find_folder_for_path(&nested_paths[0])
            .expect("find nested")
            .is_none(),
        "nested folder Documents/A should NOT match non-recursive Documents folder"
    );

    let summary = scan_folder_sync(&db, &folder, &cache_dir, |_| {}).expect("top-level scan");
    assert_eq!(summary.indexed, 5);
    assert_eq!(summary.removed, 20);

    let queried = db.query_photos(&PhotoQuery::default()).expect("query");
    assert_eq!(queried.total, 5);
    assert!(queried
        .items
        .iter()
        .all(|p| p.file_name.starts_with("outer_")));
}
