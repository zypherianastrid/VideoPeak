use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use image::{DynamicImage, ImageBuffer, Rgb};
use tempfile::tempdir;

use vistra_lib::library::db::{LibraryDb, PhotoQuery, PhotoSortField, SortDirection};
use vistra_lib::library::indexer::{is_supported_image, scan_folder_sync};
use vistra_lib::library::thumbnail::{
    apply_exif_orientation, generate_thumbnails_batch, get_or_create_thumbnail,
};
use vistra_lib::library::watcher::{LibraryChangedKind, LibraryWatcher};
use vistra_lib::metadata::extract_metadata;
use vistra_lib::protocol::{parse_protocol_route, resolve_protocol_response, ProtocolRoute};

fn create_test_png(path: &PathBuf, width: u32, height: u32) {
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_fn(width, height, |x, y| {
        Rgb([(x % 255) as u8, (y % 255) as u8, 128])
    });
    DynamicImage::ImageRgb8(img)
        .save(path)
        .expect("failed to save test png");
}

#[test]
fn metadata_extracts_dimensions_and_fallback_timestamp() {
    let dir = tempdir().expect("tempdir");
    let img_path = dir.path().join("sample.png");
    create_test_png(&img_path, 320, 240);

    let meta = extract_metadata(&img_path).expect("metadata extraction");
    assert_eq!(meta.width, 320);
    assert_eq!(meta.height, 240);
    assert_eq!(meta.orientation, 1);
    assert!(meta.taken_at > 0);
}

#[test]
fn exif_orientation_transforms_dimensions_correctly() {
    let img = DynamicImage::new_rgb8(100, 60);
    let rotated = apply_exif_orientation(img, 6);
    assert_eq!(rotated.width(), 60);
    assert_eq!(rotated.height(), 100);
}

#[test]
fn db_indexes_filters_sorts_and_manages_albums() {
    let dir = tempdir().expect("tempdir");
    let db_path = dir.path().join("library.db");
    let photo_dir = dir.path().join("photos");
    fs::create_dir_all(&photo_dir).expect("mkdir");

    let p1 = photo_dir.join("alpha.png");
    let p2 = photo_dir.join("beta.png");
    create_test_png(&p1, 200, 150);
    create_test_png(&p2, 400, 300);

    let db = LibraryDb::open(&db_path).expect("open db");
    let folder = db.add_folder(&photo_dir).expect("add folder");
    let summary =
        scan_folder_sync(&db, &folder, &dir.path().join("cache"), |_| {}).expect("scan folder");
    assert_eq!(summary.indexed, 2);
    assert_eq!(summary.thumbnails_generated, 2);

    let res = db
        .query_photos(&PhotoQuery {
            sort_by: Some(PhotoSortField::FileName),
            sort_dir: Some(SortDirection::Asc),
            ..Default::default()
        })
        .expect("query");
    assert_eq!(res.total, 2);
    assert_eq!(res.items[0].file_name, "alpha.png");
    assert_eq!(res.items[1].file_name, "beta.png");

    // Favorite, rating, tags, and album workflow
    let id1 = res.items[0].id;
    db.set_favorite(id1, true).expect("fav");
    db.set_rating(id1, 5).expect("rating");
    db.set_tags(id1, &["gunung".to_string(), "liburan".to_string()])
        .expect("tags");

    let fav_res = db
        .query_photos(&PhotoQuery {
            favorites_only: Some(true),
            min_rating: Some(4),
            tag: Some("gunung".to_string()),
            ..Default::default()
        })
        .expect("fav query");
    assert_eq!(fav_res.total, 1);
    assert_eq!(fav_res.items[0].id, id1);

    let album = db.create_album("Liburan 2026").expect("create album");
    db.add_photos_to_album(album.id, &[id1])
        .expect("add to album");
    let album_res = db
        .query_photos(&PhotoQuery {
            album_id: Some(album.id),
            ..Default::default()
        })
        .expect("album query");
    assert_eq!(album_res.total, 1);

    let detail = db.get_photo_detail(id1).expect("detail");
    assert_eq!(
        detail.tags,
        vec!["gunung".to_string(), "liburan".to_string()]
    );
}

#[test]
fn thumbnail_cache_generates_webp_in_parallel_and_reuses_cache() {
    let dir = tempdir().expect("tempdir");
    let cache_dir = dir.path().join("cache");
    let img_a = dir.path().join("a.png");
    let img_b = dir.path().join("b.png");
    create_test_png(&img_a, 800, 600);
    create_test_png(&img_b, 600, 800);

    let inputs = vec![(img_a.clone(), 1u8), (img_b.clone(), 1u8)];
    let paths = generate_thumbnails_batch(&inputs, &cache_dir, 256);
    assert_eq!(paths.len(), 2);
    assert!(paths[0].as_ref().expect("thumb a").exists());
    assert!(paths[1].as_ref().expect("thumb b").exists());

    let cached = get_or_create_thumbnail(&img_a, 1, &cache_dir, 256).expect("cached");
    assert_eq!(cached, *paths[0].as_ref().expect("thumb a"));
}

#[test]
fn protocol_routes_and_resolves_indexed_media_only() {
    assert_eq!(
        parse_protocol_route("/thumb/42"),
        Some(ProtocolRoute::Thumb(42))
    );
    assert_eq!(
        parse_protocol_route("/image/99"),
        Some(ProtocolRoute::Image(99))
    );
    assert_eq!(parse_protocol_route("/../../etc/passwd"), None);

    let dir = tempdir().expect("tempdir");
    let db_path = dir.path().join("library.db");
    let cache_dir = dir.path().join("cache");
    let photo_dir = dir.path().join("photos");
    fs::create_dir_all(&photo_dir).expect("mkdir");
    let p = photo_dir.join("sky.png");
    create_test_png(&p, 300, 200);

    let db = LibraryDb::open(&db_path).expect("db");
    let folder = db.add_folder(&photo_dir).expect("folder");
    scan_folder_sync(&db, &folder, &cache_dir, |_| {}).expect("scan");
    let id = db.query_photos(&PhotoQuery::default()).expect("q").items[0].id;

    let thumb_resp = resolve_protocol_response(&db, &cache_dir, &format!("/thumb/{id}"))
        .expect("thumb response");
    assert_eq!(thumb_resp.mime_type, "image/webp");
    assert!(!thumb_resp.bytes.is_empty());

    let image_resp = resolve_protocol_response(&db, &cache_dir, &format!("/image/{id}"))
        .expect("image response");
    assert_eq!(image_resp.mime_type, "image/png");
    assert!(!image_resp.bytes.is_empty());

    assert!(resolve_protocol_response(&db, &cache_dir, "/image/999999").is_err());
}

#[test]
fn watcher_detects_new_image_file() {
    assert!(is_supported_image(std::path::Path::new("photo.JPG")));
    assert!(!is_supported_image(std::path::Path::new("notes.txt")));

    let dir = tempdir().expect("tempdir");
    let watch_dir = dir.path().join("watched");
    fs::create_dir_all(&watch_dir).expect("mkdir");

    let (tx, rx) = std::sync::mpsc::channel();
    let mut watcher = LibraryWatcher::new(move |evt| {
        let _ = tx.send(evt);
    })
    .expect("create watcher");
    watcher.watch(&watch_dir).expect("watch dir");

    let new_img = watch_dir.join("fresh.png");
    create_test_png(&new_img, 120, 90);

    let evt = rx
        .recv_timeout(Duration::from_secs(5))
        .expect("expected filesystem event for new image");
    assert!(matches!(
        evt.kind,
        LibraryChangedKind::Created | LibraryChangedKind::Modified
    ));
}
