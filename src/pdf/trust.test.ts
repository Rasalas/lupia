import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Certificate, CertificateRevocationList, OCSPRequest, OCSPResponse } from 'pkijs'
import { assess } from './trust'
import { member, unwrapOCSP, validateEvidence } from './revocation'
import { inspectSignatures, signPdf } from './certificate'
import { PDFDocument, PDFName } from 'pdf-lib'

const cwd = mkdtempSync(join(tmpdir(),'lupia-pki-'))
const openssl = (...args:string[])=>execFileSync('openssl',args,{cwd,stdio:'pipe'})
const read = (file:string)=>new Uint8Array(readFileSync(join(cwd,file)))
const write = (file:string,data:string)=>writeFileSync(join(cwd,file),data)
let ca: Certificate, leaf: Certificate, other: Certificate

beforeAll(()=>{
  write('ca.cnf', `[ca]
default_ca=local
[local]
database=index
serial=serial
new_certs_dir=.
certificate=root.pem
private_key=root.key
default_days=3
default_crl_days=1
default_md=sha256
policy=policy
x509_extensions=leaf
[policy]
commonName=supplied
[leaf]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
authorityInfoAccess=OCSP;URI:http://status.example.org/ocsp
crlDistributionPoints=URI:https://ca.example.org/test.crl
`)
  write('index','')
  write('serial','01\n')
  openssl('req','-new','-x509','-newkey','rsa:2048','-nodes','-keyout','root.key','-out','root.pem','-days','4',
    '-subj','/CN=Test CA','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign')
  for (const id of ['leaf','other']) {
    openssl('req','-new','-newkey','rsa:2048','-nodes','-keyout',id+'.key','-out',id+'.csr','-subj','/CN='+id)
    openssl('ca','-config','ca.cnf','-batch','-in',id+'.csr','-out',id+'.pem','-notext')
  }
  write('mid.ext','basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n')
  write('delegate.ext','basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=OCSPSigning\n')
  for (const [id,issuer] of [['mid','root'],['delegate','root'],['child','mid']]) {
    openssl('req','-new','-newkey','rsa:2048','-nodes','-keyout',id+'.key','-out',id+'.csr','-subj','/CN='+id)
    openssl('x509','-req','-in',id+'.csr','-CA',issuer+'.pem','-CAkey',issuer+'.key','-CAcreateserial','-days','2','-out',id+'.pem',
      ...id==='child'?[]:['-extfile',id+'.ext'])
  }
  for (const id of ['delegate','other']) {
    openssl('ocsp','-index','index','-rsigner',id+'.pem','-rkey',id+'.key','-CA','root.pem','-issuer','root.pem',
      '-cert','leaf.pem','-ndays','1','-respout',id+'.ocsp')
  }
  for (const id of ['root','leaf','other','mid','child']) openssl('x509','-in',id+'.pem','-outform','DER','-out',id+'.der')
  openssl('pkcs12','-export','-out','signed.p12','-inkey','leaf.key','-in','leaf.pem','-passout','pass:test')
  for (const status of ['good','revoked']) {
    if (status==='revoked') openssl('ca','-config','ca.cnf','-revoke','leaf.pem')
    openssl('ca','-config','ca.cnf','-gencrl','-out','crl.pem')
    openssl('crl','-in','crl.pem','-outform','DER','-out',status+'.crl')
    openssl('ocsp','-index','index','-rsigner','root.pem','-rkey','root.key','-CA','root.pem',
      '-issuer','root.pem','-cert','leaf.pem','-ndays','1','-respout',status+'.ocsp','-resp_no_certs')
  }
  ;[ca,leaf,other]=['root','leaf','other'].map(id=>Certificate.fromBER(read(id+'.der')))
},30000)
afterAll(()=>rmSync(cwd,{recursive:true,force:true}))

const decode = (kind:string,bytes:Uint8Array<ArrayBuffer>) => kind==='crl'
  ? CertificateRevocationList.fromBER(bytes) : unwrapOCSP(OCSPResponse.fromBER(bytes))

