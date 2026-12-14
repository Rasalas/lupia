import SevenZip from '7z-wasm'
import wasm from '7z-wasm/7zz.wasm?url'

// WORKERFS exposes only the input blob, without copying an entire disk image into the WASM heap.
async function list(file: File) {
  const ext = file.name.split('.').at(-1)!.toLowerCase()
  if (!['dmg', 'exe', 'apk'].includes(ext)) throw Error()
  const entries: string[] = []
  let total = 0
  const program = await SevenZip({
    locateFile: () => new URL(wasm, import.meta.url).href,
    print(line) {
      if (!line.startsWith('Path = ') || entries.length >= 3000 || total > 1_000_000) return
      const name = line.slice(7, 507)
      total += name.length
      entries.push(name)
    },
    printErr: () => {},
    stdin: () => -1,
  })
  const name = 'package.' + ext
  program.FS.mkdir('/in')
  program.FS.mount(program.WORKERFS, { blobs: [{ name, data: file }] }, '/in')
  program.callMain(['l', '-slt', '-ba', '-bsp0', '-sccUTF-8', '-p-', '--', '/in/' + name])
  return entries
}
self.onmessage = ({ data }) =>
  void list(data)
    .then((names) => self.postMessage(names))
    .catch(() => self.postMessage(null))
