import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MODULE_GROUPS,resolveAcceptanceRunId,assertAcceptanceRunId,preflightAcceptanceTarget,assertAcceptanceTarget,validateDeploymentEvidence,validateGroupProof,redactAcceptanceOutput,createAcceptanceLogScrubber,retireAcceptanceFixtures,provisionAcceptanceCompany} from './lib/coordinated-acceptance.mjs'
const stage='https://viowrovartosrkqukjxy.supabase.co',app='https://elite-dashboard-fixture-elitesaasc-5643.vercel.app',sha='a'.repeat(40),runId='15000000-0000-4000-8000-000000000001',auth='15000000-0000-4000-8000-000000000002',tenant='15000000-0000-4000-8000-000000000003'
test('fixture provisioning retries a confirmed statement cancellation once with the same owned inputs',async()=>{
 const calls=[]
 const client={supabaseUrl:stage,async rpc(name,args){calls.push({name,args});return calls.length===1?{error:{code:'57014'}}:{error:null,data:{id:tenant}}}}
 assert.equal(await provisionAcceptanceCompany(client,auth,runId),tenant)
 assert.equal(calls.length,2)
 assert.deepEqual(calls[0],calls[1])
 assert.deepEqual(calls[0],{name:'provision_company_atomic',args:{p_auth_user_id:auth,p_company:{name:'Disposable browser verification',domain:runId+'.test',slug:runId}}})
})
test('fixture provisioning avoids uncertain retries and handles repeated cancellation within two attempts',async()=>{
 for(const code of ['FETCH_ERROR','PGRST003','23505','57014']){
  let calls=0
  await assert.rejects(()=>provisionAcceptanceCompany({supabaseUrl:stage,async rpc(){calls++;return{error:{code}}}},auth,runId),/Company fixture failed/)
  assert.equal(calls,code==='57014'?2:1)
 }
 await assert.rejects(()=>provisionAcceptanceCompany({supabaseUrl:'https://wwfnsbilmyxeawgzicmv.supabase.co',rpc(){assert.fail('Production write')}},auth,runId),/Isolated synthetic/)
})
test('hosted release E2E cannot silently skip with the optional flag off or accept fork credentials',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8')
 const job=workflow.split(/^  e2e:\s*$/m)[1]?.split(/^  [a-z_]+:\s*$/m)[0]
 assert.ok(job,'Hosted E2E job must exist')
 const condition=job.match(/^    if: (.+)$/m)?.[1]
 assert.equal(condition,"github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && (vars.STAGING_E2E_ENABLED == 'true' || github.event.pull_request.head.ref == 'codex/production-modules-completion')")
 assert.match(job,/node scripts\/wait-for-staging\.mjs/)
 assert.match(job,/e2e\/driver-document-quick-upload\.spec\.ts/)
})
for(const [name,backend,url,commit] of [
 ['production backend','https://wwfnsbilmyxeawgzicmv.supabase.co',app,sha],['production alias',stage,'https://elite-dashboard-blush.vercel.app',sha],['unknown backend','https://unknown.supabase.co',app,sha],['unknown deployment',stage,'https://example.test',sha],['credentials',stage,'https://name:password@elite-dashboard-fixture-elitesaasc-5643.vercel.app',sha],['query pin',stage,app+'?dpl=old',sha],['fragment',stage,app+'#old',sha],['nonroot path',stage,app+'/dashboard',sha],['backend path',stage+'/rest/v1',app,sha],['bad commit',stage,app,'master'],['port',stage,app+':8443',sha],
])test('coordinated target rejects '+name,()=>assert.throws(()=>assertAcceptanceTarget(backend,url,commit),/isolated staging/))
test('coordinated target accepts only exact isolated immutable commit target',()=>assert.deepEqual(assertAcceptanceTarget(stage,app,sha),{backend:stage,app,sha}))
const policy="default-src 'self'; connect-src 'self' "+stage
for(const [name,status,body,csp] of [
 ['unhealthy',503,{status:'unhealthy',version:sha},policy],['stale head',200,{status:'healthy',version:'b'.repeat(40)},policy],['production CSP',200,{status:'healthy',version:sha},policy+' https://wwfnsbilmyxeawgzicmv.supabase.co'],['wildcard CSP',200,{status:'healthy',version:sha},policy+' *'],['wildcard Supabase CSP',200,{status:'healthy',version:sha},policy+' https://*.supabase.co'],['missing connect directive',200,{status:'healthy',version:sha},"default-src 'self'"],
])test('deployment evidence rejects '+name,()=>assert.throws(()=>validateDeploymentEvidence(status,body,csp,sha),/exclusive staging/))
test('deployment evidence requires healthy exact head and exclusive staging',()=>assert.doesNotThrow(()=>validateDeploymentEvidence(200,{status:'healthy',version:sha},policy,sha)))
test('all28 existing and new workflows have one explicit fresh-fixture group',()=>{const all=Object.values(MODULE_GROUPS).flat();assert.equal(Object.keys(MODULE_GROUPS).length,9);assert.equal(all.length,28);assert.equal(new Set(all).size,28);for(const name of ["verifyDriverProfileCrud","verifyTenantInvitation","verifyVatReportOutputs","verifyReportsLifecycle"])assert.ok(all.includes(name));assert.ok(all.includes('verifyAccountingMasters'));assert.deepEqual(MODULE_GROUPS.expenses,['verifyExpensesOverview']);assert.deepEqual(MODULE_GROUPS.payroll,['verifyPayrollPreparation'])})
for(const group of Object.keys(MODULE_GROUPS))test('complete '+group+' proof preserves every workflow and independent retirement',()=>{const p={group,project:'viowrovartosrkqukjxy',target:app,runId,commit:sha,result:'PASS',results:MODULE_GROUPS[group],authUserId:auth,tenantId:tenant,appAccessRetired:true,authAccessRetired:true,returningAuthVerified:true};assert.doesNotThrow(()=>validateGroupProof(p,{group,runId,sha,target:app}));for(const change of [{result:'RUNNING'},{target:'https://elite-dashboard-other-elitesaasc-5643.vercel.app'},{project:'other'},{runId:auth},{commit:'b'.repeat(40)},{results:p.results.slice(1)},{appAccessRetired:false},{authAccessRetired:false},{authUserId:null}])assert.throws(()=>validateGroupProof({...p,...change},{group,runId,sha,target:app}),/Complete current group/);if(group==='audit_admin')assert.throws(()=>validateGroupProof({...p,returningAuthVerified:false},{group,runId,sha,target:app}),/Complete current group/)})
test('secrets and bearer/JWT material are scrubbed before acceptance log persistence',()=>{const secret='ScopedTestCredentialValue123456';const value=redactAcceptanceOutput('request '+secret+' Bearer mock-access eyJmock.e30.signature',[secret]);assert.ok(!value.includes(secret));assert.ok(!value.includes('mock-access'));assert.ok(!value.includes('eyJmock'));assert.ok(value.includes('[REDACTED]'))})
test('retirement rejects production before fixture or Auth access',async()=>{let accesses=0;const admin={supabaseUrl:'https://wwfnsbilmyxeawgzicmv.supabase.co',from(){accesses++;throw Error('Unexpected fixture access')}};Object.defineProperty(admin,'auth',{get(){accesses++;throw Error('Unexpected Auth access')}});await assert.rejects(()=>retireAcceptanceFixtures(admin,{target:app,commit:sha}),/isolated staging/);assert.equal(accesses,0)})
test('retirement rejects unbound proof before fixture access',async()=>{let accesses=0;const admin={supabaseUrl:stage,from(){accesses++;throw Error('Unexpected fixture access')}};await assert.rejects(()=>retireAcceptanceFixtures(admin,{target:app,commit:sha,project:'other',runId,group:'finance',authUserId:auth}),/run identity/);assert.equal(accesses,0)})
test('no-created-identity proof performs no fixture operations',async()=>{let accesses=0;const admin={supabaseUrl:stage,from(){accesses++;throw Error('Unexpected fixture access')}};assert.deepEqual(await retireAcceptanceFixtures(admin,{target:app,commit:sha,project:'viowrovartosrkqukjxy',runId,group:'finance'}),{result:'NOT_CREATED'});assert.equal(accesses,0)})