describe('local signature evidence',()=>{
  it('only anchors chains in independent roots and checks signing validity',async()=>{
    expect((await assess(leaf,[leaf],[],undefined,[])).chain).toBe('unknown')
    expect((await assess(leaf,[ca],[],undefined,[])).chain).toBe('untrusted')
    expect((await assess(leaf,[],[],undefined,[ca])).chain).toBe('system')
    expect((await assess(leaf,[],[],undefined,[ca],+leaf.notAfter.value+1)).chain).toBe('invalid')
    expect((await assess(ca,[],[],undefined,[ca])).chain).toBe('self')
  })
  it('requires an authenticated path through each intermediate',async()=>{
    const child=Certificate.fromBER(read('child.der'))
    const mid=Certificate.fromBER(read('mid.der'))
    const chain=await assess(child,[mid],[],undefined,[ca])
    expect(chain.chain).toBe('system')
    expect(chain.members.map(m=>m.name)).toEqual(['child','mid'])
    expect((await assess(child,[mid],[],undefined,[])).chain).toBe('unknown')
    expect((await assess(child,[],[],undefined,[ca])).chain).toBe('unknown')
  })
  it('distinguishes a delegated OCSP responder from another certificate under the same issuer',async()=>{
    const check = (id:string)=>validateEvidence(decode('ocsp',read(id+'.ocsp')),leaf,ca,Date.now(),'embedded')
    expect((await check('delegate'))?.status).toBe('good')
    expect(await check('other')).toBeUndefined()
  })
  for (const kind of ['crl','ocsp']) it('authenticates current '+kind+' and rejects tampering and stale evidence',async()=>{
    for (const status of ['good','revoked']) {
      const bytes=read(status+'.'+kind)
      const proof=decode(kind,bytes)
      const now=Date.now()
      expect((await validateEvidence(proof,leaf,ca,now,'embedded'))?.status).toBe(status)
      expect(await validateEvidence(proof,leaf,ca,now+2*86400000,'embedded')).toBeUndefined()
      expect(await validateEvidence(proof,leaf,other,now,'embedded')).toBeUndefined()
      if (kind==='ocsp') expect(await validateEvidence(proof,other,ca,now,'embedded')).toBeUndefined()
      bytes[bytes.length-1]^=1
      expect(await validateEvidence(decode(kind,bytes),leaf,ca,now,'embedded')).toBeUndefined()
    }
  })
  it('requires an explicit action before contacting a listed endpoint and sends only an OCSP request', async()=>{
    const invoke=vi.fn().mockResolvedValue(Buffer.from(read('good.ocsp')).toString('base64'))
    vi.doMock('@tauri-apps/api/core',()=>({invoke}))
    try {
      const row=await member(leaf,ca,'leaf','test-only',[],true)
      expect(invoke).not.toHaveBeenCalled()
      expect(row.points.map(p=>p.kind).sort()).toEqual(['CRL','OCSP'])
      const point=row.points.find(p=>p.kind==='OCSP')!
      expect((await row.lookup(point))?.status).toBe('good')
      expect(invoke).toHaveBeenCalledWith('revocation_evidence',{url:'http://status.example.org/ocsp',ocsp:expect.any(String)})
      const request=OCSPRequest.fromBER(new Uint8Array(Buffer.from(invoke.mock.calls[0][1].ocsp,'base64')))
      expect(request.tbsRequest.requestList).toHaveLength(1)
      expect(request.tbsRequest.requestList[0].reqCert.serialNumber.isEqual(leaf.serialNumber)).toBe(true)
      expect(request.tbsRequest.requestorName).toBeUndefined()
      expect((await member(leaf,ca,'leaf','test-only',[],true)).finding?.source).toBe('cache')
      invoke.mockResolvedValue(Buffer.from(read('revoked.crl')).toString('base64'))
      expect((await row.lookup(row.points.find(p=>p.kind==='CRL')!))?.status).toBe('revoked')
      expect(invoke).toHaveBeenLastCalledWith('revocation_evidence',{url:'https://ca.example.org/test.crl',ocsp:null})
    } finally { vi.doUnmock('@tauri-apps/api/core') }
  })
  it('reads embedded PDF evidence and prioritizes a revocation over a good response',async()=>{
    const doc=await PDFDocument.create()
    doc.addPage()
    const stream=(name:string)=>doc.context.register(doc.context.flateStream(read(name)))
    doc.catalog.set(PDFName.of('DSS'),doc.context.obj({Certs:[stream('root.der')],CRLs:[stream('revoked.crl')],OCSPs:[stream('good.ocsp')]}))
    const bytes=await signPdf(await doc.save(),read('signed.p12'),'test')
    const result=await inspectSignatures(bytes,{cert:ca,name:'Test CA',fingerprint:''})
    expect(result).toMatchObject([{status:'intact',trust:{chain:'local',members:[{finding:{status:'revoked',source:'embedded'}}]}}])
  })
})
