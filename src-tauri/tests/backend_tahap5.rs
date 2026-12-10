use std::fs;
use std::path::PathBuf;

use image::{DynamicImage, ImageBuffer, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::file_ops::{
    export_photo_copy_sync, open_external_path_sync, save_viewer_transform_sync,
};
use vistra_lib::library::indexer::scan_folder_sync;

fn create_rect_png(path: &PathBuf, w: u32, h: u32) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(w, h, |x, y| Rgb([x as u8, y as u8, 180]));
    DynamicImage::ImageRgb8(img).save(path).expect("save png");
}

#[test]
fn viewer_transform_export_and_external_open_work() {
    let dir = tempdir().expect("tempdir");
    let db_path = dir.path().join("library.db");
    let cache_dir = dir.path().join("cache");
    let photo_dir = dir.path().join("photos");
    fs::create_dir_all(&photo_dir).expect("mkdir");

    let p1 = photo_dir.join("landscape.png");
    create_rect_png(&p1, 120, 80);

    let db = LibraryDb::open(&db_path).expect("open db");
    let folder = db.add_folder(&photo_dir).expect("add folder");
    scan_folder_sync(&db, &folder, &cache_dir, |_| {}).expect("scan");

    let item = db.query_photos(&PhotoQuery::default()).expect("q").items[0].clone();
    assert_eq!(item.width, 120);
    assert_eq!(item.height, 80);

    // Rotate 90 deg clockwise -> dimensions become 80x120
    let updated = save_viewer_transform_sync(&db, &cache_dir, item.id, 1, false, false)
        .expect("save transform");
    assert_eq!(updated.width, 80);
    assert_eq!(updated.height, 120);

    // Export copy
    let export_path = dir.path().join("exported.png");
    export_photo_copy_sync(&db, item.id, &export_path).expect("export");
    assert!(export_path.exists());

    // Open external file not yet in DB -> auto-indexes parent folder & returns item
    let ext_dir = dir.path().join("external");
    fs::create_dir_all(&ext_dir).expect("mkdir ext");
    let ext_img = ext_dir.join("outside.png");
    create_rect_png(&ext_img, 90, 60);

    let opened = open_external_path_sync(&db, &cache_dir, &ext_img).expect("open external");
    assert_eq!(opened.file_name, "outside.png");
    assert_eq!(opened.width, 90);
}
