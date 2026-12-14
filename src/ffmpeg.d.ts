declare module '@ffmpeg/core' {
  export default function createCore(options: { mainScriptUrlOrBlob: string }): Promise<{
    FS: { writeFile(name: string, data: Uint8Array): void; readFile(name: string): Uint8Array<ArrayBuffer> }
    exec(...args: string[]): number
  }>
}
