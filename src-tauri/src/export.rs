//! Standalone HTML export. Markdown -> GFM HTML (comrak) wrapped in a
//! self-contained page: all CSS/JS/fonts are embedded, no network needed.
//! KaTeX renders `$...$` / `$$...$$` on load; highlight.js colours code blocks.

use comrak::{markdown_to_html, Options};

use crate::assets;

const TEMPLATE: &str = include_str!("../assets/export/template.html");
const DOC_CSS: &str = include_str!("../assets/export/doc.css");
const KATEX_CSS: &str = include_str!("../assets/export/katex.min.css");
const HLJS_CSS: &str = include_str!("../assets/export/hljs.css");
const KATEX_JS: &str = include_str!("../assets/export/katex.min.js");
const AUTO_RENDER_JS: &str = include_str!("../assets/export/auto-render.min.js");
const HLJS_JS: &str = include_str!("../assets/export/highlight.min.js");

fn markdown_options() -> Options<'static> {
    let mut opts = Options::default();
    opts.extension.table = true;
    opts.extension.strikethrough = true;
    opts.extension.tasklist = true;
    opts.extension.autolink = true;
    opts.extension.footnotes = true;
    opts.extension.superscript = true;
    opts.extension.highlight = true; // ==highlighted text==
    opts.extension.math_dollars = true;
    opts.render.r#unsafe = true; // the document is the user's own content
    opts.render.github_pre_lang = true;
    opts
}

/// Stands in for an `=` that comrak must not read as a highlight delimiter.
const KEPT_EQUALS: char = '\u{E000}';

/// comrak pairs any two `==`, also the comparisons in `x==1 && y==2`. As in the
/// editor, a `==` between two ASCII letters or digits is plain text: hide it
/// from the parser. `restore_equals` puts it back, wherever it ended up.
fn shield_comparisons(markdown: &str) -> String {
    let chars: Vec<char> = markdown.chars().collect();
    let mut out = String::with_capacity(markdown.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] != '=' {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let end = i + chars[i..].iter().take_while(|&&c| c == '=').count();
        let in_word = end - i == 2
            && i > 0
            && chars[i - 1].is_ascii_alphanumeric()
            && chars.get(end).is_some_and(char::is_ascii_alphanumeric);
        for _ in i..end {
            out.push(if in_word { KEPT_EQUALS } else { '=' });
        }
        i = end;
    }
    out
}

/// Undo `shield_comparisons`, including inside link targets (percent-encoded).
fn restore_equals(html: &str) -> String {
    html.replace(KEPT_EQUALS, "=").replace("%EE%80%80", "=")
}

/// Position of the last `==` in `text` that can open a highlight: not part of a
/// word and followed by something (or by the address right after the text).
fn last_opener(text: &str) -> Option<usize> {
    text.rmatch_indices("==").map(|(i, _)| i).find(|&i| {
        let before = text[..i].chars().next_back();
        let after = text[i + 2..].chars().next();
        !before.is_some_and(|c| c.is_ascii_alphanumeric() || c == '=')
            && !after.is_some_and(|c| c.is_whitespace() || c == '=')
    })
}

