use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleCue {
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrack {
    pub id: String,
    pub label: String,
    pub language: String,
    pub format: String,
    pub cues: Vec<SubtitleCue>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VideoChapter {
    pub title: String,
    pub start_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedMediaExtras {
    tracks: Vec<SubtitleTrack>,
    chapters: Vec<VideoChapter>,
}

const ID_EBML: u32 = 0x1A45_DFA3;
const ID_SEGMENT: u32 = 0x1853_8067;
const ID_INFO: u32 = 0x1549_A966;
const ID_TIMECODE_SCALE: u32 = 0x2AD7_B1;
const ID_TRACKS: u32 = 0x1654_AE6B;
const ID_TRACK_ENTRY: u32 = 0xAE;
const ID_TRACK_NUMBER: u32 = 0xD7;
const ID_TRACK_TYPE: u32 = 0x83;
const ID_CODEC_ID: u32 = 0x86;
const ID_LANGUAGE: u32 = 0x22B5_9C;
const ID_LANGUAGE_BCP47: u32 = 0x22B5_9D;
const ID_NAME: u32 = 0x536E;
const ID_CLUSTER: u32 = 0x1F43_B675;
const ID_CLUSTER_TIMECODE: u32 = 0xE7;
const ID_BLOCK_GROUP: u32 = 0xA0;
const ID_BLOCK: u32 = 0xA1;
const ID_BLOCK_DURATION: u32 = 0x9B;
const ID_SIMPLE_BLOCK: u32 = 0xA3;
const ID_CHAPTERS: u32 = 0x1043_A770;
const ID_EDITION_ENTRY: u32 = 0x45B9;
const ID_CHAPTER_ATOM: u32 = 0xB6;
const ID_CHAPTER_TIME_START: u32 = 0x91;
const ID_CHAPTER_DISPLAY: u32 = 0x80;
const ID_CHAP_STRING: u32 = 0x85;

#[derive(Debug, Clone)]
struct MkvSubTrackMeta {
    track_number: u64,
    codec_id: String,
    language: String,
    name: String,
}

fn read_vint_id<R: Read>(r: &mut R) -> Option<u32> {
    let mut b0 = [0u8; 1];
    if r.read_exact(&mut b0).is_err() {
        return None;
    }
    let first = b0[0];
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    if len > 4 {
        return None;
    }
    let mut val = u32::from(first);
    for _ in 1..len {
        let mut bn = [0u8; 1];
        if r.read_exact(&mut bn).is_err() {
            return None;
        }
        val = (val << 8) | u32::from(bn[0]);
    }
    Some(val)
}

fn read_vint_size<R: Read>(r: &mut R) -> Option<(u64, bool)> {
    let mut b0 = [0u8; 1];
    if r.read_exact(&mut b0).is_err() {
        return None;
    }
    let first = b0[0];
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    if len > 8 {
        return None;
    }
    let mask = if len == 8 { 0 } else { (1u8 << (8 - len)) - 1 };
    let mut val = u64::from(first & mask);
    let mut all_ones_mask = u64::from(mask);
    for _ in 1..len {
        let mut bn = [0u8; 1];
        if r.read_exact(&mut bn).is_err() {
            return None;
        }
        val = (val << 8) | u64::from(bn[0]);
        all_ones_mask = (all_ones_mask << 8) | 0xFF;
    }
    let is_unknown = val == all_ones_mask;
    Some((val, is_unknown))
}

fn read_vint_uint_slice(data: &[u8]) -> Option<(u64, usize)> {
    let first = *data.first()?;
    if first == 0 {
        return None;
    }
    let len = first.leading_zeros() as usize + 1;
    if len > 8 || data.len() < len {
        return None;
    }
    let mask = if len == 8 { 0 } else { (1u8 << (8 - len)) - 1 };
    let mut val = u64::from(first & mask);
    for &b in &data[1..len] {
        val = (val << 8) | u64::from(b);
    }
    Some((val, len))
}

fn read_uint_be(bytes: &[u8]) -> u64 {
    let mut v = 0u64;
    for &b in bytes.iter().take(8) {
        v = (v << 8) | u64::from(b);
    }
    v
}

fn read_exact_vec<R: Read>(r: &mut R, len: usize) -> Option<Vec<u8>> {
    if len > 16 * 1024 * 1024 {
        return None;
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf).ok()?;
    Some(buf)
}

fn skip_bytes<R: Seek>(r: &mut R, len: u64) -> bool {
    if len == 0 {
        return true;
    }
    let Ok(rem) = i64::try_from(len) else {
        return false;
    };
    r.seek(SeekFrom::Current(rem)).is_ok()
}

/// Strips ASS/SSA override tags (`{\...}`), HTML tags, and normalizes line breaks.
pub fn clean_subtitle_text(raw: &str, is_ass: bool) -> String {
    let payload = if is_ass {
        // Matroska S_TEXT/ASS block format: ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text (8 commas)
        let mut commas = 0usize;
        let mut split_idx = None;
        for (idx, ch) in raw.char_indices() {
            if ch == ',' {
                commas += 1;
                if commas == 8 {
                    split_idx = Some(idx + 1);
                    break;
                }
            }
        }
        match split_idx {
            Some(i) => &raw[i..],
            None => raw,
        }
    } else {
        raw
    };

    let normalized = payload
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\h", " ");

    // Strip {...} ASS override tags and <...> HTML-style formatting tags
    let mut out = String::with_capacity(normalized.len());
    let mut in_brace = false;
    let mut in_angle = false;
    let mut skip_drawing = false;
    let mut tag_buf = String::new();

    for ch in normalized.chars() {
        if ch == '{' && !in_angle {
            in_brace = true;
            tag_buf.clear();
            continue;
        }
        if in_brace {
            if ch == '}' {
                in_brace = false;
                if tag_buf.contains("\\p1") || tag_buf.contains("\\p2") || tag_buf.contains("\\p4") {
                    skip_drawing = true;
                } else if tag_buf.contains("\\p0") {
                    skip_drawing = false;
                }
            } else {
                tag_buf.push(ch);
            }
            continue;
        }
        if ch == '<' {
            in_angle = true;
            continue;
        }
        if in_angle {
            if ch == '>' {
                in_angle = false;
            }
            continue;
        }
        if !skip_drawing {
            out.push(ch);
        }
    }

    out.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn parse_track_entry(buf: &[u8]) -> Option<MkvSubTrackMeta> {
    let mut pos = 0usize;
    let mut track_number = 0u64;
    let mut track_type = 0u64;
    let mut codec_id = String::new();
    let mut language = String::new();
    let mut bcp47 = String::new();
    let mut name = String::new();

    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let id = read_vint_id(&mut slice)?;
        let (sz, is_unk) = read_vint_size(&mut slice)?;
        let header_len = before - slice.len();
        pos += header_len;
        if is_unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;

        match id {
            ID_TRACK_NUMBER => track_number = read_uint_be(body),
            ID_TRACK_TYPE => track_type = read_uint_be(body),
            ID_CODEC_ID => codec_id = String::from_utf8_lossy(body).trim_matches('\0').to_string(),
            ID_LANGUAGE => language = String::from_utf8_lossy(body).trim_matches('\0').to_string(),
            ID_LANGUAGE_BCP47 => {
                bcp47 = String::from_utf8_lossy(body).trim_matches('\0').to_string();
            }
            ID_NAME => name = String::from_utf8_lossy(body).trim_matches('\0').to_string(),
            _ => {}
        }
    }

    // TrackType 0x11 (17) == subtitle
    if track_type != 0x11 || track_number == 0 {
        return None;
    }
    let upper = codec_id.to_ascii_uppercase();
    if !upper.starts_with("S_TEXT/") {
        return None;
    }

    let final_lang = if !bcp47.is_empty() {
        bcp47
    } else if !language.is_empty() {
        language
    } else {
        "und".to_string()
    };

    Some(MkvSubTrackMeta {
        track_number,
        codec_id,
        language: final_lang,
        name,
    })
}

fn parse_tracks_element(buf: &[u8]) -> Vec<MkvSubTrackMeta> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let Some(id) = read_vint_id(&mut slice) else {
            break;
        };
        let Some((sz, is_unk)) = read_vint_size(&mut slice) else {
            break;
        };
        pos += before - slice.len();
        if is_unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;
        if id == ID_TRACK_ENTRY {
            if let Some(meta) = parse_track_entry(body) {
                out.push(meta);
            }
        }
    }
    out
}

fn parse_info_timecode_scale(buf: &[u8]) -> u64 {
    let mut pos = 0usize;
    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let Some(id) = read_vint_id(&mut slice) else {
            break;
        };
        let Some((sz, is_unk)) = read_vint_size(&mut slice) else {
            break;
        };
        pos += before - slice.len();
        if is_unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;
        if id == ID_TIMECODE_SCALE {
            let v = read_uint_be(body);
            if v > 0 {
                return v;
            }
        }
    }
    1_000_000
}

