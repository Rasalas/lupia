use crate::ui;
use tauri::{
    AppHandle, Wry,
    menu::{HELP_SUBMENU_ID, Menu, MenuBuilder, MenuItem, SubmenuBuilder, WINDOW_SUBMENU_ID},
};

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let command =
        |id: &str, title: &str, key: &str| MenuItem::with_id(app, id, title, true, Some(key));
    let application = SubmenuBuilder::new(app, "PDF Preview")
        .text("pdf-about", ui("Über PDF Preview", "About PDF Preview"))
        .separator()
        .text("pdf-settings", ui("Einstellungen …", "Settings …"))
        .separator()
        .services_with_text(ui("Dienste", "Services"))
        .separator()
        .hide_with_text(ui("PDF Preview ausblenden", "Hide PDF Preview"))
        .hide_others_with_text(ui("Andere ausblenden", "Hide Others"))
        .show_all_with_text(ui("Alle einblenden", "Show All"))
        .separator()
        .quit_with_text(ui("PDF Preview beenden", "Quit PDF Preview"))
        .build()?;
    let file = SubmenuBuilder::new(app, ui("Ablage", "File"))
        .item(&command("pdf-open", ui("Öffnen …", "Open …"), "Cmd+O")?)
        .text("pdf-insert", ui("Dateien einfügen …", "Insert files …"))
        .text("pdf-blank", ui("Leere Seite einfügen", "Insert blank page"))
        .separator()
        .item(&command("pdf-save", ui("Sichern", "Save"), "Cmd+S")?)
        .item(&command(
            "pdf-export",
            ui("Kopie sichern …", "Save a copy …"),
            "Cmd+Shift+S",
        )?)
        .item(&command("pdf-print", ui("Drucken …", "Print …"), "Cmd+P")?)
        .separator()
        .text("pdf-close", ui("Dokument schließen", "Close document"))
        .close_window_with_text(ui("Fenster schließen", "Close Window"))
        .build()?;
    let edit = SubmenuBuilder::new(app, ui("Bearbeiten", "Edit"))
        .undo_with_text(ui("Widerrufen", "Undo"))
        .redo_with_text(ui("Wiederholen", "Redo"))
        .separator()
        .cut_with_text(ui("Ausschneiden", "Cut"))
        .copy_with_text(ui("Kopieren", "Copy"))
        .paste_with_text(ui("Einsetzen", "Paste"))
        .select_all_with_text(ui("Alles auswählen", "Select All"))
        .separator()
        .item(&command("pdf-find", ui("Suchen …", "Find …"), "Cmd+F")?)
        .build()?;
    let view = SubmenuBuilder::new(app, ui("Darstellung", "View"))
        .text(
            "pdf-sidebar",
            ui("Seitenleiste ein-/ausblenden", "Toggle sidebar"),
        )
        .text(
            "pdf-markup",
            ui("Markierungen ein-/ausblenden", "Toggle Markup"),
        )
        .separator()
        .text("pdf-fit", ui("An Breite anpassen", "Fit width"))
        .text("pdf-page", ui("Ganze Seite", "Fit page"))
        .text("pdf-actual", ui("Originalgröße", "Actual size"))
        .separator()
        .text(
            "pdf-present",
            ui("Von Anfang an präsentieren", "Present from beginning"),
        )
        .text(
            "pdf-presentHere",
            ui(
                "Ab aktueller Seite präsentieren",
                "Present from current page",
            ),
        )
        .fullscreen_with_text(ui("Vollbild", "Full screen"))
        .build()?;
    let tools = SubmenuBuilder::new(app, ui("Werkzeuge", "Tools"))
        .text("pdf-left", ui("Nach links drehen", "Rotate left"))
        .text("pdf-right", ui("Nach rechts drehen", "Rotate right"))
        .text("pdf-crop", ui("Beschneiden …", "Crop …"))
        .separator()
        .text("pdf-ocr", ui("Text erkennen …", "Recognize text …"))
        .text("pdf-redact", ui("Bereich schwärzen", "Redact Area"))
        .text(
            "pdf-protect",
            ui("Mit Passwort schützen …", "Protect with password …"),
        )
        .text(
            "pdf-split",
            ui("In Einzel-PDFs aufteilen …", "Split into Individual PDFs …"),
        )
        .build()?;
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, ui("Fenster", "Window"))
        .minimize_with_text(ui("Im Dock ablegen", "Minimize"))
        .maximize_with_text(ui("Zoomen", "Zoom"))
        .bring_all_to_front_with_text(ui("Alle nach vorne bringen", "Bring All to Front"))
        .build()?;
    let help = SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, ui("Hilfe", "Help"))
        .text(
            "pdf-help",
            ui("Projekt und Datenschutz …", "Project and Privacy …"),
        )
        .build()?;
    MenuBuilder::new(app)
        .items(&[&application, &file, &edit, &view, &tools, &window, &help])
        .build()
}
