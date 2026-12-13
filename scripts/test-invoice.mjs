// Run after npm run build. A small synthetic invoice keeps this test fully offline.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { chromium, webkit } from 'playwright'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

prepareZXingModule({ overrides:{wasmBinary:await readFile(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm')))} })
async function readPayment(page) {
  const img = page.locator('.payment-code img')
  await img.waitFor({state:'attached'})
  const url = await img.getAttribute('src')
  const [code] = await readBarcodes(new Uint8Array(Buffer.from(url.split(',')[1],'base64')))
  assert.equal(code.ecLevel,'M')
  return code.text
}

const xml = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<i:CrossIndustryInvoice xmlns:i="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
 xmlns:a="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">
 <i:ExchangedDocumentContext><a:GuidelineSpecifiedDocumentContextParameter>
  <a:ID>urn:cen.eu:en16931:2017</a:ID>
 </a:GuidelineSpecifiedDocumentContextParameter></i:ExchangedDocumentContext>
 <i:ExchangedDocument><a:ID>RE-0123</a:ID><a:TypeCode>380</a:TypeCode>
  <a:IssueDateTime><a:DateTimeString format="102">20261020</a:DateTimeString></a:IssueDateTime>
 </i:ExchangedDocument>
 <i:SupplyChainTradeTransaction>
  <a:IncludedSupplyChainTradeLineItem>
   <a:SpecifiedTradeProduct><a:Name>Büromaterial</a:Name></a:SpecifiedTradeProduct>
   <a:SpecifiedLineTradeDelivery><a:BilledQuantity unitCode="H87">4.0000</a:BilledQuantity></a:SpecifiedLineTradeDelivery>
  </a:IncludedSupplyChainTradeLineItem>
  <a:ApplicableHeaderTradeAgreement>
   <a:SellerTradeParty><a:Name>Müller &amp; Sohn</a:Name></a:SellerTradeParty>
   <a:BuyerTradeParty><a:Name>Beispiel AG</a:Name></a:BuyerTradeParty>
  </a:ApplicableHeaderTradeAgreement>
  <a:ApplicableHeaderTradeSettlement>
   <a:InvoiceCurrencyCode>EUR</a:InvoiceCurrencyCode>
   <a:SpecifiedTradeSettlementHeaderMonetarySummation>
    <a:TaxBasisTotalAmount>1000.00</a:TaxBasisTotalAmount>
    <a:TaxTotalAmount currencyID="USD">203.00</a:TaxTotalAmount>
    <a:TaxTotalAmount currencyID="EUR">190.00</a:TaxTotalAmount>
    <a:GrandTotalAmount>1190.00</a:GrandTotalAmount>
    <a:DuePayableAmount>990.00</a:DuePayableAmount>
   </a:SpecifiedTradeSettlementHeaderMonetarySummation>
  </a:ApplicableHeaderTradeSettlement>
 </i:SupplyChainTradeTransaction>
</i:CrossIndustryInvoice>`)

async function fixture(files) {
  const doc = await PDFDocument.create()
  doc.addPage().drawText('RE-0123 Rechnung fuer Beispiel AG', { x: 60, y: 680, size: 20 })
  for (const [filename, data] of Object.entries(files)) await doc.attach(data, filename, { mimeType: 'text/xml' })
  return { name: 'Beispiel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}

async function assertNoAttachment(bytes) {
  const doc = await PDFDocument.load(bytes)
  assert.ok(!doc.catalog.has(PDFName.of('AF')))
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFRawStream) assert.notEqual(o.dict.get(PDFName.of('Type')), PDFName.of('EmbeddedFile'))
  }
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({locale:'de-DE', viewport: { width: 1280, height: 840 } })
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}))
    const errors = []
    page.on('pageerror', (error) => errors.push(error))
    await page.route('http://localhost/**', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html'
      return route.fulfill({ path: resolve('dist', file) })
    })
    const open = async (pdf) => {
      await page.goto('http://localhost/')
      await page.locator('input[type=file]').first().setInputFiles(pdf)
      await page.locator('.viewer .textLayer span').first().waitFor()
    }
    const download = async (trigger) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), trigger()])
      return readFile(await dl.path())
    }
    const click = (text) => page.getByText(text, { exact: true }).click()
    const submit = () => page.locator('.export-dialog button[type=submit]').click()
    const pdf = await fixture({ 'factur-x.xml': xml, 'extra.xml': Buffer.from('<other/>') })
    await open(pdf)
    const panel = page.locator('.invoice-panel')
    await panel.locator('summary').click()
    const displayed = (await panel.innerText()).replaceAll('\u00a0', ' ')
    for (const value of ['EN 16931', 'RE-0123', '20.10.2026', 'Müller & Sohn', 'Beispiel AG', '4 Stück', '190,00 EUR', '1.190,00 EUR', '990,00 EUR']) {
      assert.ok(displayed.includes(value), value)
    }
    assert.ok(!displayed.includes('203,00'))
    assert.ok((await download(() => click('XML sichern'))).equals(xml))
    await page.locator('.export-button').click()
    await page.getByText(/unverändert mit eingebetteter/).waitFor()
    assert.ok((await download(submit)).equals(pdf.buffer))
    await page.keyboard.press('ControlOrMeta+r')
    await page.keyboard.press('ControlOrMeta+s')
    await page.getByText(/keine Rechnungs-XML mehr/).waitFor()
    await assertNoAttachment(await download(submit))
    await page.keyboard.press('ControlOrMeta+z')
    await page.getByLabel('Bearbeiten', { exact: true }).click()
    await page.getByLabel('Bereich schwärzen').click()
    const r = await page.locator('.viewer .ann-layer').first().boundingBox()
    await page.mouse.move(r.x + 55, r.y + 180)
    await page.mouse.down()
    await page.mouse.move(r.x + 220, r.y + 230)
    await page.mouse.up()
    await page.locator('.redaction-note').waitFor()
    assert.equal(await panel.count(), 0)
    await page.locator('.export-button').click()
    await assertNoAttachment(await download(submit))
    await page.setViewportSize({ width: 390, height: 750 })
    await open(pdf)
    await click('Rechnungsdaten')
    await page.locator('dialog.invoice-panel[open]').waitFor()
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await open(await fixture({ 'factur-x.xml': Buffer.from('<!DOCTYPE invoice><invoice/>') }))
    await page.getByText(/konnte nicht gelesen werden/).waitFor()
    await open(await fixture({ 'factur-x.xml': xml, 'zweite.xml': xml }))
    await page.getByText(/Mehrere Rechnungsdateien/).waitFor()
    await open(await fixture({ 'extra.xml': Buffer.from('<other/>') }))
    assert.equal(await page.locator('.invoice-bar').count(), 0)
    await page.setViewportSize({ width: 1280, height: 840 })
    await page.goto('http://localhost/')
    const ubl = Buffer.from(`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
      <CustomizationID>urn:xrechnung</CustomizationID><ID>XR-7</ID><IssueDate>2026-10-12</IssueDate>
      <DocumentCurrencyCode>EUR</DocumentCurrencyCode><LegalMonetaryTotal><PayableAmount>249.90</PayableAmount></LegalMonetaryTotal>
    </Invoice>`)
    await page.locator('input[type=file]').first().setInputFiles({ name: 'XR.xml', mimeType: 'application/xml', buffer: ubl })
    await page.locator('.invoice-paper').waitFor()
    assert.match(await page.locator('.invoice-paper').innerText(), /249,90/)
    await page.getByRole('button', { name: 'Rechnungsdaten', exact: true }).click()
    await panel.waitFor()
    assert.match(await panel.innerText(), /XRechnung/)
    assert.match(await panel.innerText(), /249,90/)
    assert.ok((await download(() => click('XML sichern'))).equals(ubl))
    await page.getByLabel('Rechnungsdaten schließen').click()
    await page.getByRole('button', { name: 'Rechnungsdaten', exact: true }).click()
    await panel.waitFor()
    const transfer = xml.toString().replace('<a:InvoiceCurrencyCode>',`<a:SpecifiedTradeSettlementPaymentMeans>
      <a:TypeCode>58</a:TypeCode><a:PayeePartyCreditorFinancialAccount>
      <a:IBANID>DE36000000000000000000</a:IBANID></a:PayeePartyCreditorFinancialAccount>
      </a:SpecifiedTradeSettlementPaymentMeans><a:InvoiceCurrencyCode>`)
    await page.goto('http://localhost/')
    const show = async content=>page.locator('input[type=file]').first().setInputFiles({name:'Payment.xml',mimeType:'application/xml',buffer:Buffer.from(content)})
    await show(transfer)
    assert.equal(await readPayment(page),'BCD\n002\n1\nSCT\n\nMüller & Sohn\nDE36000000000000000000\nEUR990.00\n\n\nRE-0123')
    await page.goto('http://localhost/')
    await show(transfer.replace('>58<','>59<'))
    await page.locator('.invoice-paper').waitFor()
    assert.equal(await page.locator('.payment-code').count(),0)
    await page.goto('http://localhost/')
    await show(await readFile('Beispieldaten/18b SEPA-Testrechnung – nicht bezahlen.xml'))
    assert.equal(await readPayment(page),'BCD\n002\n1\nSCT\n\nTestrechnung – nicht bezahlen\nDE36000000000000000000\nEUR0.01\n\n\nTEST - NICHT BEZAHLEN')
    const modal=page.getByRole('dialog',{name:'Zahlungsdaten'})
    const target=page.locator('.payment-target button')
    await target.scrollIntoViewIfNeeded()
    await page.waitForFunction(()=>document.querySelector('.payment-target .detected'))
    assert.ok(await target.evaluate(el=>parseFloat(getComputedStyle(el,'::after').top)>0))
    await page.getByRole('button',{name:'Zahlungsdaten anzeigen und kopieren'}).click()
    for (const [label,value] of [['Empfänger','Testrechnung – nicht bezahlen'],['IBAN','DE36000000000000000000'],['Betrag','0,01'],['Verwendungszweck','TEST - NICHT BEZAHLEN']]) {
      await modal.getByRole('button',{name:label+' kopieren',exact:true}).click()
      await page.waitForFunction(text=>window.copied===text,value)
    }
    assert.equal(await modal.locator('footer').count(),0)
    await page.keyboard.press('Escape')
    await modal.waitFor({state:'hidden'})

    // Simulate the native association. No payment URL leaves the test page.
    await page.addInitScript(()=>{
      window.handoffs=[]
      window.lookups=[]
      window.waves=0
      document.addEventListener('animationstart',e=>{
        if(e.animationName==='code-wave' && e.target.matches('.payment-target button')) window.waves++
      })
      window.__TAURI_INTERNALS__={
        metadata:{currentWindow:{label:'main'}},
        transformCallback:()=>1,
        invoke:async(name,args)=>{
          switch(name) {
            case 'quick_preview': return false
            case 'plugin:event|listen': return 1
            case 'take_opened_files':
            case 'recent_items': return []
            case 'payto_handler': window.lookups.push(args); return window.handler ?? null
            case 'open_payto':
              window.handoffs.push(args)
              if(window.fail) throw new Error('test')
              return
            default: throw new Error('Unexpected native call '+name)
          }
        }
      }
    })
    await page.goto('http://localhost/')
    await show(await readFile('Beispieldaten/18b SEPA-Testrechnung – nicht bezahlen.xml'))
    await target.scrollIntoViewIfNeeded()
    assert.equal(await page.evaluate(()=>window.lookups.length),0)
    await target.click()
    await page.waitForFunction(()=>window.lookups.length===1)
    assert.equal(await modal.locator('footer').count(),0)
    await page.keyboard.press('Escape')
    await modal.waitFor({state:'hidden'})
    await page.evaluate(()=>{window.handler=['test-id','Testbank']; window.fail=true})
    await target.click()
    const launch=modal.getByRole('button',{name:'In „Testbank“ öffnen'})
    await launch.waitFor()
    assert.equal(await page.evaluate(()=>window.handoffs.length),0)
    assert.ok(await page.evaluate(()=>window.lookups.every(args=>!Object.keys(args ?? {}).length)))
    await launch.click()
    await modal.getByRole('alert').waitFor()
    await modal.getByLabel('IBAN kopieren').click()
    await page.waitForFunction(()=>window.copied==='DE36000000000000000000')
    await page.keyboard.press('Escape')
    await modal.waitFor({state:'hidden'})
    await page.evaluate(()=>{window.fail=false})
    await target.click()
    await launch.click()
    await modal.waitFor({state:'hidden'})
    const handoffs=await page.evaluate(()=>window.handoffs)
    assert.equal(handoffs.length,2)
    assert.deepEqual(handoffs[1].handler,['test-id','Testbank'])
    const uri = new URL(handoffs[1].url)
    assert.equal(uri.protocol,'payto:')
    assert.equal(uri.host,'iban')
    assert.equal(uri.searchParams.get('receiver-name'),'Testrechnung – nicht bezahlen')
    assert.equal(uri.pathname,'/DE36000000000000000000')
    assert.equal(uri.searchParams.get('amount'),'EUR:0.01')
    assert.equal(uri.searchParams.get('message'),'TEST - NICHT BEZAHLEN')
    assert.equal(await page.evaluate(()=>window.waves),0)
    await page.locator('.invoice-paper').waitFor()
    assert.deepEqual(errors, [])
    console.log(engine.name(), '– invoice detection, XML, original, edited and redacted copies passed')
  } finally {
    await browser.close()
  }
}
