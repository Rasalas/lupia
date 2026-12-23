//! List, preview and unpack archives straight from disk.
//! RAR is decoded by the sandboxed web worker, which hands over a plain ZIP for unpacking.
use std::fs::{self, File};
use std::io::{self, BufReader, Cursor, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tauri_plugin_fs::FsExt;

const MAX_ROWS: usize = 3000;
const MAX_PREVIEW: u64 = 256 * 1024 * 1024;
const LIST_TIME: Duration = Duration::from_secs(15);
const EXTENSIONS: [&str; 10] = [
    "zip", "7z", "tar", "gz", "tgz", "xz", "txz", "bz2", "tbz2", "rar",
];

static CANCELLED: AtomicBool = AtomicBool::new(false);

/// A code the interface translates.
#[derive(Debug, PartialEq)]
struct Failure(&'static str);
type Result<T> = std::result::Result<T, Failure>;

impl From<io::Error> for Failure {
    fn from(e: io::Error) -> Self {
        Failure(match e.kind() {
            ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "space",
            ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "denied",
            _ => "damaged",
        })
    }
}
impl From<zip::result::ZipError> for Failure {
    fn from(e: zip::result::ZipError) -> Self {
        use zip::result::ZipError::*;
        match e {
            Io(e) => e.into(),
            InvalidPassword | UnsupportedArchive(zip::result::ZipError::PASSWORD_REQUIRED) => {
                Failure("encrypted")
            }
            UnsupportedArchive(_) | CompressionMethodNotSupported(_) => Failure("unsupported"),
            _ => Failure("damaged"),
        }
    }
}
impl From<sevenz_rust2::Error> for Failure {
    fn from(e: sevenz_rust2::Error) -> Self {
        use sevenz_rust2::Error::*;
        match e {
            Io(e, _) | FileOpen(e, _) => e.into(),
            PasswordRequired | MaybeBadPassword(_) => Failure("encrypted"),
            UnsupportedCompressionMethod(_) | Unsupported(_) | ExternalUnsupported => {
                Failure("unsupported")
            }
            _ => Failure("damaged"),
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    File,
    Dir,
    /// The reader yields the target.
    Link,
    Other,
}

struct Item {
    name: String,
    size: Option<u64>,
    kind: Kind,
    executable: bool,
    modified: Option<SystemTime>,
    /// The contents may need a password.
    protected: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    /// Metadata only. The reader is empty.
    List,
    All,
    One(usize),
}

trait Input: Read + Seek + Send {}
impl<T: Read + Seek + Send> Input for T {}

/// Reports how far into the archive a decoder has read.
struct Tracked {
    inner: Box<dyn Input>,
    position: Arc<AtomicU64>,
}
impl Read for Tracked {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = self.inner.read(buf)?;
        self.position.fetch_add(count as u64, Ordering::Relaxed);
        Ok(count)
    }
}
impl Seek for Tracked {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let position = self.inner.seek(to)?;
        self.position.store(position, Ordering::Relaxed);
        Ok(position)
    }
}

fn stem(name: &str) -> &str {
    let lower = name.to_ascii_lowercase();
    for ext in [".tar.gz", ".tar.xz", ".tar.bz2"] {
        if lower.ends_with(ext) {
            return &name[..name.len() - ext.len()];
        }
    }
    match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => name,
    }
}

fn is_tar(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    [
        ".tar", ".tar.gz", ".tar.xz", ".tar.bz2", ".tgz", ".txz", ".tbz2",
    ]
    .iter()
    .any(|ext| name.ends_with(ext))
}

/// Mac metadata that Finder and tar store beside the actual files.
fn junk(name: &str) -> bool {
    let file = name.rsplit('/').next().unwrap_or_default();
    name.starts_with("__MACOSX/") || file.starts_with("._") || file == ".DS_Store"
}

/// Visit entries in archive order until the callback returns false. Indices are stable across modes.
fn walk(
    mut input: impl Input + 'static,
    name: &str,
    password: Option<&str>,
    mode: Mode,
    visit: &mut dyn FnMut(usize, &Item, &mut dyn Read) -> Result<bool>,
) -> Result<()> {
    let mut magic = [0; 6];
    let count = fill(&mut input, &mut magic)?;
    input.rewind()?;
    let magic = &magic[..count];
    if magic.starts_with(b"PK\x03\x04") || name.to_ascii_lowercase().ends_with(".zip") {
        return checked(walk_zip(input, password, mode, visit), password);
    }
    if magic == b"7z\xbc\xaf\x27\x1c" {
        return checked(walk_7z(input, password, mode, visit), password);
    }
    if magic.starts_with(b"Rar!") {
        return Err(Failure("unsupported"));
    }
    let input = BufReader::new(input);
    let mut stream: Box<dyn Read> = if magic.starts_with(b"\x1f\x8b") {
        Box::new(flate2::bufread::MultiGzDecoder::new(input))
    } else if magic.starts_with(b"\xfd7zXZ") {
        Box::new(lzma_rust2::XzReader::new(input, true))
    } else if magic.starts_with(b"BZh") {
        Box::new(bzip2::bufread::MultiBzDecoder::new(input))
    } else {
        return walk_tar(input, mode, visit);
    };
    let mut head = vec![0; 512];
    let count = fill(&mut stream, &mut head)?;
    head.truncate(count);
    let tar = is_tar(name) || head.get(257..262) == Some(b"ustar");
    let mut stream = Cursor::new(head).chain(stream);
    if tar {
        return walk_tar(stream, mode, visit);
    }
    let item = Item {
        name: stem(name).into(),
        size: None,
        kind: Kind::File,
        executable: false,
        modified: None,
        protected: false,
    };
    if mode == Mode::All || mode == Mode::List || mode == Mode::One(0) {
        visit(0, &item, &mut stream)?;
    }
    Ok(())
}

/// A wrong password usually only shows as unreadable data.
fn checked(result: Result<()>, password: Option<&str>) -> Result<()> {
    match result {
        Err(Failure("damaged")) if password.is_some() => Err(Failure("encrypted")),
        result => result,
    }
}

fn fill(input: &mut impl Read, buf: &mut [u8]) -> io::Result<usize> {
    let mut count = 0;
    while count < buf.len() {
        match input.read(&mut buf[count..])? {
            0 => break,
            n => count += n,
        }
    }
    Ok(count)
}

fn unix_kind(mode: u32, fallback: Kind) -> Kind {
    match mode & 0o170000 {
        0o120000 => Kind::Link,
        0o040000 => Kind::Dir,
        0 | 0o100000 => fallback,
        _ => Kind::Other,
    }
}

fn walk_zip(
    input: impl Input,
    password: Option<&str>,
    mode: Mode,
    visit: &mut dyn FnMut(usize, &Item, &mut dyn Read) -> Result<bool>,
) -> Result<()> {
    let mut archive = zip::ZipArchive::new(BufReader::new(input))?;
    let range = match mode {
        Mode::One(index) => index..archive.len().min(index.saturating_add(1)),
        _ => 0..archive.len(),
    };
    for index in range {
        let mut entry = match mode {
            Mode::List => archive.by_index_raw(index)?,
            _ => archive.by_index_with_options(
                index,
                zip::ZipReadOptions::new().password(password.map(str::as_bytes)),
            )?,
        };
        // Finder writes UTF-8 names without setting the matching flag.
        let name = match std::str::from_utf8(entry.name_raw()) {
            Ok(name) => name.to_owned(),
            Err(_) => entry.name()?.into_owned(),
        };
        let unix = entry.unix_mode().unwrap_or_default();
        let fallback = if entry.is_dir() || name.ends_with('\\') {
            Kind::Dir
        } else {
            Kind::File
        };
        let modified = entry.extra_data_fields().find_map(|field| match field {
            zip::ExtraField::ExtendedTimestamp(time) => time.mod_time(),
            _ => None,
        });
        let item = Item {
            name,
            size: Some(entry.size()),
            kind: unix_kind(unix, fallback),
            executable: unix & 0o100 != 0,
            modified: modified.map(|s| UNIX_EPOCH + Duration::from_secs(s.into())),
            protected: entry.encrypted(),
        };
        let more = if mode == Mode::List {
            visit(index, &item, &mut io::empty())?
        } else {
            visit(index, &item, &mut entry)?
        };
        if !more {
            break;
        }
    }
    Ok(())
}

fn walk_tar(
    input: impl Read,
    mode: Mode,
    visit: &mut dyn FnMut(usize, &Item, &mut dyn Read) -> Result<bool>,
) -> Result<()> {
    use tar::EntryType;
    let mut archive = tar::Archive::new(input);
    for (index, entry) in archive.entries()?.enumerate() {
        let mut entry = entry?;
        if matches!(mode, Mode::One(wanted) if wanted != index) {
            continue;
        }
        let header = entry.header();
        let kind = match header.entry_type() {
            EntryType::Regular | EntryType::Continuous | EntryType::GNUSparse => Kind::File,
            EntryType::Directory => Kind::Dir,
            EntryType::Symlink => Kind::Link,
            EntryType::XGlobalHeader => continue,
            _ => Kind::Other,
        };
        let item = Item {
            name: String::from_utf8_lossy(&entry.path_bytes()).into_owned(),
            size: Some(entry.size()),
            kind,
            executable: header.mode().unwrap_or_default() & 0o100 != 0,
            modified: header
                .mtime()
                .ok()
                .and_then(|s| UNIX_EPOCH.checked_add(Duration::from_secs(s))),
            protected: false,
        };
        let link = entry.link_name_bytes().map(|name| name.into_owned());
        let more = match link {
            Some(target) if kind == Kind::Link => visit(index, &item, &mut target.as_slice())?,
            _ => visit(index, &item, &mut entry)?,
        };
        if !more || mode == Mode::One(index) {
            break;
        }
    }
    Ok(())
}

fn walk_7z(
    input: impl Input,
    password: Option<&str>,
    mode: Mode,
    visit: &mut dyn FnMut(usize, &Item, &mut dyn Read) -> Result<bool>,
) -> Result<()> {
    use sevenz_rust2::{Archive, BlockDecoder, Password};
    let mut input = BufReader::new(input);
    let password = password.map_or_else(Password::empty, Password::from);
    let archive = Archive::read(&mut input, &password)?;
    let describe = |index: usize| {
        let entry = &archive.files[index];
        let attributes = if entry.has_windows_attributes {
            entry.windows_attributes
        } else {
            0
        };
        // 7-Zip stores the Unix mode in the upper half and marks it with 0x8000.
        let unix = if attributes & 0x8000 != 0 {
            attributes >> 16
        } else {
            0
        };
        let fallback = if entry.is_directory {
            Kind::Dir
        } else {
            Kind::File
        };
        Item {
            name: entry.name.clone(),
            size: Some(entry.size),
            kind: if entry.is_anti_item {
                Kind::Other
            } else {
                unix_kind(unix, fallback)
            },
            executable: unix & 0o100 != 0,
            modified: entry
                .has_last_modified_date
                .then(|| entry.last_modified_date.into()),
            protected: true,
        }
    };
    if mode == Mode::List {
        for index in 0..archive.files.len() {
            if !visit(index, &describe(index), &mut io::empty())? {
                break;
            }
        }
        return Ok(());
    }
    let wanted = |index: usize| mode == Mode::All || mode == Mode::One(index);
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(8) as u32);
    for block in 0..archive.blocks.len() {
        let start = archive.stream_map.block_first_file_index[block];
        let decoder = BlockDecoder::new(threads, block, &archive, &password, &mut input);
        if !(start..start + decoder.entry_count()).any(wanted) {
            continue;
        }
        let mut index = start;
        let mut failure = None;
        let more = decoder.for_each_entries(&mut |_, reader| {
            let current = index;
            index += 1;
            if wanted(current) {
                match visit(current, &describe(current), reader) {
                    Ok(true) if mode == Mode::All => {}
                    Ok(_) => return Ok(false),
                    Err(e) => {
                        failure = Some(e);
                        return Ok(false);
                    }
                }
            }
            // Entries of a solid block share one stream, so skipped data has to be read too.
            io::copy(reader, &mut io::sink())?;
            Ok(true)
        });
        if let Some(e) = failure {
            return Err(e);
        }
        if !more? {
            return Ok(());
        }
    }
    for index in 0..archive.files.len() {
        if archive.stream_map.file_block_index[index].is_none()
            && wanted(index)
            && !visit(index, &describe(index), &mut io::empty())?
        {
            break;
        }
    }
    Ok(())
}

