use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

/// Appui long sur une note importée : rouvre l'application d'origine (Samsung Notes, Keep…)
/// via son lien/intent. Sert aussi à ouvrir un lien dans le navigateur (mises à jour).
#[tauri::command]
fn open_original(app: tauri::AppHandle, uri: String, app_name: Option<String>) -> Result<(), String> {
    let _ = app_name;
    app.opener()
        .open_url(uri, None::<&str>)
        .map_err(|e| e.to_string())
}

/// Décode un nom envoyé par l'interface (encodeURIComponent).
fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Nom de fichier sans caractères interdits.
fn clean_name(n: &str) -> String {
    let c: String = n
        .chars()
        .map(|ch| if "/\\:*?\"<>|".contains(ch) || ch.is_control() { '_' } else { ch })
        .collect();
    let c = c.trim().trim_matches('.').to_string();
    if c.is_empty() { "fichier".into() } else { c.chars().take(120).collect() }
}

/// Premier nom libre : « cours.pdf », puis « cours (2).pdf »…
fn free_path(dir: &PathBuf, name: &str) -> PathBuf {
    let p = dir.join(name);
    if !p.exists() {
        return p;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for k in 2..1000 {
        let q = dir.join(format!("{stem} ({k}){ext}"));
        if !q.exists() {
            return q;
        }
    }
    p
}

/// Enregistre un fichier (PDF, Word…) dans le dossier Téléchargements de l'appareil.
/// Le contenu arrive en binaire brut, le nom dans l'en-tête « x-name ».
#[tauri::command]
fn save_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(pct_decode)
        .unwrap_or_else(|| "fichier".into());
    let name = clean_name(&name);
    let data: &[u8] = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => b.as_slice(),
        _ => return Err("contenu du fichier manquant".into()),
    };

    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(d) = app.path().download_dir() {
        dirs.push(d);
    }
    #[cfg(target_os = "android")]
    dirs.push(PathBuf::from("/storage/emulated/0/Download"));
    if let Ok(d) = app.path().document_dir() {
        dirs.push(d);
    }
    if let Ok(d) = app.path().app_data_dir() {
        dirs.push(d.join("fichiers"));
    }

    let mut last = String::from("aucun dossier disponible");
    for d in dirs {
        if std::fs::create_dir_all(&d).is_err() {
            continue;
        }
        let p = free_path(&d, &name);
        match std::fs::write(&p, data) {
            Ok(_) => return Ok(p.to_string_lossy().into_owned()),
            Err(e) => last = e.to_string(),
        }
    }
    Err(last)
}

/// Ouvre un fichier enregistré avec l'application par défaut (lecteur PDF, Word…).
#[tauri::command]
fn open_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

/// Mise à jour automatique sur Windows : télécharge l'installeur, l'installe sans fenêtre puis relance l'app.
/// (Sur Android, l'installation passe obligatoirement par l'utilisateur : le JS ouvre le téléchargement.)
#[tauri::command]
fn install_update(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/") {
        return Err("adresse de mise à jour refusée".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let q = |s: &str| s.replace('\'', "''");
        let script = format!(
            "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Start-Sleep -Seconds 2; $u='{}'; $f=Join-Path $env:TEMP 're-uuind-setup.exe'; Remove-Item $f -ErrorAction SilentlyContinue; try {{ & curl.exe -sSL -o $f $u }} catch {{}}; if (-not (Test-Path $f) -or (Get-Item $f).Length -lt 1000000) {{ Invoke-WebRequest -UseBasicParsing -Uri $u -OutFile $f }}; Start-Process -FilePath $f -ArgumentList '/S' -Wait; Start-Sleep -Seconds 1; Start-Process -FilePath '{}'",
            q(&url),
            q(&exe.display().to_string())
        );
        std::process::Command::new("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| e.to_string())?;
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("installation automatique non disponible sur cet appareil".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![open_original, save_file, open_path, install_update])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de re-uuind");
}
