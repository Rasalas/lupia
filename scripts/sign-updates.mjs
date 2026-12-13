// The signing key is supplied only to the signing job, never to package builds.
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root=resolve(process.argv[2])
const {version}=JSON.parse(readFileSync('package.json'))
const tag='v'+version
assert.match(tag,/^v\d+\.\d+\.\d+(-beta\.\d+)?$/)
assert.equal(process.env.GITHUB_REF_NAME,tag)
const pub=JSON.parse(readFileSync('src-tauri/tauri.conf.json')).plugins.updater.pubkey
const unpack=value=>Buffer.from(value,'base64').toString().trim().split(/\r?\n/)
const raw=Buffer.from(unpack(pub)[1],'base64')
const key=createPublicKey({format:'der',type:'spki',key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),raw.subarray(10)])})
const packages = [
  ['Lupia_'+version+'_universal.app.tar.gz','darwin-aarch64','darwin-x86_64'],
  ['Lupia_'+version+'_x64_en-US.msi','windows-x86_64-msi','windows-x86_64'],
  ['Lupia_'+version+'_amd64.AppImage','linux-x86_64-appimage','linux-x86_64'],
  ['Lupia_'+version+'_amd64.deb','linux-x86_64-deb'],
  ['Lupia-'+version+'-1.x86_64.rpm','linux-x86_64-rpm'],
]
if (!version.includes('-')) packages.push(['Lupia_'+version+'_x64-setup.exe','windows-x86_64-nsis'])
const manifest={version,pub_date:new Date().toISOString(),platforms:{}}
const files=['Lupia_'+version+'_universal.dmg']
for (const [file,...targets] of packages) {
  const path=resolve(root,file)
  if (!process.argv.includes('--verify')) {
    execFileSync('node_modules/.bin/tauri',['signer','sign','--app-version',version,path],{stdin:'ignore'})
  }
  const signature=readFileSync(path+'.sig','utf8').trim()
  // Independently verify the Minisign prehash, key id and signed version.
  const [,encoded,comment,global]=unpack(signature)
  const packet=Buffer.from(encoded,'base64')
  assert.equal(packet.subarray(0,2).toString(),'ED')
  assert.deepEqual(packet.subarray(2,10),raw.subarray(2,10))
  const sig=packet.subarray(10)
  assert(verify(null,createHash('blake2b512').update(readFileSync(path)).digest(),key,sig))
  assert(comment.startsWith('trusted comment: ') && comment.split('\t').includes('version:'+version))
  assert(verify(null,Buffer.concat([sig,Buffer.from(comment.slice('trusted comment: '.length))]),key,Buffer.from(global,'base64')))
  const url='https://github.com/Rasalas/lupia/releases/download/'+tag+'/'+file
  for (const target of targets) manifest.platforms[target]={url,signature}
  files.push(file,file+'.sig')
  console.log('Verified',file)
}
const json=resolve(root,'latest.json')
if (process.argv.includes('--verify')) {
  const published=JSON.parse(readFileSync(json))
  assert.equal(published.version,version)
  assert.deepEqual(published.platforms,manifest.platforms)
} else {
  writeFileSync(json,JSON.stringify(manifest,null,2)+'\n')
  files.push('latest.json')
  writeFileSync(resolve(root,'SHA256SUMS.txt'),files.sort().map(file=>
    createHash('sha256').update(readFileSync(resolve(root,file))).digest('hex')+'  '+file+'\n').join(''))
}
