use image::{DynamicImage, GenericImageView, ImageBuffer, Rgba};

use vistra_lib::imaging::params::{CropRect, EditParams, FilterId};
use vistra_lib::imaging::pipeline::{
    apply_edit_pipeline, compute_auto_enhance, compute_auto_white_balance,
};

fn make_sample_image(w: u32, h: u32, r: u8, g: u8, b: u8) -> DynamicImage {
    let buf: ImageBuffer<Rgba<u8>, Vec<u8>> =
        ImageBuffer::from_fn(w, h, |_, _| Rgba([r, g, b, 255]));
    DynamicImage::ImageRgba8(buf)
}

#[test]
fn default_edit_params_preserves_image() {
    let img = make_sample_image(64, 48, 120, 90, 60);
    let out = apply_edit_pipeline(&img, &EditParams::default());
    assert_eq!(out.dimensions(), (64, 48));
    assert_eq!(out.get_pixel(10, 10), Rgba([120, 90, 60, 255]));
}

#[test]
fn crop_and_rotation_change_dimensions_accurately() {
    let img = make_sample_image(100, 80, 100, 100, 100);
    let mut params = EditParams::default();
    params.crop.rect = CropRect {
        x: 0.2,
        y: 0.25,
        width: 0.6,
        height: 0.5,
    };
    params.crop.rotate_quarter_turns = 1;
    let out = apply_edit_pipeline(&img, &params);
    // 100x80 rotated 90deg -> 80x100, then cropped to 0.6 x 0.5 -> 48x50
    assert_eq!(out.dimensions(), (48, 50));
}

#[test]
fn saturation_minus_100_and_exposure_plus_one_modify_pixels() {
    let img = make_sample_image(32, 32, 140, 60, 40);
    let mut params = EditParams::default();
    params.color.saturation = -100.0;
    let gray = apply_edit_pipeline(&img, &params);
    let p = gray.get_pixel(8, 8);
    assert!((p[0] as i32 - p[1] as i32).abs() <= 2);
    assert!((p[1] as i32 - p[2] as i32).abs() <= 2);

    let mut exp_params = EditParams::default();
    exp_params.light.exposure = 1.0;
    let bright = apply_edit_pipeline(&img, &exp_params);
    let pb = bright.get_pixel(8, 8);
    assert!(pb[0] > 140 && pb[1] > 60);

    let mut filter_params = EditParams::default();
    filter_params.filter.id = FilterId::Sepia;
    filter_params.filter.intensity = 100.0;
    let sepia = apply_edit_pipeline(&img, &filter_params);
    assert_ne!(sepia.get_pixel(8, 8), Rgba([140, 60, 40, 255]));
}

#[test]
fn auto_enhance_and_white_balance_return_valid_adjustments() {
    // Dark cool-tinted image
    let img = make_sample_image(64, 64, 30, 40, 65);
    let light = compute_auto_enhance(&img);
    assert!(light.exposure > 0.0 || light.brightness > 0.0);

    let (temp, tint) = compute_auto_white_balance(&img);
    assert!((-100.0..=100.0).contains(&temp));
    assert!((-100.0..=100.0).contains(&tint));
}
