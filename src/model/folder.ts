export const rawTypes: Record<string, string> = {
  dng: 'image/x-adobe-dng',
  cr2: 'image/x-canon-cr2',
  cr3: 'image/x-canon-cr3',
  nef: 'image/x-nikon-nef',
  nrw: 'image/x-nikon-nrw',
  arw: 'image/x-sony-arw',
  raf: 'image/x-fuji-raf',
  orf: 'image/x-olympus-orf',
  rw2: 'image/x-panasonic-rw2',
  pef: 'image/x-pentax-pef',
  srw: 'image/x-samsung-srw',
  raw: 'image/x-camera-raw',
}

export const designTypes: Record<string, string> = {
  psd: 'image/vnd.adobe.photoshop', psb: 'image/vnd.adobe.photoshop', psdt: 'image/vnd.adobe.photoshop',
  ai: 'image/x-illustrator', ait: 'image/x-illustrator',
  eps: 'image/x-eps', epsf: 'image/x-eps',
  indd: 'image/x-indesign', indt: 'image/x-indesign', idml: 'image/x-indesign',
  xd: 'image/x-adobe-xd',
  af: 'image/x-affinity', affinity: 'image/x-affinity', afphoto: 'image/x-affinity', afdesign: 'image/x-affinity', afpub: 'image/x-affinity',
  cdr: 'image/x-coreldraw', cdt: 'image/x-coreldraw',
  kra: 'image/x-krita',
  ora: 'image/openraster',
}

export function isDesign(name: string) {
  return name.includes('.') && Object.hasOwn(designTypes, name.split('.').at(-1)!.toLowerCase())
}

export const imageTypes: Record<string, string> = {
  ...rawTypes, ...designTypes,
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml',
}

export const codeLanguages: Record<string, string> = {
  env: 'ini', ini: 'ini', conf: 'ini', toml: 'ini', yaml: 'yaml', yml: 'yaml',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript',
  tsx: 'typescript', css: 'css', py: 'python', rs: 'rust', sh: 'bash',
  bash: 'bash', go: 'go', java: 'java', sql: 'sql', html: 'xml',
  htm: 'xml', json: 'json', jsonc: 'json', xml: 'xml', c: 'c',
  h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', swift: 'swift',
  php: 'php', rb: 'ruby', kt: 'kotlin', dart: 'dart',
}

export const previewTypes: Record<string, string> = {
  ase: 'application/x-adobe-ase', aco: 'application/x-adobe-aco',
  'doc': 'application/msword',
  'xls': 'application/vnd.ms-excel',
  'ppt': 'application/vnd.ms-powerpoint',
  'pages': 'application/vnd.apple.pages',
  'numbers': 'application/vnd.apple.numbers',
  'key': 'application/vnd.apple.keynote',
  'rar': 'application/vnd.rar',
  'mkv': 'video/x-matroska',
  '7z': 'application/x-7z-compressed',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  zip: 'application/zip',
  ics: 'text/calendar',
  vcf: 'text/vcard',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp:'application/vnd.oasis.opendocument.presentation',
  'stl': 'model/stl',
  '3mf': 'model/3mf',
  'obj': 'model/obj',
  'ply': 'model/ply',
  'glb': 'model/gltf-binary',
  'eml': 'message/rfc822',
  'msg': 'application/vnd.ms-outlook',
  epub: 'application/epub+zip',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac',
  md: 'text/markdown', markdown: 'text/markdown', mdown: 'text/markdown',
  ...Object.fromEntries(['txt', 'log', 'csv', 'tsv', ...Object.keys(codeLanguages)].map((ext) => [ext, 'text/plain'])),
}

export function previewType(name: string) {
  const ext = name.includes('.') ? name.split('.').at(-1)!.toLowerCase() : ''
  return Object.hasOwn(previewTypes, ext) ? previewTypes[ext] : ''
}

export function fileType(name: string) {
  const ext = name.includes('.') ? name.split('.').at(-1)!.toLowerCase() : ''
  return ext === 'pdf' ? 'application/pdf' : Object.hasOwn(imageTypes, ext) ? imageTypes[ext] : previewType(name)
}

export interface FolderEntry {
  path?: string
  name: string
  load: () => Promise<File>
}

export interface Folder {
  parentMail?: { folder:Folder; file:File }
  directoryPath?: string
  name: string
  entries: FolderEntry[]
  current: FolderEntry
  imagesOnly: boolean
}

const order = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

export function makeFolder(name: string, files: FolderEntry[], selected?: string): Folder | undefined {
  const entries = files.filter((f) => (!f.name.startsWith('.') || f.name === '.env') && fileType(f.name))
    .sort((a, b) => order.compare(a.name, b.name) || a.name.localeCompare(b.name))
  const current = selected ? entries.find((file) => file.name === selected) : entries[0]
  if (!current) return
  return { name, entries, current, imagesOnly: !!selected && fileType(current.name).startsWith('image/') }
}

export function webFolder(files: File[]) {
  // A directory input includes its entire subtree. Only show immediate children.
  const entries = files.filter((file) => file.webkitRelativePath.split('/').length === 2)
  return makeFolder(files[0]?.webkitRelativePath.split('/')[0] ?? '', entries.map((file) => ({ name: file.name, load: async () => file })))
}

export function visibleFiles(folder: Folder): FolderEntry[] {
  return folder.imagesOnly ? folder.entries.filter((f) => fileType(f.name).startsWith('image/')) : folder.entries
}