type Row = (usize, String, Option<u64>);

/// Rows, whether some were left out, and the beginning of a single compressed text.
fn list(
    input: impl Input + 'static,
    name: &str,
    password: Option<&str>,
) -> Result<(Vec<Row>, bool, Option<String>)> {
    let start = Instant::now();
    let mut rows = Vec::new();
    let mut clipped = false;
    let mut excerpt = None;
    walk(
        input,
        name,
        password,
        Mode::List,
        &mut |index, item, reader| {
            if rows.len() == MAX_ROWS || start.elapsed() > LIST_TIME {
                clipped = true;
                return Ok(false);
            }
            let mut size = item.size;
            if size.is_none() {
                let mut text = Vec::new();
                reader.take(256 * 1024).read_to_end(&mut text)?;
                let rest = io::copy(&mut reader.take(MAX_PREVIEW), &mut io::sink())?;
                size = (rest < MAX_PREVIEW).then_some(text.len() as u64 + rest);
                // A clipped text may end within a character.
                let valid = match std::str::from_utf8(&text) {
                    Err(e) if e.error_len().is_none() => e.valid_up_to(),
                    _ => text.len(),
                };
                text.truncate(valid);
                excerpt = String::from_utf8(text).ok().filter(|s| !s.contains('\0'));
            }
            if item.kind == Kind::File && !junk(&item.name) {
                rows.push((index, item.name.clone(), size));
            }
            Ok(true)
        },
    )?;
    Ok((rows, clipped, excerpt))
}

