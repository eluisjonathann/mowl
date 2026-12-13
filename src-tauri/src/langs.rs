//! Interface languages: the `lang` folder next to `settings.toml`.
//!
//! English is compiled into the front end; every other language is a file here:
//!
//!   * `de.json`       — a language, delivered with each release (`lang.zip`) and
//!                       replaced by the updater (`update::sync_languages`)
//!   * `de.user.json`  — the user's own changes to that language (single texts, or
//!                       a whole language of their own); never written by Mowl
//!
//! Both are plain JSON objects of `"key": "text"` pairs (plus `"_name"`, the
//! language's name in itself). The front end merges the two; this module only
//! finds and parses the files, and skips whatever is malformed.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

/// Language files are tiny; anything bigger is not one.
pub const MAX_FILE: u64 = 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct LangFile {
    pub code: String,
    pub user: bool,
    pub strings: HashMap<String, String>,
}

/// The `lang` folder that belongs to the settings file at `settings_path`.
/// Debug builds can point it elsewhere with `MOWL_LANG_DIR` (development, tests).
pub fn dir(settings_path: &Path) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(d) = std::env::var_os("MOWL_LANG_DIR") {
        return Some(PathBuf::from(d));
    }
    Some(settings_path.parent()?.join("lang"))
}

/// `de.json` → ("de", false), `pt-br.user.json` → ("pt-br", true). Codes are
/// lower case letters, digits and `-`, starting with a letter; anything else
/// (`.stamp`, `notes.txt`, `lang.zip`, …) is not a language file.
pub fn parse_name(file_name: &str) -> Option<(String, bool)> {
    let lower = file_name.to_ascii_lowercase();
    let stem = lower.strip_suffix(".json")?;
    let (code, user) = match stem.strip_suffix(".user") {
        Some(c) => (c, true),
        None => (stem, false),
    };
    let ok = (2..=12).contains(&code.len())
        && code.starts_with(|c: char| c.is_ascii_lowercase())
        && code.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    ok.then(|| (code.to_string(), user))
}

/// Text values of a language file; `None` if it is not a JSON object.
pub fn parse(src: &str) -> Option<HashMap<String, String>> {
    let Value::Object(map) = serde_json::from_str::<Value>(src.trim_start_matches('\u{feff}')).ok()? else {
        return None;
    };
    Some(
        map.into_iter()
            .filter_map(|(k, v)| match v {
                Value::String(s) => Some((k, s)),
                _ => None,
            })
            .collect(),
    )
}

/// Every readable language file in `dir`.
pub fn load(dir: &Path) -> Vec<LangFile> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut files = Vec::new();
    for e in entries.flatten() {
        let path = e.path();
        let Some((code, user)) = path.file_name().and_then(|n| n.to_str()).and_then(parse_name) else { continue };
        if e.metadata().map_or(true, |m| !m.is_file() || m.len() > MAX_FILE) {
            continue;
        }
        if let Some(strings) = fs::read_to_string(&path).ok().and_then(|s| parse(&s)) {
            files.push(LangFile { code, user, strings });
        }
    }
    files.sort_by(|a, b| (&a.code, a.user).cmp(&(&b.code, b.user)));
    files
}

/// Whether `dir` holds at least one delivered language besides English
/// (English is built in; a lone `en.json` is only the translators' template).
pub fn has_delivered(dir: &Path) -> bool {
    load(dir).iter().any(|f| !f.user && f.code != "en")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        assert_eq!(parse_name("de.json"), Some(("de".into(), false)));
        assert_eq!(parse_name("DE.user.JSON"), Some(("de".into(), true)));
        assert_eq!(parse_name("pt-br.json"), Some(("pt-br".into(), false)));
        for bad in [".stamp", "lang.zip", "de.txt", "x.json", "1de.json", "de..json", "../de.json", ".user.json", "de.user.user.json"] {
            assert_eq!(parse_name(bad), None, "{bad}");
        }
    }

    #[test]
    fn parses_strings_only() {
        let m = parse("\u{feff}{\"_name\":\"Deutsch\",\"a\":\"b\",\"n\":3,\"o\":{}}").unwrap();
        assert_eq!(m.len(), 2);
        assert_eq!(m["a"], "b");
        assert!(parse("[1]").is_none());
        assert!(parse("{broken").is_none());
    }

    #[test]
    fn loads_base_and_user_files() {
        let d = std::env::temp_dir().join(format!("mowl-lang-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("de.json"), r#"{"_name":"Deutsch","a":"1"}"#).unwrap();
        fs::write(d.join("de.user.json"), r#"{"a":"2"}"#).unwrap();
        fs::write(d.join("bad.json"), "nope").unwrap();
        fs::write(d.join(".stamp"), "x").unwrap();
        let files = load(&d);
        assert_eq!(files.len(), 2);
        assert!(!files[0].user && files[1].user);
        assert!(has_delivered(&d));
        let _ = fs::remove_dir_all(&d);
    }
}
