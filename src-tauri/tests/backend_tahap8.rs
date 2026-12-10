use std::fs;
use std::path::PathBuf;

use image::{DynamicImage, ImageBuffer, Rgb};
use tempfile::tempdir;

use vistra_lib::imaging::params::{EditParams, ExportFormat, ExportOptions, FilterId};
use vistra_lib::imaging::pipeline::batch_export_edited_sync;
use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::indexer::scan_folder_sync;

fn create_test_png(path: &PathBuf) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(48, 36, |x, y| Rgb([x as u8 * 4, y as u8 * 4, 150]));
    DynamicImage::ImageRgb8(img).save(path).expect("save png");
}

#[test]
fn batch_export_edited_processes_multiple_photos_in_parallel() {
    let dir = tempdir().expect("tempdir");
    let db_path = dir.path().join("library.db");
    let cache_dir = dir.path().join("cache");
    let src_dir = dir.path().join("src");
    let out_dir = dir.path().join("out");
    fs::create_dir_all(&src_dir).expect("mkdir src");

    create_test_png(&src_dir.join("a.png"));
    create_test_png(&src_dir.join("b.png"));

    let db = LibraryDb::open(&db_path).expect("open db");
    let folder = db.add_folder(&src_dir).expect("add folder");
    scan_folder_sync(&db, &folder, &cache_dir, |_| {}).expect("scan");
    let ids: Vec<i64> = db
        .query_photos(&PhotoQuery::default())
        .expect("query")
        .items
        .into_iter()
        .map(|p| p.id)
        .collect();
    assert_eq!(ids.len(), 2);

    let mut params = EditParams::default();
    params.filter.id = FilterId::Bw;
    params.filter.intensity = 100.0;

    let exported = batch_export_edited_sync(
        &db,
        &ids,
        &params,
        &out_dir,
        &ExportOptions {
            format: ExportFormat::Webp,
            quality: 85,
            preserve_exif: false,
        },
        |_, _| {},
    )
    .expect("batch export");

    assert_eq!(exported, 2);
    assert!(out_dir.join("a_edited.webp").exists());
    assert!(out_dir.join("b_edited.webp").exists());
}