/// Try the password on the first protected file, before anyone chooses a folder.
fn probe(
    mut input: impl Input + 'static,
    name: &str,
    password: Option<&str>,
    only: Option<usize>,
) -> Result<()> {
    let mut magic = [0; 2];
    fill(&mut input, &mut magic)?;
    input.rewind()?;
    if &magic != b"PK" && &magic != b"7z" {
        return Ok(());
    }
    let mode = only.map_or(Mode::All, Mode::One);
    walk(input, name, password, mode, &mut |_, item, reader| {
        if !item.protected || item.size == Some(0) {
            return Ok(true);
        }
        io::copy(&mut reader.take(256 * 1024), &mut io::sink())?;
        Ok(false)
    })
}

fn read_entry(
    input: impl Input + 'static,
    name: &str,
    password: Option<&str>,
    index: usize,
) -> Result<Vec<u8>> {
    let mut data = None;
    walk(
        input,
        name,
        password,
        Mode::One(index),
        &mut |_, item, reader| {
            if item.kind != Kind::File {
                return Err(Failure("unsupported"));
            }
            let mut bytes = Vec::new();
            reader.take(MAX_PREVIEW + 1).read_to_end(&mut bytes)?;
            if bytes.len() as u64 > MAX_PREVIEW {
                return Err(Failure("large"));
            }
            data = Some(bytes);
            Ok(false)
        },
    )?;
    data.ok_or(Failure("damaged"))
}