for(const source of ['https:','http:','wss:','ws:','https://other.supabase.co','wss://other.supabase.co','https://proxy.example.test'])test('exclusive staging evidence blocks broad or unapproved connect source '+source,()=>assert.throws(()=>validateDeploymentEvidence(200,{status:'healthy',version:sha},policy+' '+source,sha),/exclusive staging/))
test('known configured non-backend transports do not invalidate exact Supabase isolation',()=>assert.doesNotThrow(()=>validateDeploymentEvidence(200,{status:'healthy',version:sha},policy+' wss://viowrovartosrkqukjxy.supabase.co https://api.resend.com https://api.emailjs.com https://zatca.gov.sa https://*.ingest.sentry.io',sha)))
test('log scrubbing retains no partial credential across arbitrary byte chunks',()=>{const secret='ScopedChunkTestCredentialValue987654',jwt='eyJmock.e30.signature',value='مرحبا '+secret+' Bearer '+jwt+"\n";const bytes=Buffer.from(value);for(let index=0;index<=bytes.length;index++){const writes=[];const log=createAcceptanceLogScrubber([secret],line=>writes.push(line));log.write(bytes.subarray(0,index));if(index<bytes.length)assert.equal(writes.length,0);log.write(bytes.subarray(index));log.end();const output=writes.join('');assert.ok(!output.includes(secret));assert.ok(!output.includes(jwt));assert.ok(output.startsWith('مرحبا '));assert.ok(output.endsWith("\n"))}})
test('unterminated stream tails are redacted and separated before persistence',()=>{const secret='TerminalTestCredentialValue123456',writes=[];const log=createAcceptanceLogScrubber([secret],line=>writes.push(line));log.write('prefix '+secret.slice(0,10));assert.equal(writes.length,0);log.write(secret.slice(10));log.end();assert.equal(writes.join(''),"prefix [REDACTED]\n")})
test('oversized output fails closed without flushing a partial credential',()=>{const writes=[],log=createAcceptanceLogScrubber([],line=>writes.push(line),{maxLineBytes:8});assert.throws(()=>log.write('123456789'),/safe limit/);assert.equal(writes.length,0)})

