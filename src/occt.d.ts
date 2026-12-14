declare module 'occt-import-js' {
  export type StepMesh = {
    attributes: { position: { array: number[] }; normal?: { array: number[] } }
    index: { array: number[] }
    color?: [number, number, number]
  }
  export default function init(options: { locateFile: () => string }): Promise<{
    ReadStepFile(bytes: Uint8Array, options: null): { success: boolean; meshes: StepMesh[] }
  }>
}
declare module 'seek-bzip' {
  const bzip: { decode(input: Uint8Array, output: { writeByte(b: number): void }, multi: boolean): void }
  export default bzip
}