/// Turn an archive name into a path below the target folder. Refuse anything that points elsewhere.
fn relative(name: &str, windows: bool) -> Result<PathBuf> {
    let mut path = PathBuf::new();
    for part in name.split(['/', '\\']) {
        match part {
            "" | "." => continue,
            ".." => return Err(Failure("unsafe")),
            _ if part.contains('\0') => return Err(Failure("unsafe")),
            _ => {}
        }
        if !windows {
            path.push(part);
            continue;
        }
        // Colons would address drives and alternate data streams.
        let mut part = part.replace(
            |c: char| c < ' ' || matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*'),
            "_",
        );
        if part.ends_with(['.', ' ']) {
            part.push('_');
        }
        let device = part.split('.').next().unwrap_or_default().trim_end();
        let device = device.to_ascii_uppercase();
        let numbered = device
            .strip_prefix("COM")
            .or_else(|| device.strip_prefix("LPT"))
            .is_some_and(|n| n.chars().count() == 1);
        if numbered || matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
            part.insert(0, '_');
        }
        path.push(part);
    }
    Ok(path)
}

/// Create a new file or folder and never touch an existing one.
fn claim(folder: &Path, name: &str, directory: bool) -> io::Result<PathBuf> {
    let (base, ext) = match name.rsplit_once('.') {
        Some((base, ext)) if !directory && !base.is_empty() => (base, format!(".{ext}")),
        _ => (name, String::new()),
    };
    for n in 1..10_000 {
        let path = folder.join(if n == 1 {
            name.to_owned()
        } else {
            format!("{base} {n}{ext}")
        });
        let created = if directory {
            fs::create_dir(&path)
        } else {
            File::create_new(&path).map(drop)
        };
        match created {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            // Windows reports existing directories as inaccessible files.
            Err(_) if path.symlink_metadata().is_ok() => continue,
            result => return result.map(|_| path),
        }
    }
    Err(ErrorKind::AlreadyExists.into())
}

/// Only links that stay within the unpacked folder. After the leading "..",
/// no further ones may follow, since they could climb out through another link.
#[cfg(unix)]
fn contained(link: &Path, target: &Path) -> bool {
    use std::path::Component;
    let depth = link.components().count() - 1;
    let mut parts = target.components().peekable();
    let mut up = 0;
    while parts.next_if_eq(&Component::ParentDir).is_some() {
        up += 1;
    }
    up <= depth && target.is_relative() && parts.all(|c| matches!(c, Component::Normal(_)))
}

#[cfg(unix)]
fn make_links(root: &Path, links: Vec<(PathBuf, Vec<u8>)>) -> Result<usize> {
    use std::os::unix::ffi::OsStringExt;
    let mut skipped = 0;
    let mut safe = Vec::new();
    for (link, target) in links {
        let target = PathBuf::from(std::ffi::OsString::from_vec(target));
        if target.as_os_str().is_empty() || !contained(&link, &target) {
            skipped += 1;
            continue;
        }
        // All folders have to exist before the first link does.
        fs::create_dir_all(root.join(&link).parent().unwrap_or(root))?;
        safe.push((link, target));
    }
    for (link, target) in safe {
        if std::os::unix::fs::symlink(target, root.join(link)).is_err() {
            skipped += 1;
        }
    }
    Ok(skipped)
}

#[cfg(not(unix))]
fn make_links(_: &Path, links: Vec<(PathBuf, Vec<u8>)>) -> Result<usize> {
    Ok(links.len())
}

/// Unpacked files must stay subject to the download checks of the archive.
#[cfg(target_os = "macos")]
mod origin {
    use std::ffi::{CStr, CString};
    use std::path::Path;

    const NAME: &CStr = c"com.apple.quarantine";
    fn path(path: &Path) -> Option<CString> {
        use std::os::unix::ffi::OsStrExt;
        CString::new(path.as_os_str().as_bytes()).ok()
    }
    pub fn read(file: &Path) -> Option<Vec<u8>> {
        let file = path(file)?;
        let mut value = vec![0u8; 4096];
        let count = unsafe {
            libc::getxattr(
                file.as_ptr(),
                NAME.as_ptr(),
                value.as_mut_ptr().cast(),
                value.len(),
                0,
                0,
            )
        };
        value.truncate(usize::try_from(count).ok()?);
        Some(value)
    }
    pub fn write(file: &Path, value: &[u8]) -> std::io::Result<()> {
        let file = path(file).ok_or(std::io::ErrorKind::InvalidInput)?;
        let done = unsafe {
            libc::setxattr(
                file.as_ptr(),
                NAME.as_ptr(),
                value.as_ptr().cast(),
                value.len(),
                0,
                libc::XATTR_NOFOLLOW,
            )
        };
        if done == 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
}
#[cfg(windows)]
mod origin {
    use std::path::{Path, PathBuf};
    fn stream(file: &Path) -> PathBuf {
        let mut name = file.as_os_str().to_owned();
        name.push(":Zone.Identifier");
        name.into()
    }
    pub fn read(file: &Path) -> Option<Vec<u8>> {
        std::fs::read(stream(file)).ok()
    }
    pub fn write(file: &Path, value: &[u8]) -> std::io::Result<()> {
        if file.is_dir() {
            return Ok(());
        }
        std::fs::write(stream(file), value)
    }
}
#[cfg(not(any(target_os = "macos", windows)))]
mod origin {
    use std::path::Path;
    pub fn read(_: &Path) -> Option<Vec<u8>> {
        None
    }
    pub fn write(_: &Path, _: &[u8]) -> std::io::Result<()> {
        Ok(())
    }
}

fn mark(folder: &Path, value: &[u8]) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            mark(&entry.path(), value)?;
        }
        origin::write(&entry.path(), value)?;
    }
    Ok(())
}