fn parse_block_header(buf: &[u8]) -> Option<(u64, i16, usize)> {
    let (track_num, vlen) = read_vint_uint_slice(buf)?;
    if buf.len() < vlen + 3 {
        return None;
    }
    let rel_tc = i16::from_be_bytes([buf[vlen], buf[vlen + 1]]);
    Some((track_num, rel_tc, vlen + 3))
}

fn parse_chapter_display(buf: &[u8]) -> Option<String> {
    let mut pos = 0usize;
    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let id = read_vint_id(&mut slice)?;
        let (sz, unk) = read_vint_size(&mut slice)?;
        pos += before - slice.len();
        if unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;
        if id == ID_CHAP_STRING {
            let clean = String::from_utf8_lossy(body)
                .trim_matches('\0')
                .trim()
                .to_string();
            if !clean.is_empty() {
                return Some(clean);
            }
        }
    }
    None
}

fn parse_chapter_atom(buf: &[u8], out: &mut Vec<VideoChapter>) {
    let mut pos = 0usize;
    let mut start_ns: Option<u64> = None;
    let mut title: Option<String> = None;
    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let Some(id) = read_vint_id(&mut slice) else {
            break;
        };
        let Some((sz, unk)) = read_vint_size(&mut slice) else {
            break;
        };
        pos += before - slice.len();
        if unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;
        match id {
            ID_CHAPTER_TIME_START => start_ns = Some(read_uint_be(body)),
            ID_CHAPTER_DISPLAY => {
                if title.is_none() {
                    title = parse_chapter_display(body);
                }
            }
            ID_CHAPTER_ATOM => parse_chapter_atom(body, out),
            _ => {}
        }
    }
    if let Some(ns) = start_ns {
        out.push(VideoChapter {
            title: title.unwrap_or_else(|| format!("Chapter {}", out.len() + 1)),
            start_sec: (ns as f64) / 1_000_000_000.0,
        });
    }
}

