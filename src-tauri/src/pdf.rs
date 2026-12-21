//! Prints the webview's print layout to a PDF with WebView2, the same engine
//! that draws the on-screen preview.
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Export {
    pub path: String,
    pub pages: usize,
}

pub fn destination(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    let is_pdf = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !path.is_absolute() || !is_pdf {
        return Err("Choose a location ending in .pdf".into());
    }
    if !path.parent().is_some_and(Path::is_dir) {
        return Err("The destination folder does not exist".into());
    }
    Ok(path)
}

/// The page tree's root holds the largest `/Count`.
fn page_count(data: &[u8]) -> usize {
    let key = b"/Count ";
    data.windows(key.len())
        .enumerate()
        .filter(|(_, window)| window == key)
        .filter_map(|(at, _)| {
            let digits: String = data[at + key.len()..]
                .iter()
                .take_while(|b| b.is_ascii_digit())
                .map(|b| *b as char)
                .collect();
            digits.parse().ok()
        })
        .max()
        .unwrap_or(0)
}

/// Prints to a temporary file and only replaces `path` once the result has the
/// expected number of pages.
pub fn export(
    window: &tauri::WebviewWindow,
    path: &Path,
    size: (f64, f64),
    pages: usize,
) -> Result<Export, String> {
    if !(4.0..=20.0).contains(&size.0) || !(4.0..=20.0).contains(&size.1) || pages == 0 {
        return Err("The page size is invalid".into());
    }
    let temp = path.with_extension("pdf.tmp");
    let result = print(window, &temp, size).and_then(|()| {
        let data = std::fs::read(&temp).map_err(|e| format!("The PDF was not written: {e}"))?;
        let printed = page_count(&data);
        if !data.starts_with(b"%PDF-") || printed != pages {
            return Err(format!(
                "The PDF did not match the preview ({printed} of {pages} pages), so it was not saved"
            ));
        }
        std::fs::rename(&temp, path).map_err(|e| {
            format!(
                "Cannot save {}. Close it in other programs and try again: {e}",
                path.display()
            )
        })
    });
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result.map(|()| Export {
        path: path.to_string_lossy().into(),
        pages,
    })
}

#[cfg(windows)]
fn print(window: &tauri::WebviewWindow, path: &Path, size: (f64, f64)) -> Result<(), String> {
    use std::{sync::mpsc, time::Duration};
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, HSTRING};

    let (send, receive) = mpsc::channel::<Result<(), String>>();
    let target = HSTRING::from(path.as_os_str());
    window
        .with_webview(move |webview| {
            let done = send.clone();
            let start = || -> windows::core::Result<()> {
                unsafe {
                    let core: ICoreWebView2_7 = webview.controller().CoreWebView2()?.cast()?;
                    let environment: ICoreWebView2Environment6 = webview.environment().cast()?;
                    let settings = environment.CreatePrintSettings()?;
                    settings.SetPageWidth(size.0)?;
                    settings.SetPageHeight(size.1)?;
                    // The page layout already contains the resume's margins.
                    settings.SetMarginTop(0.0)?;
                    settings.SetMarginRight(0.0)?;
                    settings.SetMarginBottom(0.0)?;
                    settings.SetMarginLeft(0.0)?;
                    settings.SetScaleFactor(1.0)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |code, ok| {
                        let _ = done.send(match code {
                            Ok(()) if ok => Ok(()),
                            Ok(()) => Err("WebView2 could not write the PDF".into()),
                            Err(e) => Err(format!("WebView2 could not create the PDF: {e}")),
                        });
                        Ok(())
                    }));
                    core.PrintToPdf(&target, &settings, &handler)
                }
            };
            if let Err(e) = start() {
                let _ = send.send(Err(format!("Update WebView2 to export PDFs: {e}")));
            }
        })
        .map_err(|e| e.to_string())?;
    receive
        .recv_timeout(Duration::from_secs(60))
        .map_err(|_| "Creating the PDF took too long".to_string())?
}
#[cfg(not(windows))]
fn print(_: &tauri::WebviewWindow, _: &Path, _: (f64, f64)) -> Result<(), String> {
    Err("PDF export requires Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn counts_pages_from_nested_page_trees() {
        let pdf = b"<</Type /Pages /Count 8 /Parent 9 0 R>> <</Type /Pages\n/Count 11>>";
        assert_eq!(page_count(pdf), 11);
        assert_eq!(page_count(b"%PDF-1.4"), 0);
    }
    #[test]
    fn destinations_must_be_absolute_pdfs_in_existing_folders() {
        let folder = std::env::temp_dir();
        assert!(destination(folder.join("resume.PDF").to_str().unwrap()).is_ok());
        assert!(destination(folder.join("resume.exe").to_str().unwrap()).is_err());
        assert!(destination(folder.join("missing-dir/resume.pdf").to_str().unwrap()).is_err());
        assert!(destination("resume.pdf").is_err());
    }
}