/// comrak reads the closing `==` of `==https://example.com==` as part of the
/// bare address. Give it back and mark the text from the opener on.
fn repair_bare_addresses(html: &str) -> String {
    const LINK: &str = "<a href=\"";
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(at) = rest.find(LINK) {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let href = &rest[LINK.len()..];
        let link = href.find("\">").and_then(|q| {
            let label_end = href[q + 2..].find("</a>")?;
            Some((&href[..q], &href[q + 2..q + 2 + label_end]))
        });
        // the opener has to be in the text right before the link, not beyond a tag
        let text_start = out.rfind(['>', '\n']).map_or(0, |i| i + 1);
        match (link, last_opener(&out[text_start..])) {
            (Some((url, label)), Some(open)) if url.ends_with("==") && label.ends_with("==") => {
                out.replace_range(text_start + open..text_start + open + 2, "<mark>");
                let (url_cut, label_cut) = (&url[..url.len() - 2], &label[..label.len() - 2]);
                out.push_str(&format!("{LINK}{url_cut}\">{label_cut}</a></mark>"));
                rest = &rest[LINK.len() + url.len() + 2 + label.len() + "</a>".len()..];
            }
            _ => {
                out.push_str(LINK);
                rest = &rest[LINK.len()..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Render `markdown` to a complete HTML document titled `title`.
/// `dir` is the base writing direction ("ltr" or "rtl"). `doc_path`, when given,
/// is the base for resolving relative image paths — they are read and inlined as
/// `data:` URLs so the output stands alone (needed for HTML export and printing).
pub fn render_html(markdown: &str, title: &str, dir: &str, doc_path: Option<&str>) -> String {
    let html = markdown_to_html(&shield_comparisons(markdown), &markdown_options());
    let body = inline_images(&restore_equals(&repair_bare_addresses(&html)), doc_path);
    let dir = if dir == "rtl" { "rtl" } else { "ltr" };

    TEMPLATE
        .replace("{{TITLE}}", &escape_html(title))
        .replace("{{DIR}}", dir)
        .replace("{{DOC_CSS}}", DOC_CSS)
        .replace("{{KATEX_CSS}}", KATEX_CSS)
        .replace("{{HLJS_CSS}}", HLJS_CSS)
        .replace("{{KATEX_JS}}", KATEX_JS)
        .replace("{{AUTO_RENDER_JS}}", AUTO_RENDER_JS)
        .replace("{{HLJS_JS}}", HLJS_JS)
        .replace("{{BODY}}", &body)
}

/// Rewrite every `<img src="…">` whose target is a local path to a `data:` URL.
/// comrak emits one double-quoted `src` per `<img>`; raw HTML `<img>` passed
/// through by `render.unsafe` is handled the same way. On failure (missing file,
/// too large) the original tag is kept.
fn inline_images(html: &str, doc_path: Option<&str>) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(pos) = rest.find("<img ") {
        out.push_str(&rest[..pos]);
        rest = &rest[pos..];
        let tag_end = rest.find('>').map(|i| i + 1).unwrap_or(rest.len());
        out.push_str(&rewrite_src(&rest[..tag_end], doc_path));
        rest = &rest[tag_end..];
    }
    out.push_str(rest);
    out
}

fn rewrite_src(tag: &str, doc_path: Option<&str>) -> String {
    const KEY: &str = "src=\"";
    let Some(s) = tag.find(KEY).map(|i| i + KEY.len()) else {
        return tag.to_string();
    };
    let Some(e) = tag[s..].find('"').map(|i| i + s) else {
        return tag.to_string();
    };
    let src = tag[s..e].replace("&amp;", "&");
    if assets::is_external(&src) {
        return tag.to_string();
    }
    match assets::to_data_url(doc_path, &src) {
        Ok(data) => format!("{}{}{}", &tag[..s], data, &tag[e..]),
        Err(_) => tag.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_basic_markdown() {
        let out = render_html("# Hello\n\n- a\n- b\n", "Doc", "ltr", None);
        assert!(out.contains("<h1>Hello</h1>"));
        assert!(out.contains("<title>Doc</title>"));
        assert!(out.contains("data:font/woff2;base64"));
    }

    #[test]
    fn keeps_math_delimiters_for_katex() {
        let out = render_html("Euler: $e^{i\\pi}+1=0$\n", "Doc", "ltr", None);
        assert!(out.contains("renderMathInElement"));
    }

    #[test]
    fn highlight_extension_active() {
        let out = render_html("==marked== but a == b and x==y\n", "t", "ltr", None);
        assert!(out.contains("<mark>marked</mark> but a == b and x==y"));
    }

    #[test]
    fn comparisons_are_not_highlighted() {
        let md = "if x==1 && y==2, a ==b || c==d\n\n`k==v` [q](https://e.com/?a==b) ==yes==\n";
        let out = render_html(md, "t", "ltr", None);
        assert!(out.contains("if x==1 &amp;&amp; y==2, a ==b || c==d"));
        assert!(out.contains("<code>k==v</code>"));
        assert!(out.contains("href=\"https://e.com/?a==b\""));
        assert!(out.contains("<mark>yes</mark>"));
    }

    #[test]
    fn highlights_a_bare_address() {
        let out = render_html("==https://example.com== and ==see https://example.com==\n", "t", "ltr", None);
        assert!(out.contains("<mark><a href=\"https://example.com\">https://example.com</a></mark> and <mark>see <a href=\"https://example.com\">https://example.com</a></mark>"));
        let saved = render_html("==<https://example.com>==
", "t", "ltr", None);
        assert!(saved.contains("<mark><a href=\"https://example.com\">https://example.com</a></mark>"));
        // an address that merely ends in `==` (base64) stays whole
        let plain = render_html("https://e.com/?q=YWI==\n", "t", "ltr", None);
        assert!(plain.contains("href=\"https://e.com/?q=YWI==\""));
    }

    #[test]
    fn table_extension_active() {
        let md = "| a | b |\n|---|---|\n| 1 | 2 |\n";
        assert!(render_html(md, "t", "rtl", None).contains("<table>"));
    }

    #[test]
    fn inlines_a_local_image_and_leaves_remote_ones() {
        let dir = std::env::temp_dir().join("mowl-export-test");
        std::fs::create_dir_all(&dir).unwrap();
        let img = dir.join("pic.png");
        std::fs::write(&img, [1u8, 2, 3, 4]).unwrap();
        let doc = dir.join("doc.md");

        let md = "![local](pic.png)\n\n![remote](https://example.com/x.png)\n";
        let out = render_html(md, "t", "ltr", doc.to_str());

        assert!(out.contains("src=\"data:image/png;base64,"));
        assert!(out.contains("src=\"https://example.com/x.png\""));
        assert!(!out.contains("src=\"pic.png\""));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
