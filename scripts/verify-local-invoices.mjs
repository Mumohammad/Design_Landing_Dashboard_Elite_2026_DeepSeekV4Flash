import { expect as baseExpect } from "@playwright/test"
import { randomInt, createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { verifyZatcaDisplay } from "./verify-local-zatca.mjs"
import {assertModuleTestTarget} from "./assert-module-test-target.mjs"
import {verifyInvoiceReferenceAndPages} from "./verify-invoice-reference-and-pages.mjs"

const expect = baseExpect.configure({ timeout: 20_000 })

// Called by the approved isolated staging MFA harness after authenticated enrollment.
export async function verifyInvoiceCrud(page, admin, tenantId, appUrl) {
  await assertModuleTestTarget(page,admin.supabaseUrl,appUrl)
  let stage = "customer fixture"
  try {
    const customer = await admin.from("customers").insert({
      tenant_id: tenantId, name_ar: "Invoice browser fixture", name_en: "Invoice browser fixture",
    }).select("id").single()
    if (customer.error) throw new Error("Invoice customer fixture failed")
    stage = "open invoice page"
    await page.goto(`${appUrl}/invoices`)
    await page.getByRole("button", { name: /New invoice|فاتورة جديدة/ }).click()
    const dialog = page.getByRole("dialog")
    stage = "fill invoice"
    await dialog.locator("#inv-party").selectOption(customer.data.id)
    await dialog.getByLabel(/Line description|وصف البند/).fill("Browser verified service")
    await dialog.getByLabel(/Unit price|سعر الوحدة/).fill("4.10")
    stage = "verify decimal preview"
    await expect(dialog.getByText("4.72", { exact: true })).toBeVisible()
    await page.screenshot({ path: "supabase/.temp/invoice-editor.png" })
    await dialog.getByRole("button", { name: /Save draft|حفظ المسودة/ }).click()
    await expect(dialog).toBeHidden()
    await page.screenshot({ path: "supabase/.temp/invoice-desktop.png", fullPage: true })
    const readInvoice = () => admin.from("invoices").select("id,invoice_number,total,status,updated_at,deleted_at")
      .eq("tenant_id", tenantId).eq("customer_id", customer.data.id).single()
    stage = "verify persisted create"
    const created = await readInvoice()
    if (created.error || Number(created.data.total) !== 4.72 || created.data.status !== "draft") {
      throw new Error("Invoice creation persistence mismatch")
    }
    const row = page.getByRole("row").filter({ hasText: "Invoice browser fixture" })
    stage = "edit draft"
    await row.getByRole("button", { name: /Invoice actions|إجراءات الفاتورة/ }).click()
    await page.getByRole("menuitem", { name: /^(Edit|تعديل)$/ }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByLabel(/Unit price|سعر الوحدة/).fill("10")
    await expect(dialog.getByText("11.50", { exact: true })).toBeVisible()
    await dialog.getByRole("button", { name: /Save draft|حفظ المسودة/ }).click()
    stage = "verify persisted edit"
    await expect.poll(async () => {
      const edited = await readInvoice()
      if (edited.error) return null
      return { id: edited.data.id, total: Number(edited.data.total), changed: edited.data.updated_at !== created.data.updated_at }
    }, { timeout: 60_000 }).toEqual({ id: created.data.id, total: 11.5, changed: true })
    stage = "edited draft confirmation closes"
    await expect(dialog).toBeHidden()

    stage = "mobile layout"
    await page.setViewportSize({ width: 375, height: 812 })
    await row.getByRole("button", { name: /Invoice actions|إجراءات الفاتورة/ }).click()
    await page.getByRole("menuitem", { name: /^(Edit|تعديل)$/ }).click()
    await expect(dialog).toBeVisible()
    await expect.poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(2)
    await page.screenshot({ path: "supabase/.temp/invoice-mobile.png" })
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    if (widths[0] > widths[1] + 2) throw new Error("Invoice mobile viewport overflows")
    await dialog.getByRole("button", { name: /^(Cancel|إلغاء)$/ }).click()
    await page.setViewportSize({ width: 1280, height: 900 })
    stage = "invoice print and PDF preview"
    const fixtureVat = `3${randomInt(1_000_000_000_000, 10_000_000_000_000)}3`
    const vat = await admin.from("tenants").update({ vat_number: fixtureVat }).eq("id", tenantId)
    if (vat.error) throw new Error("Print tenant fixture failed")
    await row.getByRole("button", { name: /Invoice actions|إجراءات الفاتورة/ }).click()
    await page.getByRole("menuitem", { name: /Print \/ Save PDF|طباعة \/ حفظ PDF/ }).click()
    await expect(dialog.getByRole("note")).toContainText(/current QR is internal|الرمز الحالي داخلي/)
    const endpoint = `**/api/invoices/${created.data.id}/pdf`
    const unavailable = route => route.fulfill({status:503,contentType:'application/json',body:'{"error":"Synthetic PDF unavailable"}'})
    await page.route(endpoint, unavailable)
    await dialog.getByRole('button',{name:/^Download PDF$|^تنزيل PDF$/}).click()
    await expect(dialog.getByRole('alert')).toContainText('Synthetic PDF unavailable')
    await page.unroute(endpoint, unavailable)
    await dialog.getByRole('button',{name:/^Preview PDF$|^معاينة PDF$/}).click()
    await expect(dialog.getByRole('img',{name:/Invoice page 1 of 1|صفحة الفاتورة 1 من 1/})).toBeVisible()
    await page.evaluate(() => {
      window.invoicePrintProbe = new Promise(resolve => {
        const createObjectURL = URL.createObjectURL
        const urls = new Map()
        URL.createObjectURL = blob => {
          const url = createObjectURL.call(URL, blob)
          urls.set(url, blob)
          return url
        }
        const finish = value => {
          document.removeEventListener('click', inspect)
          URL.createObjectURL = createObjectURL
          window.clearTimeout(timeout)
          resolve(value)
        }
        const inspect = event => {
          const link = event.target instanceof HTMLAnchorElement ? event.target : null
          const blob = link && urls.get(link.href)
          if (!blob || link.target !== '_blank') return
          event.preventDefault()
          void blob.arrayBuffer().then(async bytes => {
            const digest = await crypto.subtle.digest('SHA-256', bytes)
            finish(Array.from(new Uint8Array(digest), octet => octet.toString(16).padStart(2, '0')).join(''))
          }).catch(() => finish(null))
        }
        const timeout = window.setTimeout(() => finish(null), 15_000)
        document.addEventListener('click', inspect)
      })
    })
    await dialog.getByRole('button',{name:/^Open PDF to print$|^افتح PDF للطباعة$/}).click()
    const printHash = await page.evaluate(() => window.invoicePrintProbe)
    if (!printHash) throw Error('Invoice print did not open the generated PDF')
    const downloading = page.waitForEvent('download')
    await dialog.getByRole('button',{name:/^Download PDF$|^تنزيل PDF$/}).click()
    const download = await downloading
    if(!download.suggestedFilename().includes(created.data.invoice_number)) throw Error('Invoice filename not preserved')
    await download.saveAs('supabase/.temp/invoice-browser-print.pdf')
    const bytes=await readFile('supabase/.temp/invoice-browser-print.pdf')
    const task=getDocument({data:Uint8Array.from(bytes),isEvalSupported:false})
    const pdf=await task.promise
    if(pdf.numPages!==1) throw Error('Standard invoice PDF must fit one page')
    const documentPage=await pdf.getPage(1)
    const pageSize=documentPage.getViewport({scale:1})
    if(Math.abs(pageSize.width-612)>.1||Math.abs(pageSize.height-792)>.1) throw Error('Downloaded invoice does not use reference Letter geometry')
    const content=(await documentPage.getTextContent()).items.map(item=>item.str??'').join(' ')
    if(!content.includes('11.50')||!content.includes('Draft')||!content.includes('Internal QR')||/about:blank|https?:\/\//.test(content)) throw Error('PDF amount/status/disclosure or clean-output verification failed')
    await task.destroy()
    const generated=await admin.from('generated_documents').select('generated_data,file_url').eq('tenant_id',tenantId).eq('invoice_id',created.data.id).is('deleted_at',null).single()
    const hash=createHash('sha256').update(bytes).digest('hex')
    if (printHash !== hash) throw Error('Printed and downloaded invoice bytes differ')
    if(generated.error||generated.data.generated_data.file_format!=='pdf'||generated.data.generated_data.pdf_sha256!==hash||!generated.data.file_url) throw Error('Stored PDF evidence mismatch')
    if(generated.data.generated_data.layout_version!=='reference-letter-2') throw Error('Stored PDF uses an outdated invoice layout')
    if(new URL(admin.supabaseUrl).origin==='https://viowrovartosrkqukjxy.supabase.co'&&generated.data.generated_data.font_source!=='protected_reference') throw Error('Hosted invoice did not use the licensed reference fonts')
    const retained=await fetch(generated.data.file_url)
    if(!retained.ok||!retained.headers.get('content-type')?.includes('application/pdf')||createHash('sha256').update(Buffer.from(await retained.arrayBuffer())).digest('hex')!==hash) throw Error('Retained PDF differs from downloaded PDF')
    await expect(dialog).toBeHidden()
    stage = "ZATCA mock evidence display"
    await verifyZatcaDisplay(page, admin, tenantId, appUrl, created.data.id)
    stage = "delete draft"
    await row.getByRole("button", { name: /Invoice actions|إجراءات الفاتورة/ }).click()
    await page.getByRole("menuitem", { name: /^(Delete|حذف)$/ }).click()
    await dialog.getByRole("button", { name: /^(Delete draft|حذف المسودة)$/ }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole("row").filter({ hasText: "Invoice browser fixture" })).toHaveCount(0)
    const deleted = await readInvoice()
    if (deleted.error || !deleted.data.deleted_at) throw new Error("Invoice soft deletion persistence mismatch")
    const audit = await admin.from("audit_log").select("action")
      .eq("tenant_id", tenantId).eq("entity_id", created.data.id)
    if (audit.error || !["invoice_draft_created", "invoice_draft_updated", "invoice_draft_deleted"]
      .every((action) => audit.data.some((entry) => entry.action === action))) throw new Error("Invoice audit lifecycle incomplete")
    const { verifyInvoiceLifecycle } = await import("./verify-local-invoice-lifecycle.mjs")
    await verifyInvoiceLifecycle(page, admin, tenantId, appUrl)
    await verifyInvoiceReferenceAndPages(page,admin,tenantId,appUrl)
    console.log("PASS: invoice browser create → exact VAT → edit → mobile → PDF failure/retry → clean PDF download with preserved amounts/status/internal QR and identical private stored hash → soft delete → reload → audit")
  } catch (error) {
    console.error(JSON.stringify({ invoiceStage: stage }))
    await page.screenshot({ path: "supabase/.temp/invoice-crud-failure.png", fullPage: true })
    throw error
  }
}
