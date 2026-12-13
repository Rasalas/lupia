# Quick preview in a file manager

Run `lupia --preview "path/to/file"` to open a separate window. Press Space or Esc to close it. Quick preview skips session restoration, draft saving, automatic text recognition and automatic updates.

## Windows

Install [AutoHotkey v2](https://www.autohotkey.com/). The Windows package includes [Lupia.ahk](windows/Lupia.ahk) next to `lupia.exe`. If you move the script elsewhere, set the full path to Lupia on the `viewer :=` line.

Double-click the script, select a file in Explorer and press Space. If you also use a tool such as PowerToys Peek, assign Space to only one preview tool. Use the AutoHotkey icon in the notification area to stop the script.

## Linux

GNOME Files uses Space for its own preview service when installed. To add Lupia to **Scripts** in the context menu, copy the executable [Lupia script](linux/Lupia) to `~/.local/share/nautilus/scripts/Lupia`. The `lupia` command must be on your path.

In file managers with custom actions, such as Thunar, add `lupia --preview %f` for files. Assign Space if available. Lupia does not register global shortcuts.
