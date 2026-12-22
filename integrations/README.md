# Quick preview in a file manager

Open **Settings → Quick preview** in the desktop app. Turn on Space for the current session or select **Start at login** to run the helper automatically. The switches take effect immediately. Stopping the helper leaves your next login preference intact. Turn both off to disable the integration completely. File associations stay unchanged.

Select one local file and press Space. Unknown formats open in the file inspector. Press Space or Esc to close the preview. Quick preview skips session restoration, draft saving, automatic text recognition and automatic updates.

Logs open at the end. Use **Older lines** and **Newer lines** to page through up to 500 lines or 128 KiB at a time. Scroll horizontally or turn on **Wrap lines**. Printing reads the full log up to 2 MiB.

## Finder on macOS

Press Space on a folder to see up to six names and a count of the items directly inside it. Lupia skips dotfiles and stops counting after 10,000 directory entries. It does not open the listed files or scan subfolders.

Pinch over the visible preview to zoom while Finder keeps keyboard focus. While this preview is open, it also listens for magnification gestures routed to Finder. It uses them only when Finder is active and the pointer is over the frontmost preview window.

Allow **Lupia im Finder** under **System Settings → Privacy & Security → Accessibility**. This grants broad access. The helper attaches a keyboard event tap only to Finder while Finder is active. It checks the selection on plain Space and leaves Quick Look in charge when it cannot identify a single eligible selection. You can revoke the permission in System Settings. Start at login requires macOS 13 or later.

The preview opens on the display containing the selection. If Finder omits its bounds, Lupia uses the focused Finder window, then the pointer. Move the pointer near the top edge to reveal the filename, close and full-screen controls. Choose **Open in Lupia** to edit the file or switch to source view. On narrow windows this button shows an arrow leaving a square. Drag the filename to move the preview.

Photos, pages and videos use the available window area without cropping. The preview adapts to their proportions as you browse. The window animations and translucent background respect the macOS settings for reduced motion and transparency. The extension stays visible even for long names. Resize the window by its edges. Lupia remembers the last position and size separately for each display when you close the preview. It saves only the window geometry and keeps the window inside the available desktop when the screen layout changes. Finder keeps keyboard focus, even after you click, move or resize the preview, so arrow keys and clicks change the file in the same window using Finder's own sort order. The preview takes the keyboard only for selected text, input fields, password prompts and full screen. With text selected, ⌘C copies it and an arrow key returns to browsing. Opening Quick Look from Finder’s menu dismisses the Lupia preview.

The eye menu lets you pause the integration, return to Quick Look or quit the helper. While enabled, it keeps one empty viewer ready in memory. It sends selections over a private pipe and closes the pipe when the session ends.

The signed Mac package includes the helper under `Contents/Library/LoginItems`. Run `python3 integrations/macos/benchmark.py /Applications/Lupia.app 2 --follow` to test the installed viewer with sample files. The benchmark excludes Finder selection time. The eye menu includes selection lookup, window display and the first rendered PDF or image frame.

For development, `bash integrations/macos/build.sh "$HOME/Applications"` builds a separate session-only helper. It sends selections to the copy of Lupia installed in Applications. Quit it before enabling the integrated helper.

## File Explorer on Windows

The installer includes LupiaExplorer.exe, built with the Windows .NET Framework compiler. No additional key mapping tool is required. Quit the old AutoHotkey script before enabling the helper. It uses Space in the Explorer file list, leaving the search field, address bar and rename editor alone. The optional login entry belongs to the current Windows user. If Windows disables it, check **Settings → Apps → Startup**.

## Linux

In GNOME Files, Space uses the Nautilus preview service on the session bus. Lupia leaves an already running provider such as Sushi in control. Start at login creates an entry in the user's XDG autostart directory.

**Preview in the context menu** installs a Nautilus script and a Dolphin service menu for the current user. This works independently of the background service. Lupia only removes entries whose content matches what it installs. Disable the entries before moving an AppImage.

For other file managers with custom actions, such as Thunar, add `lupia --preview %f` for files. Assign Space if available. Lupia does not register a global shortcut on Linux.