fn write_file(
    root: &Path,
    path: &Path,
    item: &Item,
    reader: &mut dyn Read,
    tick: &mut dyn FnMut(),
) -> Result<()> {
    let target = root.join(path);
    let folder = target.parent().ok_or(Failure("unsafe"))?;
    let name = path.file_name().ok_or(Failure("unsafe"))?;
    fs::create_dir_all(folder)?;
    let target = claim(folder, &name.to_string_lossy(), false)?;
    let mut file = fs::OpenOptions::new().write(true).open(&target)?;
    let mut buffer = vec![0; 128 * 1024];
    loop {
        if CANCELLED.load(Ordering::Relaxed) {
            return Err(Failure("cancelled"));
        }
        match reader.read(&mut buffer)? {
            0 => break,
            count => file.write_all(&buffer[..count])?,
        }
        tick();
    }
    #[cfg(unix)]
    if item.executable {
        use std::os::unix::fs::PermissionsExt;
        // Extend the user's default permissions instead of trusting those in the archive.
        let mode = file.metadata()?.permissions().mode();
        file.set_permissions(fs::Permissions::from_mode(mode | (mode & 0o444) >> 2))?;
    }
    #[cfg(not(unix))]
    let _ = item.executable;
    if let Some(time) = item.modified {
        let _ = file.set_modified(time);
    }
    Ok(())
}

/// Unpack into a hidden folder first, so a damaged or cancelled archive leaves nothing behind.
/// Returns the new item and how many links or special files were left out.
fn unpack(
    input: impl Input + 'static,
    name: &str,
    password: Option<&str>,
    only: Option<usize>,
    source: Option<&Path>,
    folder: &Path,
    tick: &mut dyn FnMut(),
) -> Result<(PathBuf, usize)> {
    let temp = tempfile::Builder::new()
        .prefix(".lupia-")
        .tempdir_in(folder)?;
    let root = temp.path();
    let mut links = Vec::new();
    let mut skipped = 0;
    let mode = only.map_or(Mode::All, Mode::One);
    walk(input, name, password, mode, &mut |_, item, reader| {
        if CANCELLED.load(Ordering::Relaxed) {
            return Err(Failure("cancelled"));
        }
        if junk(&item.name) {
            return Ok(true);
        }
        let mut path = relative(&item.name, cfg!(windows))?;
        if only.is_some() {
            path = path.file_name().ok_or(Failure("unsafe"))?.into();
        }
        if path.as_os_str().is_empty() {
            return Ok(true);
        }
        match item.kind {
            Kind::File => write_file(root, &path, item, reader, tick)?,
            Kind::Dir => fs::create_dir_all(root.join(path))?,
            Kind::Link => {
                let mut target = Vec::new();
                reader.take(4096).read_to_end(&mut target)?;
                links.push((path, target));
            }
            Kind::Other => skipped += 1,
        }
        Ok(true)
    })?;
    skipped += make_links(root, links)?;

    let quarantine = source.and_then(origin::read);
    if let Some(value) = &quarantine {
        mark(root, value)?;
    }
    let mut entries = fs::read_dir(root)?.collect::<io::Result<Vec<_>>>()?;
    let single = match entries.as_slice() {
        [] => return Err(Failure("empty")),
        [entry] => {
            let kind = entry.file_type()?;
            (!kind.is_symlink()).then(|| (entry.path(), entry.file_name(), kind.is_dir()))
        }
        _ => None,
    };
    let target = match single {
        Some((file, name, false)) => {
            let target = claim(folder, &name.to_string_lossy(), false)?;
            if let Err(e) = fs::rename(file, &target) {
                let _ = fs::remove_file(&target);
                return Err(e.into());
            }
            return Ok((target, skipped));
        }
        // Avoid a folder that contains nothing but another folder.
        Some((inner, name, true)) => {
            entries = fs::read_dir(inner)?.collect::<io::Result<_>>()?;
            claim(folder, &name.to_string_lossy(), true)?
        }
        None => {
            let name = relative(&stem(name).replace(['/', '\\'], "_"), cfg!(windows))
                .ok()
                .filter(|p| !p.as_os_str().is_empty());
            let name = name.as_deref().unwrap_or(Path::new("Archive"));
            claim(folder, &name.to_string_lossy(), true)?
        }
    };
    let moved = entries
        .iter()
        .try_for_each(|entry| fs::rename(entry.path(), target.join(entry.file_name())))
        .and_then(|_| match &quarantine {
            Some(value) => origin::write(&target, value),
            None => Ok(()),
        });
    if let Err(e) = moved {
        let _ = fs::remove_dir_all(&target);
        return Err(e.into());
    }
    Ok((target, skipped))
}

fn granted(app: &AppHandle, path: &Path) -> std::result::Result<String, &'static str> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let known = path
        .extension()
        .is_some_and(|ext| EXTENSIONS.iter().any(|e| ext.eq_ignore_ascii_case(e)));
    if !known || !path.is_file() || !app.fs_scope().is_allowed(path) {
        return Err("denied");
    }
    Ok(name.into_owned())
}