fn parse_chapters_element(buf: &[u8]) -> Vec<VideoChapter> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < buf.len() {
        let mut slice = &buf[pos..];
        let before = slice.len();
        let Some(id) = read_vint_id(&mut slice) else {
            break;
        };
        let Some((sz, unk)) = read_vint_size(&mut slice) else {
            break;
        };
        pos += before - slice.len();
        if unk || pos + (sz as usize) > buf.len() {
            break;
        }
        let body = &buf[pos..pos + (sz as usize)];
        pos += sz as usize;
        if id == ID_EDITION_ENTRY {
            let mut epos = 0usize;
            while epos < body.len() {
                let mut eslice = &body[epos..];
                let ebefore = eslice.len();
                let Some(eid) = read_vint_id(&mut eslice) else {
                    break;
                };
                let Some((esz, eunk)) = read_vint_size(&mut eslice) else {
                    break;
                };
                epos += ebefore - eslice.len();
                if eunk || epos + (esz as usize) > body.len() {
                    break;
                }
                let ebody = &body[epos..epos + (esz as usize)];
                epos += esz as usize;
                if eid == ID_CHAPTER_ATOM {
                    parse_chapter_atom(ebody, &mut out);
                }
            }
        }
    }
    out.sort_by(|a, b| a.start_sec.total_cmp(&b.start_sec));
    out
}

