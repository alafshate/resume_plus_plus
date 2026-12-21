//! Reads the text of a Word document as lines with the few layout hints the
//! resume parser needs. `src/lib/pdf.ts` produces the same shape from PDFs.
use quick_xml::{
    escape::resolve_xml_entity,
    events::{BytesStart, Event},
    Reader,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};
use zip::ZipArchive;

const MAX_FILE: usize = 20 * 1024 * 1024;
const MAX_PART: u64 = 32 * 1024 * 1024;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Line {
    /// Tabs separate columns, such as a job title and its dates.
    pub text: String,
    pub bold: bool,
    /// Points; 0 when the document does not say.
    pub size: f64,
    pub bullet: bool,
    pub heading: bool,
    /// Always 0 for Word documents, whose paragraphs are not broken into lines.
    pub indent: f64,
    pub end: f64,
    pub links: Vec<String>,
}
#[derive(Default)]
struct Style {
    heading: bool,
    bullet: bool,
    bold: bool,
    size: f64,
}
#[derive(Default)]
struct Paragraph {
    line: Line,
    bold: usize,
    total: usize,
    run_bold: Option<bool>,
    run_size: f64,
}

fn part(zip: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Result<Option<String>, String> {
    let Ok(file) = zip.by_name(name) else {
        return Ok(None);
    };
    let mut data = Vec::new();
    // Bound the decompressed size; the declared size cannot be trusted.
    file.take(MAX_PART + 1)
        .read_to_end(&mut data)
        .map_err(|e| format!("The document is damaged: {e}"))?;
    if data.len() as u64 > MAX_PART {
        return Err("The document is too large to import".into());
    }
    String::from_utf8(data)
        .map(Some)
        .map_err(|_| "The document uses an unsupported text encoding".into())
}
fn attribute(e: &BytesStart, name: &str) -> Option<String> {
    let value = e.try_get_attribute(name).ok()??;
    let raw = value.value.into_owned();
    let text = quick_xml::escape::unescape(&raw).map(|v| v.into_owned());
    Some(text.unwrap_or(raw))
}
/// `<w:b/>` turns bold on; `<w:b w:val="0"/>` turns it off.
fn enabled(e: &BytesStart) -> bool {
    !matches!(
        attribute(e, "w:val").as_deref(),
        Some("0" | "false" | "none" | "off")
    )
}
fn half_points(e: &BytesStart) -> f64 {
    attribute(e, "w:val")
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(0.0)
        / 2.0
}
fn damaged(e: quick_xml::Error) -> String {
    format!("The document is damaged: {e}")
}

fn styles(xml: &str) -> Result<HashMap<String, Style>, String> {
    let mut reader = Reader::from_str(xml);
    let (mut all, mut id) = (HashMap::<String, Style>::new(), String::new());
    loop {
        match reader.read_event().map_err(damaged)? {
            Event::Start(e) | Event::Empty(e) => {
                if e.name().as_ref() == "w:style" {
                    id = attribute(&e, "w:styleId").unwrap_or_default();
                    all.insert(id.clone(), Style::default());
                    continue;
                }
                let Some(style) = all.get_mut(&id) else {
                    continue;
                };
                match e.name().as_ref() {
                    "w:name" => {
                        let name = attribute(&e, "w:val").unwrap_or_default().to_lowercase();
                        style.heading = name.starts_with("heading") || name == "title";
                        style.bullet = name.starts_with("list bullet");
                    }
                    "w:numPr" => style.bullet = true,
                    "w:b" => style.bold = enabled(&e),
                    "w:sz" => style.size = half_points(&e),
                    _ => {}
                }
            }
            Event::Eof => return Ok(all),
            _ => {}
        }
    }
}
fn relationships(xml: &str) -> Result<HashMap<String, String>, String> {
    let mut reader = Reader::from_str(xml);
    let mut links = HashMap::new();
    loop {
        match reader.read_event().map_err(damaged)? {
            Event::Start(e) | Event::Empty(e) => {
                if attribute(&e, "TargetMode").as_deref() != Some("External") {
                    continue;
                }
                if let (Some(id), Some(target)) = (attribute(&e, "Id"), attribute(&e, "Target")) {
                    links.insert(id, target);
                }
            }
            Event::Eof => return Ok(links),
            _ => {}
        }
    }
}
fn finish(paragraph: Paragraph, lines: &mut Vec<Line>) {
    let mut line = paragraph.line;
    line.bold = paragraph.total > 0 && paragraph.bold * 2 > paragraph.total;
    // A manual line break separates lines within one paragraph.
    for (index, text) in line.text.split('\n').enumerate() {
        let text = text.trim();
        if !text.is_empty() {
            lines.push(Line {
                text: text.into(),
                bullet: line.bullet && index == 0,
                links: if index == 0 {
                    line.links.clone()
                } else {
                    vec![]
                },
                ..line.clone()
            });
        }
    }
}
fn paragraphs(
    xml: &str,
    styles: &HashMap<String, Style>,
    links: &HashMap<String, String>,
) -> Result<Vec<Line>, String> {
    let mut reader = Reader::from_str(xml);
    let mut lines = vec![];
    // Text boxes nest paragraphs inside a paragraph.
    let mut stack: Vec<Paragraph> = vec![];
    let (mut in_text, mut skipped) = (false, 0usize);
    loop {
        let event = reader.read_event().map_err(damaged)?;
        let empty = matches!(event, Event::Empty(_));
        match event {
            Event::Start(e) | Event::Empty(e) => {
                let name = e.name();
                let tag = name.as_ref();
                // Fallback repeats the text box content for older Word versions.
                if skipped > 0 || tag == "mc:Fallback" {
                    skipped += usize::from(!empty);
                    continue;
                }
                if tag == "w:p" {
                    if !empty {
                        stack.push(Paragraph::default());
                    }
                    continue;
                }
                let Some(p) = stack.last_mut() else { continue };
                match tag {
                    "w:pStyle" => {
                        let id = attribute(&e, "w:val").unwrap_or_default();
                        if let Some(style) = styles.get(&id) {
                            p.line.heading = style.heading;
                            p.line.bullet |= style.bullet;
                            p.line.size = style.size;
                            p.line.bold = style.bold;
                        }
                    }
                    "w:numPr" => p.line.bullet = true,
                    "w:numId" if attribute(&e, "w:val").as_deref() == Some("0") => {
                        p.line.bullet = false
                    }
                    "w:r" => (p.run_bold, p.run_size) = (None, 0.0),
                    "w:b" => p.run_bold = Some(enabled(&e)),
                    "w:sz" => p.run_size = half_points(&e),
                    "w:tab" if !p.line.text.is_empty() => p.line.text.push('\t'),
                    "w:br" | "w:cr" => p.line.text.push('\n'),
                    "w:noBreakHyphen" => p.line.text.push('-'),
                    "w:hyperlink" => {
                        if let Some(url) = attribute(&e, "r:id").and_then(|id| links.get(&id)) {
                            p.line.links.push(url.clone());
                        }
                    }
                    "w:t" => in_text = !empty,
                    _ => {}
                }
            }
            Event::End(e) => {
                if skipped > 0 {
                    skipped -= 1;
                    continue;
                }
                match e.name().as_ref() {
                    "w:t" => in_text = false,
                    "w:p" => {
                        if let Some(paragraph) = stack.pop() {
                            finish(paragraph, &mut lines);
                        }
                    }
                    _ => {}
                }
            }
            Event::Eof if stack.is_empty() => return Ok(lines),
            Event::Eof => return Err("The document is damaged: unexpected end".into()),
            event if in_text && skipped == 0 => {
                let text = match event {
                    Event::Text(t) => t.to_string(),
                    Event::CData(t) => t.to_string(),
                    Event::GeneralRef(r) => match r.resolve_char_ref() {
                        Ok(Some(c)) => c.to_string(),
                        _ => resolve_xml_entity(&r)
                            .unwrap_or_default()
                            .into(),
                    },
                    _ => continue,
                };
                if let Some(p) = stack.last_mut() {
                    let count = text.chars().filter(|c| !c.is_whitespace()).count();
                    p.total += count;
                    if p.run_bold.unwrap_or(p.line.bold) {
                        p.bold += count;
                    }
                    p.line.size = p.line.size.max(p.run_size);
                    p.line.text.push_str(&text);
                }
            }
            _ => {}
        }
    }
}

pub fn read(data: &[u8]) -> Result<Vec<Line>, String> {
    if data.len() > MAX_FILE {
        return Err("Files larger than 20 MB cannot be imported".into());
    }
    let not_word = || "This is not a Word .docx document".to_string();
    let mut zip = ZipArchive::new(Cursor::new(data)).map_err(|_| not_word())?;
    let document = part(&mut zip, "word/document.xml")?.ok_or_else(not_word)?;
    let styles = match part(&mut zip, "word/styles.xml")? {
        Some(xml) => styles(&xml)?,
        None => HashMap::new(),
    };
    let mut lines: Vec<Line> = vec![];
    // Names and contact details are often placed in the page header.
    for name in ["header1", "header2", "header3", "document"] {
        let xml = match name {
            "document" => Some(document.clone()),
            _ => part(&mut zip, &format!("word/{name}.xml"))?,
        };
        let Some(xml) = xml else { continue };
        let links = match part(&mut zip, &format!("word/_rels/{name}.xml.rels"))? {
            Some(xml) => relationships(&xml)?,
            None => HashMap::new(),
        };
        for line in paragraphs(&xml, &styles, &links)? {
            // First-page and odd-page headers usually repeat each other.
            if name == "document" || !lines.iter().any(|l| l.text == line.text) {
                lines.push(line);
            }
        }
    }
    Ok(lines)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{write::SimpleFileOptions, ZipWriter};

    fn docx(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(vec![]));
        for (name, body) in parts {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }
    fn body(xml: &str) -> String {
        format!("<w:document><w:body>{xml}</w:body></w:document>")
    }

    #[test]
    fn reads_styles_bullets_tabs_entities_and_links() {
        let document = body(concat!(
            r#"<w:p><w:pPr><w:pStyle w:val="H1"/></w:pPr><w:r><w:t>Experience</w:t></w:r></w:p>"#,
            r#"<w:p><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>R&amp;D Engineer</w:t></w:r><w:r><w:tab/><w:t>2024</w:t></w:r></w:p>"#,
            r#"<w:p><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Cut cost </w:t></w:r><w:r><w:t>by 40&#37;</w:t></w:r></w:p>"#,
            r#"<w:p><w:hyperlink r:id="rId1"><w:r><w:t>Portfolio</w:t></w:r></w:hyperlink></w:p>"#,
        ));
        let lines = read(&docx(&[
            ("word/document.xml", &document),
            ("word/styles.xml", r#"<w:styles><w:style w:styleId="H1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>"#),
            ("word/_rels/document.xml.rels", r#"<Relationships><Relationship Id="rId1" Target="https://example.com" TargetMode="External"/></Relationships>"#),
        ]))
        .unwrap();
        assert_eq!(lines.len(), 4);
        assert!(lines[0].heading && lines[0].bold && lines[0].size == 14.0);
        assert_eq!(lines[1].text, "R&D Engineer\t2024");
        assert!(lines[1].bold && !lines[1].bullet && lines[1].size == 11.0);
        assert_eq!(lines[2].text, "Cut cost by 40%");
        assert!(lines[2].bullet && !lines[2].bold);
        assert_eq!(lines[3].links, ["https://example.com"]);
    }
    #[test]
    fn reads_headers_once_and_skips_fallback_copies() {
        let header = "<w:hdr><w:p><w:r><w:t>Ada Example</w:t></w:r></w:p></w:hdr>";
        let boxed = "<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></mc:Fallback></mc:AlternateContent></w:r><w:r><w:t>Body</w:t><w:br/><w:t>Next</w:t></w:r></w:p>";
        let lines = read(&docx(&[
            ("word/header1.xml", header),
            ("word/header2.xml", header),
            ("word/document.xml", &body(boxed)),
        ]))
        .unwrap();
        let text: Vec<_> = lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(text, ["Ada Example", "Boxed", "Body", "Next"]);
    }
    #[test]
    fn rejects_other_files_with_a_clear_message() {
        for data in [&b"%PDF-1.7"[..], &docx(&[("other.xml", "<a/>")])] {
            assert!(read(data).unwrap_err().contains("not a Word .docx"));
        }
        let broken = docx(&[("word/document.xml", "<w:document><w:p><w:t>cut")]);
        assert!(read(&broken).unwrap_err().contains("damaged"));
    }
}
