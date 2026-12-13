import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

for (const engine of [chromium,webkit]) {
  const browser = await engine.launch()
  try {
    for (const [locale,expected] of [['de-AT','de'],['en-US','en'],['fr-FR','en']]) {
      const page = await browser.newPage({locale,colorScheme:'dark',viewport:{width:1150,height:800}})
      const errors = []
      page.on('pageerror', e=>errors.push(e.message))
      page.setDefaultTimeout(7500)
      await page.route('http://localhost/**',r=>r.fulfill({path:resolve('dist',new URL(r.request().url()).pathname.slice(1)||'index.html')}))
      await page.goto('http://localhost/')
      const button = name=>page.getByRole('button',{name,exact:true})
      const settings = page.locator('dialog.settings')
      const select = settings.locator('#panel-general select')
      const verify = async (lang,theme) => {
        await page.waitForFunction(([lang,theme])=>document.documentElement.lang===lang &&
          getComputedStyle(document.documentElement).colorScheme===theme,[lang,theme])
        await button(lang==='en'?'Blank document':'Leeres Dokument').waitFor()
      }
      await verify(expected,'dark')
      assert.equal(await page.title(),'Lupia')
      await page.getByRole('heading',{name:'Lupia',exact:true}).waitFor()
      await page.emulateMedia({colorScheme:'light'})
      await verify(expected,'light')
      if (locale==='fr-FR') {
        await button('Settings').click()
        await settings.getByText('Lupia',{exact:true}).waitFor()
        assert.equal(await select.inputValue(),'system')
        await settings.getByRole('radio',{name:'Dark'}).check()
        await button('Cancel').click()
        await verify('en','light')
        await button('Settings').click()
        for (const [tab,label] of [['Shortcuts','Recognize text'],['Print','Document margins'],['Info','Privacy'],['General','History and recovery']]) {
          await settings.getByRole('tab',{name:tab,exact:true}).click()
          await settings.getByText(label,{exact:false}).first().waitFor()
        }
        await select.selectOption('de')
        await settings.getByRole('radio',{name:'Dark'}).check()
        await button('Save').click()
        await page.reload()
        await verify('de','dark')
        await button('Einstellungen').click()
        await settings.getByRole('radio',{name:'Hell'}).check()
        await select.selectOption('system')
        await button('Sichern').click()
        await page.emulateMedia({colorScheme:'dark'})
        await verify('en','light')
        await button('Blank document').click()
        await page.locator('.viewer-page').first().waitFor()
        await page.waitForFunction(()=>document.title.endsWith(' – Lupia'))
        await page.keyboard.press('Control+Shift+p')
        const input = page.getByRole('combobox',{name:'Find command'})
        await input.fill('highlight')
        await page.getByRole('option',{name:/Highlight/}).first().waitFor()
        await input.fill('Settings')
        await page.getByRole('option',{name:/Settings/}).first().click()
        await select.selectOption('de')
        await settings.getByRole('radio',{name:'System'}).check()
        await button('Save').click()
        await page.waitForFunction(()=>document.documentElement.lang==='de'&&document.documentElement.dataset.theme==='dark')
        await settings.waitFor({state:'detached'})
        assert.equal(await page.locator('.viewer-page').count(),1)
        await page.keyboard.press('Control+Shift+p')
        await page.getByRole('combobox',{name:'Befehl suchen'}).waitFor()
      }
      assert.deepEqual(errors,[])
      console.log(engine.name(),locale,'language and appearance passed')
      await page.close()
    }
  } finally { await browser.close() }
}
