#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod docx;
mod model;
mod pdf;
mod store;
use model::Workspace;
use serde::Serialize;
use std::path::PathBuf;
use store::Store;
use tauri::{ipc::InvokeBody, Manager, State};
use tauri_plugin_dialog::DialogExt;

// Filesystem access and PDF printing block. Keep them off the asynchronous IPC
// executor so the interface stays responsive.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Loaded {
    workspace: Workspace,
    data_directory: String,
}
#[tauri::command]
async fn load_workspace(store: State<'_, Store>) -> Result<Loaded, String> {
    Ok(Loaded {
        workspace: store.workspace(),
        data_directory: store.directory().to_string_lossy().into(),
    })
}
#[tauri::command]
async fn save_workspace(
    store: State<'_, Store>,
    workspace: Workspace,
    backup: bool,
) -> Result<(), String> {
    let store = store.inner().clone();
    blocking(move || store.save(workspace, backup)).await
}
/// Receives the file's bytes as the raw request body, never a path.
#[tauri::command]
async fn read_docx(request: tauri::ipc::Request<'_>) -> Result<Vec<docx::Line>, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected the document's contents".into());
    };
    let data = data.clone();
    blocking(move || docx::read(&data)).await
}
#[tauri::command]
async fn export_pdf(
    window: tauri::WebviewWindow,
    path: String,
    width: f64,
    height: f64,
    pages: usize,
) -> Result<pdf::Export, String> {
    blocking(move || {
        let path = pdf::destination(&path)?;
        pdf::export(&window, &path, (width, height), pages)
    })
    .await
}

fn data_directory(app: &tauri::App) -> Result<PathBuf, String> {
    match std::env::var_os("RESUMEPP_DATA_DIR").filter(|v| !v.is_empty()) {
        Some(value) => {
            let path = PathBuf::from(value);
            if path.is_absolute() {
                Ok(path)
            } else {
                Err("RESUMEPP_DATA_DIR must be an absolute path".into())
            }
        }
        None => app.path().app_config_dir().map_err(|e| e.to_string()),
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let store = data_directory(app).and_then(Store::open).map_err(|error| {
                app.dialog()
                    .message(&error)
                    .title("resume++ could not open your workspace")
                    .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                    .blocking_show();
                std::io::Error::other(error)
            })?;
            app.manage(store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            read_docx,
            export_pdf
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start resume++");
}