function interruptionFixture({finalized=false}={}){
 const id=n=>'15000000-0000-4000-8000-'+String(n).padStart(12,'0'),domain=id(4)+'.test',tag=id(6),otherTenant=id(9),request=id(10),email='release-'+id(4)+'@example.test',extraEmail='platform-owner-'+tag+'@example.test',memberEmail='platform-member-'+tag+'@example.test'
 const state={users:[{id:id(5),tenant_id:tenant,auth_user_id:auth,email,status:'active'},{id:id(8),tenant_id:otherTenant,auth_user_id:id(7),email:extraEmail,status:'active',created_by:id(7)}],tenants:[{id:tenant,created_by:auth,domain},{id:otherTenant,created_by:id(7),domain:tag+'.test'}],platform_admins:[{user_id:auth,email,note:'platform-user-acceptance:'+tag,created_by:auth}],auth:new Map([[auth,{id:auth,email,app_metadata:{_release_acceptance_run:runId,_release_acceptance_group:'audit_admin'}}],[id(7),{id:id(7),email:extraEmail,app_metadata:{_platform_acceptance:tag,_platform_acceptance_actor:auth}}]])}
 if(finalized){state.users.push({id:id(12),tenant_id:otherTenant,auth_user_id:id(11),email:memberEmail,status:'active',created_by:auth});state.auth.set(id(11),{id:id(11),email:memberEmail,app_metadata:{_platform_provision_request:request,_platform_provision_tenant:otherTenant,_platform_provision_actor:auth}})}
 const admin={supabaseUrl:stage,auth:{admin:{async getUserById(value){const user=state.auth.get(value);return user?{data:{user:{...user}},error:null}:{data:{user:null},error:{status:404}}},async deleteUser(value){state.auth.get(value).deleted_at='2026-10-26T00:00:00Z';return {data:{},error:null}}}},from(table){let filters=[],action='select',values;const matches=row=>filters.every(([key,value])=>row[key]===value);const output=single=>{const rows=state[table].filter(matches);if(action==='update'){rows.forEach(row=>Object.assign(row,values));return {error:null,data:null,count:rows.length}}if(action==='delete')state[table]=state[table].filter(row=>!matches(row));return {error:null,data:single?(rows[0]?{...rows[0]}:null):rows.map(row=>({...row})),count:rows.length}};const query={select(){return this},eq(key,value){filters.push([key,value]);return this},update(value){action='update';values=value;return this},delete(){action='delete';return this},async single(){return output(true)},async maybeSingle(){return output(true)},then(resolve,reject){return Promise.resolve(output(false)).then(resolve,reject)}};return query}}
 const proof={runId,group:'audit_admin',project:'viowrovartosrkqukjxy',target:app,commit:sha,authUserId:auth,tenantId:tenant,ownerEmail:email,companyDomain:domain,authorityMarker:{actorId:auth,email,note:'platform-user-acceptance:'+tag},extraFixtures:[{kind:'platform-owner',authUserId:id(7),actorId:auth,email:extraEmail,tag,tenantId:otherTenant}],pendingAuxiliary:[{kind:'platform-member-intent',actorId:auth,email:memberEmail,requestId:request,tenantId:otherTenant}]}
 return {admin,proof,state,original:auth,extra:id(7),member:id(11)}
}
test('interrupted unresolved POST still retires every known owner and exact authority marker',async()=>{const f=interruptionFixture();let failure;try{await retireAcceptanceFixtures(f.admin,f.proof)}catch(error){failure=error}assert.ok(failure);assert.equal(failure.cleanupEvidence.result,'UNVERIFIED');assert.equal(failure.cleanupEvidence.unresolvedAuxiliary,1);assert.equal(failure.cleanupEvidence.membersRetired,1);assert.equal(failure.cleanupEvidence.auxiliaryRetired,1);assert.equal(failure.cleanupEvidence.markerRemoved,true);assert.ok(f.state.users.every(row=>row.status==='inactive'));assert.ok(f.state.auth.get(f.original).deleted_at);assert.ok(f.state.auth.get(f.extra).deleted_at);assert.equal(f.state.platform_admins.length,0)})
test('lost member response recovers only bound finalized identity and independently retires it',async()=>{const f=interruptionFixture({finalized:true}),result=await retireAcceptanceFixtures(f.admin,f.proof);assert.equal(result.result,'PASS');assert.equal(result.recoveredAuxiliary,1);assert.equal(result.auxiliaryRetired,2);assert.equal(result.unresolvedAuxiliary,0);assert.ok(f.state.users.every(row=>row.status==='inactive'));assert.ok(f.state.auth.get(f.member).deleted_at);assert.equal(f.state.platform_admins.length,0);assert.equal(f.proof.extraFixtures.find(x=>x.kind==='platform-member').authUserId,f.member)})

