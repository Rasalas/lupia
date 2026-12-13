use tauri::{
    AppHandle, Wry,
    menu::{HELP_SUBMENU_ID, Menu, MenuBuilder, MenuItem, SubmenuBuilder, WINDOW_SUBMENU_ID},
};

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let command =
        |id: &str, title: &str, key: &str| MenuItem::with_id(app, id, title, true, Some(key));
    let application = SubmenuBuilder::new(app, "PDF Preview")
        .text("pdf-about", "Über PDF Preview")
        .separator()
        .text("pdf-settings", "Einstellungen …")
        .separator()
        .services_with_text("Dienste")
        .separator()
        .hide_with_text("PDF Preview ausblenden")
        .hide_others_with_text("Andere ausblenden")
        .show_all_with_text("Alle einblenden")
        .separator()
        .quit_with_text("PDF Preview beenden")
        .build()?;
    let file = SubmenuBuilder::new(app, "Ablage")
        .item(&command("pdf-open", "Öffnen …", "Cmd+O")?)
        .text("pdf-insert", "Dateien einfügen …")
        .text("pdf-blank", "Leere Seite einfügen")
        .separator()
        .item(&command("pdf-save", "Sichern", "Cmd+S")?)
        .item(&command("pdf-export", "Kopie sichern …", "Cmd+Shift+S")?)
        .item(&command("pdf-print", "Drucken …", "Cmd+P")?)
        .separator()
        .text("pdf-close", "Dokument schließen")
        .close_window_with_text("Fenster schließen")
        .build()?;
    let edit = SubmenuBuilder::new(app, "Bearbeiten")
        .undo_with_text("Widerrufen")
        .redo_with_text("Wiederholen")
        .separator()
        .cut_with_text("Ausschneiden")
        .copy_with_text("Kopieren")
        .paste_with_text("Einsetzen")
        .select_all_with_text("Alles auswählen")
        .separator()
        .item(&command("pdf-find", "Suchen …", "Cmd+F")?)
        .build()?;
    let view = SubmenuBuilder::new(app, "Darstellung")
        .text("pdf-sidebar", "Seitenleiste ein-/ausblenden")
        .text("pdf-markup", "Markierungen ein-/ausblenden")
        .separator()
        .text("pdf-fit", "An Breite anpassen")
        .text("pdf-page", "Ganze Seite")
        .text("pdf-actual", "Originalgröße")
        .separator()
        .text("pdf-present", "Von Anfang an präsentieren")
        .text("pdf-presentHere", "Ab aktueller Seite präsentieren")
        .fullscreen_with_text("Vollbild")
        .build()?;
    let tools = SubmenuBuilder::new(app, "Werkzeuge")
        .text("pdf-left", "Nach links drehen")
        .text("pdf-right", "Nach rechts drehen")
        .text("pdf-crop", "Beschneiden …")
        .separator()
        .text("pdf-ocr", "Text erkennen …")
        .text("pdf-redact", "Bereich schwärzen")
        .text("pdf-protect", "Mit Passwort schützen …")
        .text("pdf-split", "In Einzel-PDFs aufteilen …")
        .build()?;
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "Fenster")
        .minimize_with_text("Im Dock ablegen")
        .maximize_with_text("Zoomen")
        .bring_all_to_front_with_text("Alle nach vorne bringen")
        .build()?;
    let help = SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, "Hilfe")
        .text("pdf-help", "Projekt und Datenschutz …")
        .build()?;
    MenuBuilder::new(app)
        .items(&[&application, &file, &edit, &view, &tools, &window, &help])
        .build()
}
