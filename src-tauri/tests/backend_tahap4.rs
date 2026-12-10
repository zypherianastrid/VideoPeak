use std::fs;
use std::path::PathBuf;

use image::{DynamicImage, ImageBuffer, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery};
use vistra_lib::library::file_ops::{
    batch_rename_photos_sync, copy_photos_to_dir_sync, move_photos_to_dir_sync, rename_photo_sync,
};
use vistra_lib::library::indexer::scan_folder_sync;

fn create_test_png(path: &PathBuf) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_fn(64, 64, |x, y| Rgb([x as u8, y as u8, 200]));
    DynamicImage::ImageRgb8(img).save(path).expect("save png");
}

#[test]
fn album_cover_and_photo_file_operations_work() {
    let dir = tempdir().expect("tempdir");
    let db_path = dir.path().join("library.db");
    let cache_dir = dir.path().join("cache");
    let src_dir = dir.path().join("src_photos");
    let dest_dir = dir.path().join("dest_photos");
    fs::create_dir_all(&src_dir).expect("mkdir src");
    fs::create_dir_all(&dest_dir).expect("mkdir dest");

    let p1 = src_dir.join("one.png");
    let p2 = src_dir.join("two.png");
    create_test_png(&p1);
    create_test_png(&p2);

    let db = LibraryDb::open(&db_path).expect("open db");
    let folder = db.add_folder(&src_dir).expect("add folder");
    scan_folder_sync(&db, &folder, &cache_dir, |_| {}).expect("scan");

    let mut photos = db
        .query_photos(&PhotoQuery::default())
        .expect("query")
        .items;
    photos.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    let id1 = photos[0].id;
    let id2 = photos[1].id;

    // Album cover
    let album = db.create_album("Trip").expect("create album");
    db.add_photos_to_album(album.id, &[id1, id2]).expect("add");
    db.set_album_cover(album.id, Some(id2)).expect("set cover");
    let albums = db.list_albums().expect("list albums");
    assert_eq!(albums[0].cover_photo_id, Some(id2));

    // Rename single photo
    let renamed_path = rename_photo_sync(&db, id1, "renamed_one.png").expect("rename");
    assert!(renamed_path.exists());
    assert!(!p1.exists());

    // Batch rename
    let renamed_count =
        batch_rename_photos_sync(&db, &[id1, id2], "liburan").expect("batch rename");
    assert_eq!(renamed_count, 2);

    // Copy to dest
    let copied = copy_photos_to_dir_sync(&db, &[id1], &dest_dir).expect("copy");
    assert_eq!(copied, 1);

    // Move photo 2 to dest
    let dest_folder = db.add_folder(&dest_dir).expect("add dest folder");
    let moved =
        move_photos_to_dir_sync(&db, &[id2], &dest_dir, Some(dest_folder.id)).expect("move");
    assert_eq!(moved, 1);
}
