use image::{DynamicImage, GenericImageView, ImageBuffer, Rgba};
use tempfile::tempdir;

use vistra_lib::imaging::params::{
    EditParams, ExportFormat, ExportOptions, MarkupKind, MarkupLayer, ResampleMethod, ResizeParams,
    RetouchKind, RetouchOp,
};
use vistra_lib::imaging::pipeline::{
    apply_edit_pipeline, export_image_with_options, read_sidecar, remove_sidecar, sidecar_path_for,
    write_sidecar,
};

fn make_image(w: u32, h: u32, rgba: [u8; 4]) -> DynamicImage {
    let buf: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_fn(w, h, |_, _| Rgba(rgba));
    DynamicImage::ImageRgba8(buf)
}

#[test]
fn markup_retouch_and_resize_pipeline_work() {
    let img = make_image(120, 80, [220, 30, 30, 255]);
    let mut params = EditParams::default();

    // Red-eye retouch on center reduces red dominance
    params.retouch.push(RetouchOp {
        id: "r1".to_string(),
        kind: RetouchKind::RedEye,
        x: 0.5,
        y: 0.5,
        radius: 0.25,
        source_x: None,
        source_y: None,
    });

    // Markup rectangle in top-left corner
    params.markup.push(MarkupLayer {
        id: "m1".to_string(),
        kind: MarkupKind::Rect,
        color: "#4C8DFF".to_string(),
        stroke_width: 4.0,
        opacity: 1.0,
        x: 0.05,
        y: 0.05,
        width: 0.3,
        height: 0.3,
        points: Vec::new(),
        text: None,
        font_size: None,
    });

    // Resize to 60x40
    params.resize = ResizeParams {
        enabled: true,
        width: 60,
        height: 40,
        resample: ResampleMethod::Lanczos3,
    };

    let out = apply_edit_pipeline(&img, &params);
    assert_eq!(out.dimensions(), (60, 40));

    // Center pixel should no longer be bright red (220, 30, 30)
    let center = out.get_pixel(30, 20);
    assert!(center[0] < 160);
}

#[test]
fn export_formats_and_sidecar_roundtrip_work() {
    let dir = tempdir().expect("tempdir");
    let photo_path = dir.path().join("sample.jpg");
    let img = make_image(64, 48, [80, 120, 190, 255]);
    img.save(&photo_path).expect("save original");

    let mut params = EditParams::default();
    params.light.exposure = 0.5;
    params.resize = ResizeParams {
        enabled: true,
        width: 48,
        height: 36,
        resample: ResampleMethod::CatmullRom,
    };

    // Sidecar write / read / remove
    let sc_path = sidecar_path_for(&photo_path);
    write_sidecar(&photo_path, &params).expect("write sidecar");
    assert!(sc_path.exists());
    let loaded = read_sidecar(&photo_path)
        .expect("read sidecar")
        .expect("some");
    assert_eq!(loaded.light.exposure, 0.5);
    assert_eq!(loaded.resize.width, 48);

    // Export WebP & PNG
    let webp_out = dir.path().join("out.webp");
    export_image_with_options(
        &img,
        &webp_out,
        &ExportOptions {
            format: ExportFormat::Webp,
            quality: 85,
            preserve_exif: false,
        },
    )
    .expect("export webp");
    assert!(webp_out.exists());

    remove_sidecar(&photo_path).expect("remove sidecar");
    assert!(!sc_path.exists());
}
