import {continueVerificationRoute,forwardVerificationRoute,verificationFetch} from './lib/verification-access.mjs'
import { expect as baseExpect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const expect=baseExpect.configure({timeout:30_000})
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const minor=value=>{const text=String(value);if(!/^\d+(?:\.\d{1,2})?$/.test(text))throw Error('Exact synthetic amount unavailable');const[a,b='']=text.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'))}

/** Pure guard, also tested without browser/database credentials. */
export async function assertAccountingMasterTestTarget(databaseUrl,appUrl,expectedCommit,fetcher=(input,options)=>verificationFetch(input,options,appUrl)){
 const database=new URL(databaseUrl),target=new URL(appUrl)
 if(database.origin!=='https://viowrovartosrkqukjxy.supabase.co'||database.pathname!=='/'||database.username||database.password||database.search||database.hash||target.protocol!=='https:'||!/^elite-dashboard-[a-z0-9]+-elitesaasc-5643\.vercel\.app$/.test(target.hostname)||target.port||target.pathname!=='/'||target.username||target.password||target.search||target.hash||!/^[0-9a-f]{40}$/.test(expectedCommit??''))throw Error('Exact isolated master acceptance target required')
 const response=await fetcher(target.origin+'/api/health',{redirect:'manual',signal:AbortSignal.timeout(20_000)})
 if(response.status!==200)throw Error('Healthy exact-commit staging isolation required')
 let health;try{health=await response.json()}catch{throw Error('Valid staging health JSON required')}
 const landing=await fetcher(target.origin+'/landing',{redirect:'manual',signal:AbortSignal.timeout(20_000)}),policy=landing.headers.get('content-security-policy')??''
 const connect=(policy.split(';').map(value=>value.trim()).find(value=>value.startsWith('connect-src '))??'').split(/\s+/).slice(1)
 if(!response.ok||health.version!==expectedCommit||health.status!=='healthy'||landing.status!==200||!connect.includes(database.origin)||policy.includes('wwfnsbilmyxeawgzicmv')||connect.includes('*')||connect.includes('https://*.supabase.co'))throw Error('Healthy exact-commit staging isolation required')
}

/** A dedicated, pristine synthetic owner/tenant is supplied by the guarded MFA orchestrator. */
export async function verifyAccountingMasters(page,admin,tenantId,appUrl){
 await assertAccountingMasterTestTarget(admin.supabaseUrl,appUrl,process.env.VERIFY_COMMIT_SHA)
 if(!uuid.test(tenantId??''))throw Error('Owned synthetic master tenant required')
 for(const table of ['customers','suppliers','journal_entries']){const result=await admin.from(table).select('id',{count:'exact',head:true}).eq('tenant_id',tenantId);if(result.error||result.count!==0)throw Error('Dedicated fresh accounting-master tenant required')}
 const tag=randomUUID().slice(0,4).toUpperCase(),needle='Master '+tag+', 50%_',viewport=page.viewportSize(),locale=await page.locator('html').getAttribute('lang')
 const routes=[],tabs=[];let stage='master fixtures'
 const read=async(table,where,columns='*')=>{let query=admin.from(table).select(columns).eq('tenant_id',tenantId);for(const[key,value]of Object.entries(where))query=query.eq(key,value);const result=await query.single();if(result.error)throw Error('Owned master read failed: '+table);return result.data}
 const count=async(table,where={})=>{let query=admin.from(table).select('id',{count:'exact',head:true}).eq('tenant_id',tenantId);for(const[key,value]of Object.entries(where))query=query.eq(key,value);const result=await query;if(result.error||result.count===null)throw Error('Owned master count failed');return result.count}
 const seed=async(table,rows)=>{const saved=[];for(let n=0;n<rows.length;n+=100){const batch=rows.slice(n,n+100),result=await admin.from(table).insert(batch).select('id');if(result.error||result.data?.length!==batch.length)throw Error('Synthetic master seed failed');saved.push(...result.data.map(row=>row.id))}return saved}
 const go=async(tab,lang='en',target=page)=>{
  await target.goto(appUrl+'/accounting?lang='+lang,{waitUntil:'domcontentloaded'})
  await expect(target.locator('html')).toHaveAttribute('lang',lang)
  const trigger=target.getByRole('tab',{name:tab,exact:true})
  const tabKey=tab==='Customers'||tab==='العملاء'?'customers':tab==='Suppliers'||tab==='الموردون'?'suppliers':'accounts'
  const master=target.getByTestId(tabKey+'-master')
  const serverNavigation = url => url.origin===appUrl && url.pathname==='/accounting' && url.searchParams.get('tab')===tabKey
  const blockServerNavigation = route => route.abort('failed')
  // Switching an already loaded workspace tab must work without an RSC navigation.
  await target.route(serverNavigation,blockServerNavigation)
  try {
   await trigger.click()
   await expect(trigger).toHaveAttribute('aria-selected','true')
   await expect(target).toHaveURL(url=>url.searchParams.get('tab')===tabKey)
   await expect(target.locator('html')).toHaveAttribute('lang',lang)
  } finally { await target.unroute(serverNavigation,blockServerNavigation) }
  await expect(master).toBeVisible()
  return master
 }
 const search=master=>master.getByRole('textbox',{name:/^(Search code, name, phone or email|Search account code or name|ابحث بالرمز أو الاسم أو الهاتف أو البريد|ابحث برمز الحساب أو الاسم)$/,exact:true})
 const row=(master,text)=>master.locator('tbody tr').filter({hasText:text})
 const save=dialog=>dialog.getByRole('button',{name:/^(Save|حفظ)$/,exact:true}).click()
 const downloadCsv=async(master)=>{const waiting=page.waitForEvent('download');await master.getByRole('button',{name:'Export CSV',exact:true}).click();const download=await waiting,stream=await download.createReadStream();if(!stream)throw Error('Master export stream unavailable');const chunks=[];for await(const chunk of stream)chunks.push(Buffer.from(chunk));return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,'')}
 const loss=async(marker)=>{let lost=false,failed=false;const ids=[];const pattern='**/accounting*';const handler=async route=>{const request=route.request(),body=request.postData()??'';if(request.method()!=='POST'||!request.headers()['next-action']||!body.includes(marker))return continueVerificationRoute(route);const id=/request_id[\\"\s:]{1,12}([0-9a-f-]{36})/i.exec(body)?.[1];ids.push(id);if(lost)return continueVerificationRoute(route);lost=true;try{const response=await forwardVerificationRoute(route,{timeout:60_000});if(!response.ok())failed=true;await route.abort('failed')}catch{failed=true;await route.abort('failed').catch(()=>{})}};routes.push([pattern,handler]);await page.route(pattern,handler);return{assert:()=>{expect(lost).toBe(true);expect(failed).toBe(false);expect(ids.length).toBe(2);expect(ids[0]).toMatch(uuid);expect(ids[1]).toBe(ids[0])},close:()=>page.unroute(pattern,handler)}}
 try{
  const customerIds=await seed('customers',Array.from({length:1201},(_,index)=>({tenant_id:tenantId,customer_code:'M'+tag+String(index).padStart(4,'0'),name_ar:'عميل اختبار '+index,name_en:index===1200?needle:'Master fixture '+tag+' '+index,credit_limit:'12.34',is_active:index!==1200,tax_number:index===0?'300000000000003':null})))
  const accountIds=await seed('chart_of_accounts',Array.from({length:60},(_,index)=>({tenant_id:tenantId,account_code:String(870000+index),name_ar:'أصل اختبار '+index,name_en:'Master asset '+tag+' '+index,account_type:'asset',normal_balance:'debit'})))
  stage='complete master pages, literal search, global metrics and truthful retry'
  let master=await go('Customers'),metrics=master.getByTestId('module-kpi-value')
  await expect(master.locator('tbody tr')).toHaveCount(25);await expect(metrics.nth(0)).toHaveText('1201');await expect(metrics.nth(1)).toHaveText('1200');await expect(metrics.nth(2)).toHaveText('1');await expect(metrics.nth(3)).toHaveText('12.34')
  await master.getByRole('button',{name:'Next page',exact:true}).click();await expect(master).toContainText('Page 2 of 49')
  await search(master).fill(needle);await expect(master.locator('tbody tr')).toHaveCount(1);await expect(metrics.nth(0)).toHaveText('1201')
  const pattern='**/rest/v1/rpc/read_my_accounting_master_page';let intercepted=0
  const unavailable=async route=>{if(route.request().postDataJSON()?.p_kind!=='customers')return continueVerificationRoute(route);intercepted++;await route.fulfill({status:503,contentType:'application/json',body:'{"message":"Synthetic master unavailable"}'})}
  const unavailableSearch='unavailable-'+tag
  routes.push([pattern,unavailable]);await page.route(pattern,unavailable);await search(master).fill(unavailableSearch)
  const error=master.getByRole('alert').filter({hasText:'Could not load records and their totals'})
  await expect(error).toBeVisible();expect(intercepted).toBeGreaterThan(0);await expect(master.getByTestId('module-empty-state')).toHaveCount(0);await expect(metrics.nth(0)).toHaveText('—')
  await page.unroute(pattern,unavailable)
  const [recovered]=await Promise.all([
   page.waitForResponse(response=>{
    const request=response.request()
    if(request.method()!=='POST'||new URL(request.url()).pathname!=='/rest/v1/rpc/read_my_accounting_master_page')return false
    const payload=request.postDataJSON()
    return payload?.p_kind==='customers'&&payload?.p_search===unavailableSearch
   }),
   error.getByRole('button',{name:'Retry',exact:true}).click(),
  ])
  expect(recovered.ok()).toBe(true)
  await expect(error).toHaveCount(0);await expect(master.getByTestId('module-empty-state')).toBeVisible();await search(master).fill(needle);await expect(master.locator('tbody tr')).toHaveCount(1)
  stage='complete and filtered CSV; explicit byte-limit failure'
  await search(master).fill('');await expect(master.locator('tbody tr')).toHaveCount(25)
  let csv=await downloadCsv(master);expect(csv.trim().split(/\r?\n/)).toHaveLength(1202);expect(csv).toContain('50%_')
  await search(master).fill(needle);await expect(master.locator('tbody tr')).toHaveCount(1);csv=await downloadCsv(master);expect(csv.trim().split(/\r?\n/)).toHaveLength(2)
  for(let n=0;n<300;n+=100)if((await admin.from('customers').update({address:'X'.repeat(2000)}).eq('tenant_id',tenantId).in('id',customerIds.slice(n,n+100))).error)throw Error('Owned export-size fixture failed')
  await search(master).fill('');await expect(master.locator('tbody tr')).toHaveCount(25);let downloads=0;const downloaded=()=>downloads++;page.on('download',downloaded)
  await master.getByRole('button',{name:'Export CSV',exact:true}).click();await expect(master.getByRole('alert').filter({hasText:/export|large|narrow/i})).toBeVisible();page.off('download',downloaded);expect(downloads).toBe(0)
  for(let n=0;n<300;n+=100)if((await admin.from('customers').update({address:null}).eq('tenant_id',tenantId).in('id',customerIds.slice(n,n+100))).error)throw Error('Owned export-size fixture restore failed')
  stage='customer and supplier real CRUD, reviewed stale denial, response-loss replay'
  for(const[kind,tab,label]of [['customers','Customers','customer'],['suppliers','Suppliers','supplier']]){
   stage='open '+label+' master for CRUD'
   master=await go(tab);const code=(kind==='customers'?'C':'S')+tag+'UI',english='UI '+label+' '+tag
   stage='create '+label+' and verify save replay'
   await master.getByRole('button',{name:'Add '+label,exact:true}).click();let dialog=page.getByRole('dialog',{name:'Add '+label,exact:true})
   await dialog.locator('#party-code').fill(code);await dialog.locator('#party-ar').fill('سجل اختبار '+label);await dialog.locator('#party-en').fill(english);await dialog.locator('#party-limit').fill('77.77')
   let transport;if(kind==='customers'){transport=await loss(english);await save(dialog);await expect(dialog.getByRole('alert')).toContainText('Retry with unchanged details');expect(await count(kind,{[kind==='customers'?'customer_code':'supplier_code']:code})).toBe(1)}
   await save(dialog);await expect(dialog).toBeHidden();if(transport){transport.assert();await transport.close()}
   const record=await read(kind,{[kind==='customers'?'customer_code':'supplier_code']:code});expect(minor(record.credit_limit)).toBe(7777n)
   await search(master).fill(code);await expect(row(master,code)).toHaveCount(1);await expect(row(master,code).getByTestId('party-primary-name')).toHaveText(english)
   stage='review and edit '+label
   let stale;if(kind==='customers'){stage='open customer master in a second tab for stale review';stale=await page.context().newPage();tabs.push(stale);const other=await go(tab,'en',stale);await search(other).fill(code);await row(other,code).getByRole('button',{name:'Edit',exact:true}).click();stage='edit customer and reject stale review'}
   await row(master,code).getByRole('button',{name:'Edit',exact:true}).click();dialog=page.getByRole('dialog',{name:'Edit '+label,exact:true});await dialog.locator('#party-en').fill(english+' edited');await save(dialog);await expect(dialog).toBeHidden();expect((await read(kind,{id:record.id})).name_en).toBe(english+' edited')
   if(stale){const review=stale.getByRole('dialog');await review.locator('#party-en').fill('Stale change '+tag);await save(review);await expect(review.getByRole('alert')).toBeVisible();expect((await read(kind,{id:record.id})).name_en).toBe(english+' edited');await stale.close()}
   stage='deactivate and reactivate '+label
   await row(master,code).getByRole('button',{name:'Deactivate',exact:true}).click();await expect(row(master,code).getByRole('button',{name:'Activate',exact:true})).toBeVisible();expect((await read(kind,{id:record.id})).is_active).toBe(false)
   await row(master,code).getByRole('button',{name:'Activate',exact:true}).click();await expect(row(master,code).getByRole('button',{name:'Deactivate',exact:true})).toBeVisible();expect((await read(kind,{id:record.id})).is_active).toBe(true)
   stage='archive '+label+' and verify audit'
   await row(master,code).getByRole('button',{name:'Archive',exact:true}).click();dialog=page.getByRole('dialog',{name:'Archive record',exact:true});await dialog.getByRole('button',{name:'Archive',exact:true}).click();await expect(dialog).toBeHidden();await expect(master.getByTestId('module-empty-state')).toBeVisible();expect((await read(kind,{id:record.id})).deleted_at).toBeTruthy()
   const audit=await admin.from('audit_log').select('id').eq('tenant_id',tenantId).eq('entity_id',record.id);if(audit.error||audit.data.length!==5)throw Error('Master CRUD audit was missing or duplicated')
  }
  stage='account create/edit, complete parents and joined labels, cycle exclusion'
  master=await go('Accounts');await expect(master.getByTestId('module-kpi-value').nth(0)).toHaveText('88');await master.getByRole('button',{name:'Add account',exact:true}).click();let dialog=page.getByRole('dialog',{name:'Add account',exact:true})
  await dialog.locator('#coa-code').fill('886001');await dialog.locator('#coa-ar').fill('حساب واجهة اختبار');await dialog.locator('#coa-en').fill('UI chart '+tag)
  let picker=dialog.getByTestId('coa-parent-picker');await picker.getByRole('searchbox').fill('870059');await expect(picker.getByRole('option',{name:/870059/})).toHaveAttribute('value',accountIds[59]);await picker.getByRole('combobox').selectOption(accountIds[59])
  const chartTransport=await loss('UI chart '+tag);await save(dialog);await expect(dialog.getByRole('alert')).toContainText('Retry with unchanged details');await save(dialog);await expect(dialog).toBeHidden();chartTransport.assert();await chartTransport.close()
  let chart=await read('chart_of_accounts',{account_code:'886001'});expect(chart.parent_id).toBe(accountIds[59]);await search(master).fill('886001');await expect(row(master,'886001')).toContainText('870059')
  const staleChart=await page.context().newPage();tabs.push(staleChart);const staleMaster=await go('Accounts','en',staleChart);await search(staleMaster).fill('886001');await row(staleMaster,'886001').getByRole('button',{name:'Edit',exact:true}).click()
  await row(master,'886001').getByRole('button',{name:'Edit',exact:true}).click();dialog=page.getByRole('dialog',{name:'Edit account',exact:true});await dialog.locator('#coa-en').fill('UI chart edited '+tag);await save(dialog);await expect(dialog).toBeHidden();expect((await read('chart_of_accounts',{id:chart.id})).name_en).toBe('UI chart edited '+tag)
  const staleChartDialog=staleChart.getByRole('dialog');await staleChartDialog.locator('#coa-en').fill('Stale chart '+tag);await save(staleChartDialog);await expect(staleChartDialog.getByRole('alert')).toBeVisible();expect((await read('chart_of_accounts',{id:chart.id})).name_en).toBe('UI chart edited '+tag);await staleChart.close()
  await search(master).fill('870059');await row(master,'870059').getByRole('button',{name:'Edit',exact:true}).click();dialog=page.getByRole('dialog',{name:'Edit account',exact:true});picker=dialog.getByTestId('coa-parent-picker');await picker.getByRole('searchbox').fill('886001');await expect(picker).toContainText('0 records');await expect(picker.locator('option[value="'+chart.id+'"]')).toHaveCount(0);await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  stage='canonical controls, safe labels and default replay preserve configuration'
  const canonical=await read('chart_of_accounts',{account_code:'1000'});await search(master).fill('1000');await expect(row(master,'1000').getByRole('button',{name:'Archive',exact:true})).toBeDisabled();await row(master,'1000').getByRole('button',{name:'Edit',exact:true}).click();dialog=page.getByRole('dialog',{name:'Edit account',exact:true})
  await expect(dialog.locator('#coa-code')).toBeDisabled();await expect(dialog.locator('#coa-type')).toBeDisabled();await expect(dialog.locator('#coa-parent')).toBeDisabled();await dialog.locator('#coa-en').fill('Reviewed cash '+tag);await save(dialog);await expect(dialog).toBeHidden()
  if((await admin.from('expense_category_mappings').update({coa_account_code:'5100',vat_recoverability:'non_recoverable'}).eq('tenant_id',tenantId).eq('expense_type','other')).error)throw Error('Owned default preference fixture failed')
  const mappingSnapshot=await admin.from('expense_category_mappings').select('expense_type,coa_account_code,vat_recoverability').eq('tenant_id',tenantId).order('expense_type');if(mappingSnapshot.error)throw Error('Owned mapping snapshot unavailable')
  const beforeDefaults=await count('chart_of_accounts'),defaultsLoss=await loss('request_id');await master.getByRole('button',{name:'Defaults',exact:true}).click();await expect(master.getByRole('alert').filter({hasText:/Unable to confirm|Retry the same action/})).toBeVisible();await master.getByRole('button',{name:'Defaults',exact:true}).click();await expect(master.getByRole('status').filter({hasText:'Default chart of accounts loaded.'})).toBeVisible();defaultsLoss.assert();await defaultsLoss.close();expect(await count('chart_of_accounts')).toBe(beforeDefaults)
  const mappingsAfter=await admin.from('expense_category_mappings').select('expense_type,coa_account_code,vat_recoverability').eq('tenant_id',tenantId).order('expense_type');if(mappingsAfter.error)throw Error('Owned mappings after defaults unavailable');expect(mappingsAfter.data).toEqual(mappingSnapshot.data)
  const unchanged=await read('chart_of_accounts',{id:canonical.id});expect(unchanged.name_en).toBe('Reviewed cash '+tag);for(const key of ['account_code','account_type','normal_balance','is_contra','parent_id'])expect(unchanged[key]).toBe(canonical[key])
  stage='partial CSV imports refresh accepted rows and retain all errors'
  await master.getByRole('button',{name:'Import CSV',exact:true}).click();dialog=page.getByRole('dialog',{name:'Import chart of accounts (CSV)',exact:true});await dialog.locator('#coa-csv').fill('account_code,name_ar,name_en,account_type,normal_balance,parent_code,is_contra,is_active,description\n886002,حساب مستورد,Imported '+tag+',asset,debit,,false,true,\nbad,خطأ,Invalid,asset,debit,,false,true,');await dialog.getByRole('button',{name:'Import',exact:true}).click();await expect(dialog.getByTestId('chart-import-result')).toContainText('Imported: 1');await expect(dialog.getByTestId('chart-import-result')).toContainText('Errors: 1');await dialog.locator('button:not([data-slot="dialog-close"])').filter({hasText:/^Close$/}).click();await search(master).fill('886002');await expect(row(master,'886002')).toHaveCount(1)
  stage='Arabic partial import keeps every row and code with translated guidance'
  master=await go('دليل الحسابات','ar');await master.getByRole('button',{name:'استيراد CSV',exact:true}).click();dialog=page.getByRole('dialog',{name:'استيراد دليل الحسابات (CSV)',exact:true});await dialog.locator('#coa-csv').fill('account_code,name_ar,name_en,account_type,normal_balance\nbad,خطأ,Invalid,asset,debit');await dialog.getByRole('button',{name:'استيراد',exact:true}).click();const arabicImport=dialog.getByTestId('chart-import-result');await expect(arabicImport).toContainText('أخطاء: 1');await expect(arabicImport.locator('li')).toHaveCount(1);await expect(arabicImport.locator('li')).toContainText('الصف 2 (COA001)');await expect(arabicImport.locator('li')).toContainText('أدخل رمزاً محاسبياً صالحاً.');await expect(arabicImport).not.toContainText('Row ');await expect(arabicImport).not.toContainText('invalid account code');await dialog.locator('button:not([data-slot="dialog-close"])').filter({hasText:/^إغلاق$/}).click();master=await go('Accounts');
  stage='opening balances with paged choices, exact posting and unchanged-intent replay'
  await search(master).fill('870058');await expect(row(master,'870058').getByRole('button',{name:'Archive',exact:true})).toBeEnabled();await master.getByRole('button',{name:'Opening balances',exact:true}).click();dialog=page.getByRole('dialog',{name:'Opening balances',exact:true});await dialog.getByRole('button',{name:/Add line/}).click();const choices=dialog.getByTestId(/^ob-account-.*-picker$/)
  for(const[index,code]of [[0,'870058'],[1,'3000']]){const choice=choices.nth(index);await choice.getByRole('searchbox').fill(code);const account=await read('chart_of_accounts',{account_code:code});await expect(choice.locator('option[value="'+account.id+'"]')).toHaveCount(1);await choice.getByRole('combobox').selectOption(account.id)}
  await dialog.getByRole('spinbutton',{name:'Debit 1',exact:true}).fill('10.25');await dialog.getByRole('spinbutton',{name:'Credit 2',exact:true}).fill('10.25');const openingLoss=await loss(accountIds[58]);await dialog.getByRole('button',{name:'Post balances',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Retry with unchanged balances');expect(await count('journal_entries',{entry_type:'opening'})).toBe(1);await dialog.getByRole('button',{name:'Post balances',exact:true}).click();await expect(dialog).toBeHidden();openingLoss.assert();await openingLoss.close();expect(await count('journal_entries',{entry_type:'opening'})).toBe(1)
  const entry=await read('journal_entries',{entry_type:'opening'}),lines=await admin.from('journal_entry_lines').select('debit_amount,credit_amount').eq('tenant_id',tenantId).eq('journal_entry_id',entry.id);if(lines.error)throw Error('Opening evidence unavailable');expect(lines.data.reduce((n,line)=>n+minor(line.debit_amount),0n)).toBe(1025n);expect(lines.data.reduce((n,line)=>n+minor(line.credit_amount),0n)).toBe(1025n)
  await search(master).fill('870058');await expect(row(master,'870058').getByRole('button',{name:'Archive',exact:true})).toBeDisabled();await row(master,'870058').getByRole('button',{name:'Deactivate',exact:true}).click();await expect(master.getByRole('alert')).toBeVisible();expect((await read('chart_of_accounts',{id:accountIds[58]})).is_active).toBe(true)
  stage='unreferenced account archive and responsive bilingual screens'
  await search(master).fill('886002');await row(master,'886002').getByRole('button',{name:'Archive',exact:true}).click();dialog=page.getByRole('dialog',{name:'Archive account',exact:true});await dialog.getByRole('button',{name:'Archive',exact:true}).click();await expect(dialog).toBeHidden();await expect(master.getByTestId('module-empty-state')).toBeVisible();expect((await read('chart_of_accounts',{account_code:'886002'})).deleted_at).toBeTruthy()
  await page.screenshot({path:'supabase/.temp/accounting-masters-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});master=await go('العملاء','ar');await search(master).fill(needle);await expect(master.locator('tbody tr')).toHaveCount(1);await expect(master.locator('tbody tr').getByTestId('party-primary-name')).toHaveText('عميل اختبار 1200');await expect(page.locator('html')).toHaveAttribute('lang','ar');await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:'supabase/.temp/accounting-masters-mobile-ar.png',fullPage:true})
  console.log(JSON.stringify({check:'accounting masters complete pages/KPIs/CSV, truthful retries, versioned CRUD/archives, replay, canonical/cycle controls, partial import, opening and Arabic mobile',result:'PASS'}))
 }catch(error){console.error(JSON.stringify({check:'accounting master CRUD',stage,errorType:error.name,callsite:/verify-accounting-master-crud\.mjs:(\d+):(\d+)/.exec(error.stack)?.slice(1),operation:/expect\(locator\)\.[A-Za-z]+/.exec(error.message)?.[0]}));await page.screenshot({path:'supabase/.temp/accounting-masters-failure.png',fullPage:true}).catch(()=>{});error.verificationStage=stage;throw error}
 finally{for(const[pattern,handler]of routes)await page.unroute(pattern,handler).catch(()=>{});for(const tab of tabs)if(!tab.isClosed())await tab.close().catch(()=>{});if(viewport)await page.setViewportSize(viewport);if(locale)await page.goto(appUrl+'/accounting?lang='+locale).catch(()=>{})}
}
