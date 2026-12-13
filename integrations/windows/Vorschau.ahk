#Requires AutoHotkey v2.0
#SingleInstance Force

; Place this file next to the installed executable or set its full path here.
viewer := A_ScriptDir "\pdf-preview.exe"

SelectedFile() {
    hwnd := WinActive("ahk_class CabinetWClass ahk_exe explorer.exe")
    if !hwnd
        return ""
    try {
        ; Leave the address bar, search box and in-place rename editor alone.
        if !RegExMatch(ControlGetFocus("ahk_id " hwnd), "^DirectUIHWND\d+$")
            return ""
        for window in ComObject("Shell.Application").Windows() {
            if window.HWND != hwnd
                continue
            ; An Explorer window may host several tabs with independent selections.
            try {
                shell := ComObjQuery(window, "{4C96BE40-915C-11CF-99D3-00AA004AE837}", "{000214E2-0000-0000-C000-000000000046}")
                ComCall(3, shell, "ptr*", &tab := 0)
                if tab && !DllCall("IsWindowVisible", "ptr", tab)
                    continue
            }
            view := window.Document
            selected := view.SelectedItems()
            if !view.FocusedItem || selected.Count != 1
                continue
            item := selected.Item(0)
            if !item.IsFolder && item.IsFileSystem && item.Path = view.FocusedItem.Path
                return item.Path
        }
    }
    return ""
}

#HotIf WinActive("ahk_class CabinetWClass ahk_exe explorer.exe")
$Space::{
    global viewer
    path := SelectedFile()
    if !path || !FileExist(viewer) {
        Send "{Space}"
        return
    }
    Run '"' viewer '" --preview "' path '"'
    KeyWait "Space"
}
#HotIf