fn parse_mkv_subtitles_and_chapters(path: &Path) -> (Vec<SubtitleTrack>, Vec<VideoChapter>) {
    let Ok(file) = File::open(path) else {
        return (Vec::new(), Vec::new());
    };
    let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    if file_len == 0 {
        return (Vec::new(), Vec::new());
    }

    let mut r = BufReader::with_capacity(64 * 1024, file);

    // Verify EBML header and locate Segment
    let mut segment_end = file_len;
    let mut found_segment = false;
    while let Ok(pos) = r.stream_position() {
        if pos >= file_len {
            break;
        }
        let Some(id) = read_vint_id(&mut r) else {
            break;
        };
        let Some((sz, is_unk)) = read_vint_size(&mut r) else {
            break;
        };
        if id == ID_SEGMENT {
            if !is_unk {
                if let Ok(cur) = r.stream_position() {
                    segment_end = cur.saturating_add(sz).min(file_len);
                }
            }
            found_segment = true;
            break;
        }
        if id == ID_EBML {
            if !skip_bytes(&mut r, sz) {
                break;
            }
        } else if !is_unk {
            if !skip_bytes(&mut r, sz) {
                break;
            }
        } else {
            break;
        }
    }
    if !found_segment {
        return (Vec::new(), Vec::new());
    }

    let mut timecode_scale_ns: u64 = 1_000_000; // default 1 ms per tick
    let mut sub_tracks: Vec<MkvSubTrackMeta> = Vec::new();
    let mut sub_track_map: HashMap<u64, usize> = HashMap::new();
    let mut track_cues: Vec<Vec<(f64, Option<f64>, String)>> = Vec::new();
    let mut chapters: Vec<VideoChapter> = Vec::new();

    while let Ok(pos) = r.stream_position() {
        if pos >= segment_end {
            break;
        }
        let Some(id) = read_vint_id(&mut r) else {
            break;
        };
        let Some((sz, is_unk)) = read_vint_size(&mut r) else {
            break;
        };
        let Ok(body_start) = r.stream_position() else {
            break;
        };
        let body_end = if is_unk {
            segment_end
        } else {
            body_start.saturating_add(sz).min(segment_end)
        };

        match id {
            ID_INFO if !is_unk && sz <= 1024 * 1024 => {
                if let Some(buf) = read_exact_vec(&mut r, sz as usize) {
                    timecode_scale_ns = parse_info_timecode_scale(&buf);
                }
            }
            ID_TRACKS if !is_unk && sz <= 4 * 1024 * 1024 => {
                if let Some(buf) = read_exact_vec(&mut r, sz as usize) {
                    sub_tracks = parse_tracks_element(&buf);
                    sub_track_map.clear();
                    track_cues = vec![Vec::new(); sub_tracks.len()];
                    for (idx, tr) in sub_tracks.iter().enumerate() {
                        sub_track_map.insert(tr.track_number, idx);
                    }
                }
            }
            ID_CHAPTERS if !is_unk && sz <= 4 * 1024 * 1024 => {
                if let Some(buf) = read_exact_vec(&mut r, sz as usize) {
                    chapters = parse_chapters_element(&buf);
                }
            }
            ID_CLUSTER if !sub_tracks.is_empty() => {
                let mut cluster_tc: u64 = 0;
                while let Ok(cpos) = r.stream_position() {
                    if cpos >= body_end {
                        break;
                    }
                    let Some(cid) = read_vint_id(&mut r) else {
                        break;
                    };
                    let Some((csz, c_unk)) = read_vint_size(&mut r) else {
                        break;
                    };
                    // Stop if unknown-size cluster reaches next top-level segment child
                    if c_unk && (cid == ID_CLUSTER || cid == ID_INFO || cid == ID_TRACKS) {
                        let back = 4; // conservative fallback; break cluster scan
                        let _ = back;
                        break;
                    }
                    let Ok(cbody_start) = r.stream_position() else {
                        break;
                    };
                    let cbody_end = if c_unk {
                        body_end
                    } else {
                        cbody_start.saturating_add(csz).min(body_end)
                    };

                    match cid {
                        ID_CLUSTER_TIMECODE if !c_unk && csz <= 8 => {
                            if let Some(buf) = read_exact_vec(&mut r, csz as usize) {
                                cluster_tc = read_uint_be(&buf);
                            }
                        }
                        ID_SIMPLE_BLOCK if !c_unk && csz >= 4 => {
                            // Peek small header (up to 11 bytes) before deciding whether to read payload or seek past
                            let peek_len = (csz as usize).min(12);
                            if let Some(hdr) = read_exact_vec(&mut r, peek_len) {
                                if let Some((tnum, rel_tc, payload_off)) = parse_block_header(&hdr) {
                                    if let Some(&tidx) = sub_track_map.get(&tnum) {
                                        let rest_len = (csz as usize).saturating_sub(peek_len);
                                        let mut full = hdr;
                                        if rest_len > 0 {
                                            if let Some(rest) = read_exact_vec(&mut r, rest_len) {
                                                full.extend_from_slice(&rest);
                                            }
                                        }
                                        if payload_off < full.len() {
                                            let is_ass = sub_tracks[tidx]
                                                .codec_id
                                                .to_ascii_uppercase()
                                                .contains("ASS")
                                                || sub_tracks[tidx]
                                                    .codec_id
                                                    .to_ascii_uppercase()
                                                    .contains("SSA");
                                            let raw_str = String::from_utf8_lossy(&full[payload_off..]);
                                            let text = clean_subtitle_text(&raw_str, is_ass);
                                            if !text.is_empty() {
                                                let abs_ticks =
                                                    (cluster_tc as i64) + i64::from(rel_tc);
                                                let start_sec = (abs_ticks.max(0) as f64)
                                                    * (timecode_scale_ns as f64)
                                                    / 1_000_000_000.0;
                                                track_cues[tidx].push((start_sec, None, text));
                                            }
                                        }
                                    } else {
                                        let skip_rem = csz.saturating_sub(peek_len as u64);
                                        if !skip_bytes(&mut r, skip_rem) {
                                            break;
                                        }
                                    }
                                } else if !r.seek(SeekFrom::Start(cbody_end)).is_ok() {
                                    break;
                                }
                            }
                        }
                        ID_BLOCK_GROUP if !c_unk && csz <= 2 * 1024 * 1024 => {
                            // Peek child Block ID + header inside BlockGroup, or read small BlockGroup
                            // Note: video frames rarely use BlockGroup in modern muxers, and when they do,
                            // we only read BlockGroup if <= 512 KB, or inspect first element!
                            if csz > 64 * 1024 {
                                let _ = r.seek(SeekFrom::Start(cbody_end));
                            } else if let Some(bg_buf) = read_exact_vec(&mut r, csz as usize) {
                                let mut bg_pos = 0usize;
                                let mut block_data: Option<&[u8]> = None;
                                let mut dur_ticks: Option<u64> = None;

                                while bg_pos < bg_buf.len() {
                                    let mut slice = &bg_buf[bg_pos..];
                                    let before = slice.len();
                                    let Some(bid) = read_vint_id(&mut slice) else {
                                        break;
                                    };
                                    let Some((bsz, bunk)) = read_vint_size(&mut slice) else {
                                        break;
                                    };
                                    bg_pos += before - slice.len();
                                    if bunk || bg_pos + (bsz as usize) > bg_buf.len() {
                                        break;
                                    }
                                    let bbody = &bg_buf[bg_pos..bg_pos + (bsz as usize)];
                                    bg_pos += bsz as usize;
                                    if bid == ID_BLOCK {
                                        block_data = Some(bbody);
                                    } else if bid == ID_BLOCK_DURATION {
                                        dur_ticks = Some(read_uint_be(bbody));
                                    }
                                }

                                if let Some(bdata) = block_data {
                                    if let Some((tnum, rel_tc, payload_off)) =
                                        parse_block_header(bdata)
                                    {
                                        if let Some(&tidx) = sub_track_map.get(&tnum) {
                                            if payload_off < bdata.len() {
                                                let is_ass = sub_tracks[tidx]
                                                    .codec_id
                                                    .to_ascii_uppercase()
                                                    .contains("ASS")
                                                    || sub_tracks[tidx]
                                                        .codec_id
                                                        .to_ascii_uppercase()
                                                        .contains("SSA");
                                                let raw_str =
                                                    String::from_utf8_lossy(&bdata[payload_off..]);
                                                let text = clean_subtitle_text(&raw_str, is_ass);
                                                if !text.is_empty() {
                                                    let abs_ticks =
                                                        (cluster_tc as i64) + i64::from(rel_tc);
                                                    let start_sec = (abs_ticks.max(0) as f64)
                                                        * (timecode_scale_ns as f64)
                                                        / 1_000_000_000.0;
                                                    let end_sec = dur_ticks.map(|dt| {
                                                        start_sec
                                                            + (dt as f64)
                                                                * (timecode_scale_ns as f64)
                                                                / 1_000_000_000.0
                                                    });
                                                    track_cues[tidx]
                                                        .push((start_sec, end_sec, text));
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        _ => {
                            if !c_unk {
                                if !skip_bytes(&mut r, csz) {
                                    break;
                                }
                            } else {
                                break;
                            }
                        }
                    }
                }
            }
            _ => {
                if !is_unk {
                    if !skip_bytes(&mut r, sz) {
                        break;
                    }
                } else {
                    break;
                }
            }
        }
    }

    let mut result = Vec::new();
    for (idx, meta) in sub_tracks.into_iter().enumerate() {
        let mut raw_cues = std::mem::take(&mut track_cues[idx]);
        if raw_cues.is_empty() {
            continue;
        }
        raw_cues.sort_by(|a, b| a.0.total_cmp(&b.0));

        let mut cues = Vec::with_capacity(raw_cues.len());
        for i in 0..raw_cues.len() {
            let (start_sec, opt_end, ref text) = raw_cues[i];
            let next_start = raw_cues.get(i + 1).map(|c| c.0);
            let end_sec = match opt_end {
                Some(e) if e > start_sec => e,
                _ => match next_start {
                    Some(ns) if ns > start_sec => (start_sec + 4.0).min(ns),
                    _ => start_sec + 4.0,
                },
            };
            cues.push(SubtitleCue {
                start_sec,
                end_sec,
                text: text.clone(),
            });
        }

        let label = if !meta.name.is_empty() {
            format!("{} ({})", meta.name, meta.language.to_uppercase())
        } else {
            format!("Trek {} ({})", idx + 1, meta.language.to_uppercase())
        };

        result.push(SubtitleTrack {
            id: format!("mkv-{}", meta.track_number),
            label,
            language: meta.language,
            format: meta.codec_id,
            cues,
        });
    }
    (result, chapters)
}

fn parse_timestamp_to_sec(raw: &str) -> Option<f64> {
    let clean = raw.trim().replace(',', ".");
    let parts: Vec<&str> = clean.split(':').collect();
    match parts.len() {
        3 => {
            let h: f64 = parts[0].parse().ok()?;
            let m: f64 = parts[1].parse().ok()?;
            let s: f64 = parts[2].parse().ok()?;
            Some(h * 3600.0 + m * 60.0 + s)
        }
        2 => {
            let m: f64 = parts[0].parse().ok()?;
            let s: f64 = parts[1].parse().ok()?;
            Some(m * 60.0 + s)
        }
        _ => None,
    }
}

pub fn parse_srt_or_vtt(content: &str) -> Vec<SubtitleCue> {
    let text = content.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut cues = Vec::new();
    for block in text.split("\n\n") {
        let lines: Vec<&str> = block.lines().map(str::trim).collect();
        let Some(arrow_idx) = lines.iter().position(|l| l.contains("-->")) else {
            continue;
        };
        let timing_line = lines[arrow_idx];
        let Some((left, right_all)) = timing_line.split_once("-->") else {
            continue;
        };
        let right = right_all.split_whitespace().next().unwrap_or("");
        let (Some(start_sec), Some(end_sec)) =
            (parse_timestamp_to_sec(left), parse_timestamp_to_sec(right))
        else {
            continue;
        };
        if end_sec <= start_sec {
            continue;
        }
        let body = lines[arrow_idx + 1..].join("\n");
        let cleaned = clean_subtitle_text(&body, false);
        if !cleaned.is_empty() {
            cues.push(SubtitleCue {
                start_sec,
                end_sec,
                text: cleaned,
            });
        }
    }
    cues
}

pub fn parse_ass_file(content: &str) -> Vec<SubtitleCue> {
    let text = content.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut cues = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix("Dialogue:") else {
            continue;
        };
        let parts: Vec<&str> = rest.splitn(10, ',').collect();
        if parts.len() < 10 {
            continue;
        }
        let (Some(start_sec), Some(end_sec)) = (
            parse_timestamp_to_sec(parts[1]),
            parse_timestamp_to_sec(parts[2]),
        ) else {
            continue;
        };
        if end_sec <= start_sec {
            continue;
        }
        let cleaned = clean_subtitle_text(parts[9], false);
        if !cleaned.is_empty() {
            cues.push(SubtitleCue {
                start_sec,
                end_sec,
                text: cleaned,
            });
        }
    }
    cues.sort_by(|a, b| a.start_sec.total_cmp(&b.start_sec));
    cues
}

fn parse_subtitle_cues_by_ext(ext: &str, raw: &str) -> Vec<SubtitleCue> {
    if ext == "ass" || ext == "ssa" {
        parse_ass_file(raw)
    } else {
        parse_srt_or_vtt(raw)
    }
}

/// Loads and parses an external `.srt`, `.vtt`, `.ass`, or `.ssa` subtitle file chosen by the user.
pub fn load_external_subtitle_track(path: &Path) -> AppResult<SubtitleTrack> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "srt" | "vtt" | "ass" | "ssa") {
        return Err(AppError::InvalidPath(format!(
            "Unsupported subtitle format: .{ext}"
        )));
    }
    let raw = fs::read_to_string(path).map_err(|e| {
        AppError::Internal(format!("Cannot read subtitle file {}: {e}", path.display()))
    })?;
    let cues = parse_subtitle_cues_by_ext(&ext, &raw);
    if cues.is_empty() {
        return Err(AppError::InvalidPath(
            "No valid subtitle cues found in selected file".to_string(),
        ));
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Subtitle");
    let unique_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok(SubtitleTrack {
        id: format!("manual-{unique_ms}"),
        label: format!("{file_name} · .{}", ext),
        language: "ext".to_string(),
        format: ext.to_ascii_uppercase(),
        cues,
    })
}

fn find_sidecar_subtitles(video_path: &Path) -> Vec<SubtitleTrack> {
    let Some(parent) = video_path.parent() else {
        return Vec::new();
    };
    let Some(stem) = video_path.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };
    let stem_lower = stem.to_ascii_lowercase();
    let search_dirs = [
        parent.to_path_buf(),
        parent.join("Subs"),
        parent.join("Subtitles"),
        parent.join("subs"),
        parent.join("subtitles"),
    ];

    let mut seen: HashSet<String> = HashSet::new();
    let mut tracks = Vec::new();
    for dir in search_dirs {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !matches!(ext.as_str(), "srt" | "vtt" | "ass" | "ssa") {
                continue;
            }
            let fstem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let matches_stem =
                fstem == stem_lower || fstem.starts_with(&format!("{stem_lower}."));
            if !matches_stem {
                continue;
            }
            #[cfg(windows)]
            let key = p.to_string_lossy().to_ascii_lowercase();
            #[cfg(not(windows))]
            let key = p.to_string_lossy().to_string();
            if !seen.insert(key) {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&p) else {
                continue;
            };
            let cues = parse_subtitle_cues_by_ext(&ext, &raw);
            if cues.is_empty() {
                continue;
            }
            let lang_suffix = fstem
                .strip_prefix(&format!("{stem_lower}."))
                .unwrap_or("ext")
                .to_uppercase();
            tracks.push(SubtitleTrack {
                id: format!("sidecar-{}", tracks.len()),
                label: format!("Eksternal ({lang_suffix}) · .{}", ext),
                language: lang_suffix,
                format: ext.to_ascii_uppercase(),
                cues,
            });
        }
    }
    tracks
}

fn subtitle_cache_key(video_path: &Path) -> String {
    let mut hasher = Sha256::new();
    hasher.update(video_path.to_string_lossy().as_bytes());
    if let Ok(meta) = fs::metadata(video_path) {
        hasher.update(meta.len().to_le_bytes());
        let mod_ns = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        hasher.update(mod_ns.to_le_bytes());
    }
    if let Some(parent) = video_path.parent() {
        for sub_dir in [parent.to_path_buf(), parent.join("Subs"), parent.join("Subtitles")] {
            if let Ok(entries) = fs::read_dir(sub_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                        if matches!(
                            ext.to_ascii_lowercase().as_str(),
                            "srt" | "vtt" | "ass" | "ssa"
                        ) {
                            hasher.update(p.to_string_lossy().as_bytes());
                            if let Ok(m) = entry.metadata() {
                                hasher.update(m.len().to_le_bytes());
                            }
                        }
                    }
                }
            }
        }
    }
    let digest = hasher.finalize();
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

fn extract_bundle_cached(video_path: &Path, cache_dir: &Path) -> AppResult<CachedMediaExtras> {
    let clean = crate::library::path_util::normalize_windows_path(video_path);
    let key = subtitle_cache_key(&clean);
    let sub_cache_dir = cache_dir.join("subtitles");
    let cache_file = sub_cache_dir.join(format!("{key}.json"));
    if let Ok(raw) = fs::read_to_string(&cache_file) {
        if let Ok(parsed) = serde_json::from_str::<CachedMediaExtras>(&raw) {
            return Ok(parsed);
        }
    }

    let ext = clean
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let (mut tracks, chapters) = if ext == "mkv" || ext == "webm" {
        parse_mkv_subtitles_and_chapters(&clean)
    } else {
        (Vec::new(), Vec::new())
    };
    tracks.extend(find_sidecar_subtitles(&clean));

    let bundle = CachedMediaExtras { tracks, chapters };
    if fs::create_dir_all(&sub_cache_dir).is_ok() {
        if let Ok(json) = serde_json::to_string(&bundle) {
            let _ = fs::write(&cache_file, json);
        }
    }
    Ok(bundle)
}

/// Extracts embedded subtitle tracks from MKV/WebM files and any matching sidecar SRT/VTT/ASS files.
pub fn extract_video_subtitles(video_path: &Path) -> AppResult<Vec<SubtitleTrack>> {
    let ext = video_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let (mut tracks, _) = if ext == "mkv" || ext == "webm" {
        parse_mkv_subtitles_and_chapters(video_path)
    } else {
        (Vec::new(), Vec::new())
    };
    tracks.extend(find_sidecar_subtitles(video_path));
    Ok(tracks)
}

pub fn extract_video_subtitles_cached(
    video_path: &Path,
    cache_dir: &Path,
) -> AppResult<Vec<SubtitleTrack>> {
    Ok(extract_bundle_cached(video_path, cache_dir)?.tracks)
}

pub fn extract_video_chapters_cached(
    video_path: &Path,
    cache_dir: &Path,
) -> AppResult<Vec<VideoChapter>> {
    Ok(extract_bundle_cached(video_path, cache_dir)?.chapters)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn push_vint_id(out: &mut Vec<u8>, id: u32) {
        if id <= 0xFF {
            out.push(id as u8);
        } else if id <= 0xFFFF {
            out.extend_from_slice(&(id as u16).to_be_bytes());
        } else if id <= 0xFF_FFFF {
            let b = id.to_be_bytes();
            out.extend_from_slice(&b[1..4]);
        } else {
            out.extend_from_slice(&id.to_be_bytes());
        }
    }

    fn push_vint_size(out: &mut Vec<u8>, sz: usize) {
        if sz < 127 {
            out.push(0x80 | (sz as u8));
        } else {
            let len = sz as u32;
            let bytes = len.to_be_bytes();
            out.push(0x10 | bytes[0]);
            out.extend_from_slice(&bytes[1..]);
        }
    }

    fn elem(id: u32, body: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        push_vint_id(&mut out, id);
        push_vint_size(&mut out, body.len());
        out.extend_from_slice(body);
        out
    }

    #[test]
    fn extracts_embedded_ass_and_srt_subtitles_from_mkv() {
        let dir = TempDir::new().unwrap();
        let mkv = dir.path().join("anime.mkv");

        // Info: TimecodeScale = 1_000_000
        let info = elem(ID_INFO, &elem(ID_TIMECODE_SCALE, &1_000_000u32.to_be_bytes()));

        // Tracks: Track 1 (video), Track 2 (S_TEXT/ASS)
        let mut tr1 = Vec::new();
        tr1.extend_from_slice(&elem(ID_TRACK_NUMBER, &[1]));
        tr1.extend_from_slice(&elem(ID_TRACK_TYPE, &[1]));
        tr1.extend_from_slice(&elem(ID_CODEC_ID, b"V_MPEG4/ISO/AVC"));

        let mut tr2 = Vec::new();
        tr2.extend_from_slice(&elem(ID_TRACK_NUMBER, &[2]));
        tr2.extend_from_slice(&elem(ID_TRACK_TYPE, &[0x11]));
        tr2.extend_from_slice(&elem(ID_CODEC_ID, b"S_TEXT/ASS"));
        tr2.extend_from_slice(&elem(ID_LANGUAGE, b"ind"));
        tr2.extend_from_slice(&elem(ID_NAME, b"Indonesia"));

        let mut tracks_body = Vec::new();
        tracks_body.extend_from_slice(&elem(ID_TRACK_ENTRY, &tr1));
        tracks_body.extend_from_slice(&elem(ID_TRACK_ENTRY, &tr2));
        let tracks = elem(ID_TRACKS, &tracks_body);

        // Cluster @ 1000ms with video block + ASS subtitle BlockGroup (rel +500ms, dur 2500ms)
        let mut vid_blk = vec![0x81, 0x00, 0x00, 0x00];
        vid_blk.extend_from_slice(&[0xAA; 32]);

        let mut sub_blk = vec![0x82]; // Track 2
        sub_blk.extend_from_slice(&500i16.to_be_bytes());
        sub_blk.push(0x00);
        sub_blk.extend_from_slice(b"1,0,Default,,0,0,0,,{\\i1}Halo Dunia!{\\i0}\\NBaris kedua");

        let mut bg_body = Vec::new();
        bg_body.extend_from_slice(&elem(ID_BLOCK, &sub_blk));
        bg_body.extend_from_slice(&elem(ID_BLOCK_DURATION, &2500u16.to_be_bytes()));

        let mut cluster_body = Vec::new();
        cluster_body.extend_from_slice(&elem(ID_CLUSTER_TIMECODE, &1000u16.to_be_bytes()));
        cluster_body.extend_from_slice(&elem(ID_SIMPLE_BLOCK, &vid_blk));
        cluster_body.extend_from_slice(&elem(ID_BLOCK_GROUP, &bg_body));
        let cluster = elem(ID_CLUSTER, &cluster_body);

        let mut seg_body = Vec::new();
        seg_body.extend_from_slice(&info);
        seg_body.extend_from_slice(&tracks);
        seg_body.extend_from_slice(&cluster);

        let mut file_bytes = elem(ID_EBML, &[0x42, 0x86, 0x81, 0x01]);
        file_bytes.extend_from_slice(&elem(ID_SEGMENT, &seg_body));
        fs::write(&mkv, &file_bytes).unwrap();

        let extracted = extract_video_subtitles(&mkv).unwrap();
        assert_eq!(extracted.len(), 1);
        assert_eq!(extracted[0].language, "ind");
        assert_eq!(extracted[0].cues.len(), 1);
        assert!((extracted[0].cues[0].start_sec - 1.5).abs() < 0.01);
        assert!((extracted[0].cues[0].end_sec - 4.0).abs() < 0.01);
        assert_eq!(extracted[0].cues[0].text, "Halo Dunia!\nBaris kedua");
    }

    #[test]
    fn parses_sidecar_srt_subtitles() {
        let dir = TempDir::new().unwrap();
        let vid = dir.path().join("episode_01.mp4");
        let srt = dir.path().join("episode_01.id.srt");
        fs::write(&vid, b"dummy").unwrap();
        fs::write(
            &srt,
            "1\n00:00:01,500 --> 00:00:03,750\n<i>Selamat pagi</i>\n\n2\n00:00:05,000 --> 00:00:07,000\nBaris dua\n",
        )
        .unwrap();

        let tracks = extract_video_subtitles(&vid).unwrap();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].cues.len(), 2);
        assert_eq!(tracks[0].cues[0].text, "Selamat pagi");
        assert!((tracks[0].cues[0].start_sec - 1.5).abs() < 0.01);
        assert!((tracks[0].cues[0].end_sec - 3.75).abs() < 0.01);
    }

    #[test]
    fn loads_external_srt_file_and_rejects_unsupported_ext() {
        let dir = TempDir::new().expect("tempdir");
        let srt = dir.path().join("custom_sub.srt");
        fs::write(&srt, "1\n00:00:01,000 --> 00:00:03,000\nHalo dunia\n").expect("write srt");
        let track = load_external_subtitle_track(&srt).expect("should load valid srt");
        assert_eq!(track.format, "SRT");
        assert_eq!(track.cues.len(), 1);
        assert_eq!(track.cues[0].text, "Halo dunia");

        let bad = dir.path().join("notes.txt");
        fs::write(&bad, "not a subtitle").expect("write txt");
        assert!(load_external_subtitle_track(&bad).is_err());
    }

    #[test]
    fn caches_extracted_subtitles_and_chapters_and_scans_subs_folder() {
        let dir = TempDir::new().unwrap();
        let cache = dir.path().join("cache");
        let vid = dir.path().join("anime.mp4");
        let subs_dir = dir.path().join("Subs");
        fs::create_dir_all(&subs_dir).unwrap();
        fs::write(&vid, b"dummy").unwrap();
        fs::write(
            subs_dir.join("anime.en.srt"),
            "1\n00:00:01,000 --> 00:00:02,000\nSubfolder cue\n",
        )
        .unwrap();

        let tracks = extract_video_subtitles_cached(&vid, &cache).unwrap();
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].cues[0].text, "Subfolder cue");
        let sub_cache_dir = cache.join("subtitles");
        assert!(sub_cache_dir.exists() && fs::read_dir(&sub_cache_dir).unwrap().count() >= 1);

        // MKV chapters extraction test
        let mkv = dir.path().join("chaptered.mkv");
        let mut ch_disp = Vec::new();
        ch_disp.extend_from_slice(&elem(0x85, b"Opening"));
        let mut ch_atom = Vec::new();
        ch_atom.extend_from_slice(&elem(0x91, &12_500_000_000u64.to_be_bytes()));
        ch_atom.extend_from_slice(&elem(0x80, &ch_disp));
        let edition = elem(0x45B9, &elem(0xB6, &ch_atom));
        let chapters_el = elem(0x1043_A770, &edition);
        let mut seg_body = Vec::new();
        seg_body.extend_from_slice(&elem(ID_INFO, &elem(ID_TIMECODE_SCALE, &1_000_000u32.to_be_bytes())));
        seg_body.extend_from_slice(&chapters_el);
        let mut mkv_bytes = elem(ID_EBML, &[0x42, 0x86, 0x81, 0x01]);
        mkv_bytes.extend_from_slice(&elem(ID_SEGMENT, &seg_body));
        fs::write(&mkv, &mkv_bytes).unwrap();

        let chapters = extract_video_chapters_cached(&mkv, &cache).unwrap();
        assert_eq!(chapters.len(), 1);
        assert_eq!(chapters[0].title, "Opening");
        assert!((chapters[0].start_sec - 12.5).abs() < 0.01);
    }
}