for(const [name,change]of [['degraded',{body:{status:'degraded',version:sha}}],['redirected landing',{landing:302}],['redirected health',{health:302}],['broad transport',{csp:policy+' https:'}],['other backend',{csp:policy+' https://other.supabase.co'}]])test('shared parent and child preflight denies '+name+' before fixture writes',async()=>{
 let writes=0,calls=0;const fetchImpl=async(url,options)=>{calls++;assert.equal(options.redirect,'manual');assert.ok(options.signal instanceof AbortSignal);return url.endsWith('/api/health')?{status:change.health??200,json:async()=>change.body??{status:'healthy',version:sha}}:{status:change.landing??200,headers:new Headers({'content-security-policy':change.csp??policy})}};
 await assert.rejects(async()=>{await preflightAcceptanceTarget({backendUrl:stage,appUrl:app,expectedCommit:sha,fetchImpl});writes++},/staging/);assert.equal(writes,0);assert.equal(calls,2);
})
test('shared parent and child preflight accepts exact healthy immutable staging',async()=>{const fetchImpl=async url=>url.endsWith('/api/health')?{status:200,json:async()=>({status:'healthy',version:sha})}:{status:200,headers:new Headers({'content-security-policy':policy})};assert.deepEqual(await preflightAcceptanceTarget({backendUrl:stage,appUrl:app,expectedCommit:sha,fetchImpl}),{backend:stage,app,sha})})

for(const value of [undefined,'','not-a-uuid','15000000-0000-0000-0000-000000000001'])test('invalid child run identity '+String(value)+' fails before fixture writes',()=>{let writes=0;assert.throws(()=>{assertAcceptanceRunId(value);writes++},/UUID required before fixture creation/);assert.equal(writes,0)})
test('valid owned child run identity remains stable',()=>assert.equal(assertAcceptanceRunId(runId),runId))

test('coordinator retains the caller-owned run identity',()=>assert.equal(resolveAcceptanceRunId({VERIFY_RELEASE_RUN_ID:runId}),runId))
test('coordinator validates caller identity before creating a run',()=>assert.throws(()=>resolveAcceptanceRunId({VERIFY_RELEASE_RUN_ID:'not-owned'}),/UUID required/))
test('coordinator generates a valid identity when no caller supplied one',()=>assert.doesNotThrow(()=>assertAcceptanceRunId(resolveAcceptanceRunId({}))))

test('signed report download failure asserts exact report feedback in the main content', () => {
 const verifier=readFileSync(new URL('./verify-reports-lifecycle.mjs',import.meta.url),'utf8')
 const operation=verifier.split("stage = 'localized signed-download failure and ordinary retry'")[1]?.split("stage = 'completed but expired")[0]
 assert.ok(operation,'Signed download failure and retry stage must exist')
 assert.match(operation,/page\.locator\('main'\)\.getByRole\('alert'\)\.filter\(\{hasText:downloadFailure\}\)/)
 assert.match(operation,/\.toHaveText\(downloadFailure\)/)
 assert.doesNotMatch(operation,/\.first\(\)|\.nth\(/)
})
