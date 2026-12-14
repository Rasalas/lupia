// Bundle members come from a directory picker or the scoped desktop inventory.
// Never interpret names in the RTF text as filesystem paths.
export const bundles = new WeakMap<File, File[]>()
export function webDocuments(files: File[]) {
  const root = files[0]?.webkitRelativePath.split('/')[0] ?? ''
  const documents: File[] = []
  const packages = new Map<string, File[]>()
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/')
    const packageName = parts.length === 2 ? root : parts.length === 3 && !/\.rtfd$/i.test(root) ? parts[1] : ''
    if (/\.rtfd$/i.test(packageName)) {
      if (!packages.has(packageName)) packages.set(packageName, [])
      packages.get(packageName)!.push(file)
    } else if (parts.length === 2) documents.push(file)
  }
  for (const [name, items] of packages) {
    const main = items.find((f) => /^TXT\.rtf$/i.test(f.name))
    if (!main) continue
    const doc = new File([main], name, { type: 'application/rtfd', lastModified: main.lastModified })
    bundles.set(doc, items.filter((f) => !/^TXT\.rtf$/i.test(f.name) && !f.name.startsWith('.')).slice(0, 256))
    documents.push(doc)
  }
  return documents
}
