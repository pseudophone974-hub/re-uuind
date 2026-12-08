use tauri_plugin_opener::OpenerExt;

/// Appui long sur une note importée : rouvre l'application d'origine (Samsung Notes, Keep…)
/// via son lien/intent. `uri` est enregistré à l'import quand l'app d'origine le fournit.
#[tauri::command]
fn open_original(app: tauri::AppHandle, uri: String, app_name: Option<String>) -> Result<(), String> {
    let _ = app_name;
    app.opener()
        .open_url(uri, None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![open_original])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de re-uuind");
}