#[tauri::command]
pub async fn archive_list(
    app: AppHandle,
    path: PathBuf,
    password: Option<String>,
) -> std::result::Result<(Vec<Row>, bool, Option<String>), &'static str> {
    let name = granted(&app, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        list(File::open(path)?, &name, password.as_deref())
    })
    .await
    .map_err(|_| "damaged")?
    .map_err(|e| e.0)
}

#[tauri::command]
pub async fn archive_entry(
    app: AppHandle,
    path: PathBuf,
    index: usize,
    password: Option<String>,
) -> std::result::Result<tauri::ipc::Response, &'static str> {
    let name = granted(&app, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        read_entry(File::open(path)?, &name, password.as_deref(), index)
    })
    .await
    .map_err(|_| "damaged")?
    .map(tauri::ipc::Response::new)
    .map_err(|e| e.0)
}

#[tauri::command]
pub fn cancel_unpacking() {
    CANCELLED.store(true, Ordering::Relaxed);
}

/// The native dialog chooses the folder, the web view cannot name one.
/// The body holds archives that are not files themselves. `path` is then the file they came from.
/// With a `check` header, only test whether the archive opens with the password.
#[tauri::command]
pub async fn unpack_archive(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> std::result::Result<Option<(PathBuf, usize)>, &'static str> {
    use tauri_plugin_dialog::DialogExt;
    let header = |name| {
        let value = request.headers().get(name)?.to_str().ok()?;
        percent_encoding::percent_decode_str(value)
            .decode_utf8()
            .ok()
            .map(|s| s.into_owned())
    };
    if super::is_quick_preview() {
        return Err("denied");
    }
    let path = header("path").map(PathBuf::from);
    if path.as_ref().is_some_and(|p| !app.fs_scope().is_allowed(p)) {
        return Err("denied");
    }
    let only = header("index").and_then(|n| n.parse::<usize>().ok());
    let password = header("password");
    let check = header("check").is_some();
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if !bytes.is_empty() => Some(bytes.clone()),
        _ => None,
    };
    let name = match (&bytes, &path) {
        (Some(_), _) => header("name").ok_or("damaged")?,
        (None, Some(path)) => granted(&app, path)?,
        _ => return Err("denied"),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let (inner, total): (Box<dyn Input>, u64) = match (bytes, &path) {
            (Some(bytes), _) => {
                let total = bytes.len() as u64;
                (Box::new(Cursor::new(bytes)), total)
            }
            (None, Some(path)) => {
                let file = File::open(path)?;
                let total = file.metadata()?.len();
                (Box::new(file), total)
            }
            _ => return Err(Failure("denied")),
        };
        if check {
            probe(inner, &name, password.as_deref(), only)?;
            return Ok(None);
        }
        CANCELLED.store(false, Ordering::Relaxed);
        let mut dialog = app
            .dialog()
            .file()
            .set_title(super::ui("Entpacken nach …", "Extract to …"))
            .set_can_create_directories(true);
        if let Some(parent) = path.as_ref().and_then(|p| p.parent()) {
            dialog = dialog.set_directory(parent);
        }
        let Some(folder) = dialog.blocking_pick_folder() else {
            return Ok(None);
        };
        let folder = folder.into_path().map_err(|_| Failure("denied"))?;
        let position = Arc::new(AtomicU64::new(0));
        let input = Tracked {
            inner,
            position: position.clone(),
        };
        let mut last = Instant::now();
        let mut tick = || {
            if last.elapsed() > Duration::from_millis(120) {
                last = Instant::now();
                let done = position.load(Ordering::Relaxed) as f64 / total.max(1) as f64;
                let _ = app.emit("unpack-progress", done.min(1.));
            }
        };
        unpack(
            input,
            &name,
            password.as_deref(),
            only,
            path.as_deref(),
            &folder,
            &mut tick,
        )
        .map(Some)
    })
    .await
    .map_err(|_| "damaged")?
    .map_err(|e: Failure| e.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use zip::write::SimpleFileOptions;

    fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            writer
                .start_file(*name, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn tar(build: impl FnOnce(&mut tar::Builder<Vec<u8>>)) -> Vec<u8> {
        let mut builder = tar::Builder::new(Vec::new());
        build(&mut builder);
        builder.into_inner().unwrap()
    }

    fn add(builder: &mut tar::Builder<Vec<u8>>, name: &str, data: &[u8], mode: u32) {
        let mut header = tar::Header::new_ustar();
        // Written directly, since the builder refuses the names tested here.
        header.as_mut_bytes()[..name.len()].copy_from_slice(name.as_bytes());
        header.set_size(data.len() as u64);
        header.set_mode(mode);
        header.set_mtime(1_700_000_000);
        header.set_cksum();
        builder.append(&header, data).unwrap();
    }

    fn open(data: Vec<u8>, name: &str, folder: &Path) -> Result<(PathBuf, usize)> {
        unpack(
            Cursor::new(data),
            name,
            None,
            None,
            None,
            folder,
            &mut || {},
        )
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(folder)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn lists_previews_and_unpacks_a_zip() {
        let dir = tempfile::tempdir().unwrap();
        let data = zip(&[
            ("Übung/eins.txt", b"one"),
            ("__MACOSX/Übung/._eins.txt", b"x"),
            ("zwei.txt", b"two"),
        ]);
        let (rows, clipped, _) = list(Cursor::new(data.clone()), "Test.zip", None).unwrap();
        assert!(!clipped);
        assert_eq!(
            rows,
            [
                (0, "Übung/eins.txt".into(), Some(3)),
                (2, "zwei.txt".into(), Some(3))
            ]
        );
        let entry = read_entry(Cursor::new(data.clone()), "Test.zip", None, 2).unwrap();
        assert_eq!(entry, b"two");
        for expected in ["Test", "Test 2"] {
            let (path, skipped) = open(data.clone(), "Test.zip", dir.path()).unwrap();
            assert_eq!((path.clone(), skipped), (dir.path().join(expected), 0));
            assert_eq!(names(&path).len(), 2);
            assert_eq!(fs::read(path.join("Übung/eins.txt")).unwrap(), b"one");
        }
        let only = unpack(
            Cursor::new(data),
            "Test.zip",
            None,
            Some(0),
            None,
            dir.path(),
            &mut || {},
        );
        assert_eq!(only.unwrap().0, dir.path().join("eins.txt"));
        assert_eq!(names(dir.path()), ["Test", "Test 2", "eins.txt"]);
    }

    #[test]
    fn a_single_folder_or_file_is_not_wrapped_and_never_replaced() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("notes.txt"), b"mine").unwrap();
        let (path, _) = open(zip(&[("notes.txt", b"new")]), "a.zip", dir.path()).unwrap();
        assert_eq!(path, dir.path().join("notes 2.txt"));
        assert_eq!(fs::read(path).unwrap(), b"new");
        assert_eq!(fs::read(dir.path().join("notes.txt")).unwrap(), b"mine");
        let folder = zip(&[("Reise/a", b"1"), ("Reise/b", b"2")]);
        let (path, _) = open(folder, "a.zip", dir.path()).unwrap();
        assert_eq!(path, dir.path().join("Reise"));
        assert_eq!(names(&path), ["a", "b"]);
    }

    #[test]
    fn failures_leave_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("target");
        fs::create_dir(&folder).unwrap();
        for name in ["../outside", "a/../../outside", "..\\outside"] {
            let data = tar(|b| {
                add(b, "good", b"1", 0o644);
                add(b, name, b"2", 0o644);
            });
            assert_eq!(open(data, "x.tar", &folder), Err(Failure("unsafe")));
        }
        let mut data = zip(&[("a", b"1"), ("b", &[7; 5000])]);
        data.truncate(data.len() - 60);
        assert_eq!(open(data, "x.zip", &folder), Err(Failure("damaged")));
        assert_eq!(open(zip(&[]), "x.zip", &folder), Err(Failure("empty")));
        assert!(names(&folder).is_empty());
        assert_eq!(names(dir.path()), ["target"]);
        // An absolute path stays below the chosen folder.
        let data = tar(|b| add(b, "/etc/lupia", b"1", 0o644));
        let (path, _) = open(data, "x.tar", &folder).unwrap();
        assert_eq!(path, folder.join("etc"));
    }

    #[test]
    fn windows_names_cannot_reach_devices_or_streams() {
        let safe = |name| relative(name, true).unwrap();
        assert_eq!(safe("C:\\a.txt:x"), Path::new("C_").join("a.txt_x"));
        assert_eq!(safe("nul.txt"), Path::new("_nul.txt"));
        assert_eq!(safe("com1"), Path::new("_com1"));
        assert_eq!(safe("ende. "), Path::new("ende. _"));
        assert_eq!(safe("console"), Path::new("console"));
        assert_eq!(relative("a:b", false).unwrap(), Path::new("a:b"));
    }

    #[cfg(unix)]
    #[test]
    fn keeps_inner_links_and_the_executable_bit() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let link = |b: &mut tar::Builder<Vec<u8>>, name: &str, target: &str| {
            let mut header = tar::Header::new_gnu();
            header.set_entry_type(tar::EntryType::Symlink);
            header.set_size(0);
            b.append_link(&mut header, name, target).unwrap();
        };
        let data = tar(|b| {
            link(b, "out", "/etc");
            // Written through the link if it already existed.
            add(b, "out/passwd", b"1", 0o644);
            link(b, "up", "../..");
            link(b, "deep/hop", "../x/../..");
            link(b, "app/current", "../bin/run");
            add(b, "bin/run", b"#!", 0o4777);
        });
        let (path, skipped) = open(data, "x.tar", dir.path()).unwrap();
        assert_eq!(skipped, 3);
        assert_eq!(fs::read(path.join("app/current")).unwrap(), b"#!");
        assert!(path.join("out/passwd").is_file());
        assert!(!path.join("out").is_symlink());
        let meta = path.join("bin/run").metadata().unwrap();
        assert_eq!(meta.permissions().mode() & 0o7100, 0o100);
        let modified = meta.modified().unwrap().duration_since(UNIX_EPOCH).unwrap();
        assert_eq!(modified.as_secs(), 1_700_000_000);
    }

    #[test]
    fn single_streams_show_an_excerpt() {
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all("Grüße".as_bytes()).unwrap();
        let data = gz.finish().unwrap();
        let (rows, _, excerpt) = list(Cursor::new(data.clone()), "a.txt.gz", None).unwrap();
        assert_eq!(rows, [(0, "a.txt".into(), Some(7))]);
        assert_eq!(excerpt.as_deref(), Some("Grüße"));
        let dir = tempfile::tempdir().unwrap();
        let (path, _) = open(data, "a.txt.gz", dir.path()).unwrap();
        assert_eq!(path, dir.path().join("a.txt"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn unpacked_files_inherit_the_quarantine() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("a.zip");
        fs::write(&source, zip(&[("App/run", b"1"), ("App/b", b"2")])).unwrap();
        let value = b"0083;00000000;Test;";
        origin::write(&source, value).unwrap();
        let input = File::open(&source).unwrap();
        let (path, _) = unpack(
            input,
            "a.zip",
            None,
            None,
            Some(&source),
            dir.path(),
            &mut || {},
        )
        .unwrap();
        for file in [path.clone(), path.join("run"), path.join("b")] {
            assert_eq!(origin::read(&file).as_deref(), Some(&value[..]));
        }
    }

    #[test]
    #[ignore = "requires 7z and tar"]
    fn reads_archives_of_other_tools() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("in/Mondsee");
        fs::create_dir_all(source.join("leer")).unwrap();
        fs::write(source.join("eins.txt"), vec![b'a'; 300_000]).unwrap();
        fs::write(source.join("zwei ü.txt"), b"two").unwrap();
        fs::write(source.join("null"), b"").unwrap();
        let run = |cmd: &mut Command| {
            let output = cmd.current_dir(dir.path().join("in")).output().unwrap();
            assert!(output.status.success(), "{output:?}");
        };
        let mut files = Vec::new();
        for args in [
            &["plain.7z"][..],
            &["ppmd.7z", "-m0=PPMd"],
            &["single.7z", "-ms=off"],
            &["bzip.7z", "-m0=BZip2"],
            &["plain.zip"],
            &["d64.zip", "-mm=Deflate64"],
            &["lzma.zip", "-mm=LZMA"],
        ] {
            let file = dir.path().join(args[0]);
            run(crate::video::tool("7z")
                .arg("a")
                .arg(&file)
                .arg("Mondsee")
                .args(&args[1..]));
            files.push(file);
        }
        for (ext, flag) in [
            ("tar", "-cf"),
            ("tgz", "-czf"),
            ("tar.xz", "-cJf"),
            ("tar.bz2", "-cjf"),
        ] {
            let file = dir.path().join("plain.".to_owned() + ext);
            run(Command::new("tar").arg(flag).arg(&file).arg("Mondsee"));
            files.push(file);
        }
        for file in files {
            let name = file.file_name().unwrap().to_str().unwrap();
            let (rows, ..) = list(File::open(&file).unwrap(), name, None).unwrap();
            assert_eq!(rows.len(), 3, "{name}");
            for (index, entry, size) in rows {
                let data = read_entry(File::open(&file).unwrap(), name, None, index).unwrap();
                assert_eq!(size, Some(data.len() as u64), "{name} {entry}");
                if entry.contains("zwei") {
                    assert_eq!(data, b"two", "{name}");
                }
            }
            let out = tempfile::tempdir().unwrap();
            let input = File::open(&file).unwrap();
            let (path, skipped) =
                unpack(input, name, None, None, None, out.path(), &mut || {}).unwrap();
            assert_eq!(skipped, 0);
            assert_eq!(path, out.path().join("Mondsee"), "{name}");
            assert_eq!(names(&path).len(), 4, "{name}");
            let text = fs::read(path.join("eins.txt")).unwrap();
            assert_eq!(text, vec![b'a'; 300_000], "{name}");
        }
        for args in [
            &["old.zip", "-mem=ZipCrypto"][..],
            &["aes.zip", "-mem=AES256"],
            &["plain.7z"],
            &["names.7z", "-mhe=on"],
        ] {
            let name = args[0];
            // This version of 7z cannot write other characters to ZIP files.
            let zip = name.ends_with(".zip");
            let secret = if zip { "geheim" } else { "geheim ü" };
            let file = dir.path().join("secret ".to_owned() + name);
            run(crate::video::tool("7z")
                .args(["a".to_owned(), format!("-p{secret}")])
                .arg(&file)
                .arg("Mondsee")
                .args(&args[1..]));
            let open = || File::open(&file).unwrap();
            for wrong in [None, Some("falsch")] {
                let out = tempfile::tempdir().unwrap();
                let refused = Err(Failure("encrypted"));
                assert_eq!(probe(open(), name, wrong, None), refused, "{name}");
                let result = unpack(open(), name, wrong, None, None, out.path(), &mut || {});
                assert_eq!(result.map(|_| ()), refused, "{name}");
                assert!(names(out.path()).is_empty());
            }
            let password = Some(secret);
            assert_eq!(probe(open(), name, password, None), Ok(()), "{name}");
            let (rows, ..) = list(open(), name, password).unwrap();
            for (index, entry, _) in rows {
                let data = read_entry(open(), name, password, index).unwrap();
                assert!(!entry.contains("zwei") || data == b"two", "{name}");
            }
            let out = tempfile::tempdir().unwrap();
            let result = unpack(open(), name, password, None, None, out.path(), &mut || {});
            assert_eq!(names(&result.unwrap().0).len(), 4, "{name}");
        }
    }
}
