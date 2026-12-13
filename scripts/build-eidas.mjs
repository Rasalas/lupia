// Bundle interpreters with the checker, never launch Python from a user's PATH.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const universal = process.argv.includes('--universal')
const host = execFileSync('rustc',['-vV'],{encoding:'utf8'}).match(/^host: (.+)$/m)[1].trim()
const target = universal ? 'universal-apple-darwin' : host
const dir = resolve('src-tauri/eidas-bin')
mkdirSync(dir,{recursive:true})
// PyInstaller packs Python and its native extensions inside the executable.
// Sign them before compression so hardened runtime can load them after extraction.
const signing = process.platform === 'darwin' && process.env.LUPIA_SIGNING_IDENTITY
  ? ['--codesign-identity', process.env.LUPIA_SIGNING_IDENTITY] : []
const externalBin = []
for (const arch of universal ? ['aarch64','x86_64'] : [host.split('-')[0]]) {
  const name = 'lupia-eidas-'+arch
  const python = process.platform==='darwin' ? 'cpython-3.13-macos-'+arch+'-none' : '3.13'
  const env = {...process.env, UV_PROJECT_ENVIRONMENT:resolve('integrations/eidas/.venv-'+arch)}
  if (process.platform==='darwin' && arch==='x86_64') {
    execFileSync('bash',['scripts/eidas-intel.sh'],{stdio:'inherit'})
    env.OPENSSL_DIR = dir+'/openssl-intel-3.5.10'
    env.OPENSSL_STATIC = '1'
    env.MACOSX_DEPLOYMENT_TARGET = '11.0'
  }
  const run = args=>execFileSync('uv',['run','--locked','--python',python,'--project','integrations/eidas',...args],{env,stdio:'inherit'})
  run(['python','-c',`import platform; assert platform.machine().lower().replace('amd64','x86_64').replace('arm64','aarch64') == '${arch}'`])
  run(['python','-m','PyInstaller','--noconfirm','--onefile','--noupx','--log-level','WARN',...signing,
    '--name',name+'-'+target,'--distpath',dir,'--specpath',dir,'--workpath',dir+'/work',
    '--collect-data','pyhanko','--collect-data','signxml','--collect-data','tzdata',
    '--hidden-import','xsdata.formats.dataclass.parsers.handlers.lxml',
    'integrations/eidas/validate.py'])
  // Tauri builds the two Rust targets separately before assembling the app.
  if (universal) for (const slice of ['aarch64','x86_64']) {
    copyFileSync(dir+'/'+name+'-'+target,dir+'/'+name+'-'+slice+'-apple-darwin')
  }
  externalBin.push('eidas-bin/'+name)
}
writeFileSync(dir+'/bundle.json',JSON.stringify({bundle:{externalBin}}))
