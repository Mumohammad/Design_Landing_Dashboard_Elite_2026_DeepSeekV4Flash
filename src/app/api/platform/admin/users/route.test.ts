import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({ok:true,identity:null as Record<string,unknown>|null,createLost:false,lookupLost:false,providerError:null as object|null,dbError:null as {code?:string;message?:string}|null,finalizeLost:false,finalizeCount:0,inviteReplayed:false,queued:true,originError:false,roster:{} as Record<string,Record<string,unknown>[]>,rosterError:false,rpc:vi.fn(),create:vi.fn(),lookup:vi.fn(),reset:vi.fn(),deleteUser:vi.fn(),updateUser:vi.fn(),send:vi.fn(),from:vi.fn()}));
const A='14600000-0000-4000-8000-000000000001',T='14600000-0000-4000-8000-000000000002',R='14600000-0000-4000-8000-000000000003',AUTH='14600000-0000-4000-8000-000000000004',U='14600000-0000-4000-8000-000000000005';
vi.mock('@/lib/platform/admin-guard',()=>({verifyPlatformAdmin:async()=>m.ok?{ok:true,userId:'14600000-0000-4000-8000-000000000001',caller:{rpc:m.rpc},service:{from:m.from,auth:{admin:{createUser:m.create,getUserById:m.lookup,deleteUser:m.deleteUser,updateUserById:m.updateUser},resetPasswordForEmail:m.reset}}}:{ok:false,status:403}}));
vi.mock('@/lib/redirects',()=>({authCallbackUrlWithReturn:()=>{if(m.originError)throw Error('Unsafe origin');return 'https://dashboard.example.test/auth/confirm';}}));
vi.mock('@/lib/auth/invite-tokens',()=>({hashInviteToken:async()=>'$2b$10$synthetic-hash-only-in-unit-test'}));
vi.mock('@/lib/auth/invite-email',()=>({sendInviteEmail:(...args:unknown[])=>m.send(...args)}));
import {GET,POST,PATCH,DELETE} from './route';
const request=(method:string,body:unknown)=>new NextRequest('https://dashboard.example.test/api/platform/admin/users',{method,body:method==='GET'?undefined:JSON.stringify(body),headers:{authorization:'Bearer synthetic','content-type':'application/json'}});
const creation=()=>({request_id:R,tenant_id:T,email:'new@example.test',full_name:'Synthetic new user',role:'accountant',password:'StrongPass123!'});
const invitation=()=>{const{password,...rest}=creation();void password;return rest;};
const change=()=>({user_id:U,expected_version:'7',reason:'Reviewed platform change',role:'supervisor'});
const reset=()=>({user_id:U,expected_version:'7',reason:'Recovery requested by administrator',reset_password:true});
const owned=()=>({id:AUTH,email:'new@example.test',email_confirmed_at:'2026-10-24T00:00:00Z',app_metadata:{_invite_provisioned:true,_platform_provision_request:R,_platform_provision_tenant:T,_platform_provision_actor:A}});
beforeEach(()=>{
 m.ok=true;m.identity=null;m.createLost=false;m.lookupLost=false;m.providerError=null;m.dbError=null;m.finalizeLost=false;m.finalizeCount=0;m.inviteReplayed=false;m.queued=true;m.originError=false;m.roster={};m.rosterError=false;vi.clearAllMocks();
 m.lookup.mockImplementation(async()=>{if(m.lookupLost)throw Error('Lost lookup');return{data:{user:m.identity},error:m.identity?null:{status:404}};});
 m.create.mockImplementation(async()=>{m.identity=owned();if(m.createLost)throw Error('Lost create response');return{data:{user:m.identity},error:null};});
 m.reset.mockImplementation(async()=>({data:{},error:m.providerError}));m.send.mockImplementation(async()=>m.queued);
 m.rpc.mockImplementation(async(name:string)=>{if(m.dbError)return{data:null,error:m.dbError};if(name==='reserve_platform_user')return{data:{auth_user_id:AUTH,user_id:null},error:null};if(name==='finalize_platform_user'){m.finalizeCount++;if(m.finalizeLost&&m.finalizeCount===1)return{data:null,error:{code:'PGRST500',message:'Lost committed response'}};return{data:{id:U,version:'1',replayed:m.finalizeLost},error:null};}if(name==='issue_platform_user_invite')return{data:{id:U,replayed:m.inviteReplayed},error:null};return{data:{id:U,version:'8',email:'target@example.test'},error:null};});
 m.from.mockImplementation((table:string)=>{const chain={select:()=>chain,is:()=>chain,order:()=>chain,range:async()=>({data:m.roster[table]??[],error:m.rosterError?{message:'PRIVATE raw table error'}:null})};return chain;});
});
describe('caller-bound platform user routes',()=>{
 it('checks the verified platform guard before all writes',async()=>{m.ok=false;for(const[method,handler]of[['POST',POST],['PATCH',PATCH],['DELETE',DELETE]] as const)expect((await handler(request(method,{}))).status).toBe(403);expect(m.rpc).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();});
 it('requires a version and exactly one supported PATCH operation',async()=>{expect((await PATCH(request('PATCH',{user_id:U,role:'supervisor',reason:'Reviewed change'}))).status).toBe(400);expect((await PATCH(request('PATCH',{...change(),reset_password:true}))).status).toBe(400);expect((await PATCH(request('PATCH',{...change(),role:'general_manager'}))).status).toBe(400);expect(m.rpc).not.toHaveBeenCalled();});
 it('routes reviewed role changes through caller RPC without service writes',async()=>{expect((await PATCH(request('PATCH',change()))).status).toBe(200);expect(m.rpc).toHaveBeenCalledWith('mutate_platform_user',{p_action:'role',p_user_id:U,p_expected_version:'7',p_input:{role:'supervisor',reason:change().reason}});expect(m.from).not.toHaveBeenCalled();});
 it('returns a safe stale conflict without SQL details',async()=>{m.dbError={code:'40001',message:'PRIVATE SQL details'};const res=await PATCH(request('PATCH',change()));expect(res.status).toBe(409);expect(await res.text()).not.toContain('PRIVATE');});
 it('maps the non-retryable stale-version SQL state to the reviewed conflict',async()=>{
  m.dbError={code:'PT409',message:'PUM_STALE'};
  const res=await PATCH(request('PATCH',change()));
  expect(res.status).toBe(409);
  const body=await res.json();
  expect(body.error).toBe('This record changed. Reload before saving.');
  expect(body.error_ar).toBeTruthy();
  expect(JSON.stringify(body)).not.toContain('PUM_STALE');
 });
 it('does not bypass deactivate-first when archive is rejected',async()=>{m.dbError={code:'55000',message:'PUM_DEACTIVATE_FIRST'};expect((await DELETE(request('DELETE',{user_id:U,expected_version:7,reason:'Archive reviewed account'}))).status).toBe(409);expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.from).not.toHaveBeenCalled();});
 it('never claims reset delivery on provider rejection',async()=>{m.providerError={message:'PRIVATE provider rejection'};const res=await PATCH(request('PATCH',reset()));expect(res.status).toBe(503);expect(await res.text()).not.toContain('PRIVATE');expect(m.reset).toHaveBeenCalledWith('target@example.test',{redirectTo:'https://dashboard.example.test/auth/confirm'});});
 it('reports a recovery request acknowledgement rather than delivery',async()=>{const res=await PATCH(request('PATCH',reset()));expect(res.status).toBe(200);expect(await res.json()).toMatchObject({success:true,delivery:'requested'});expect(m.rpc).toHaveBeenCalledWith('mutate_platform_user',expect.objectContaining({p_action:'reset_request'}));});
 it('validates reset origin before audit intent or provider call',async()=>{m.originError=true;expect((await PATCH(request('PATCH',reset()))).status).toBe(503);expect(m.rpc).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();});
 it('surfaces a roster failure rather than a successful empty list',async()=>{m.rosterError=true;const res=await GET(request('GET',null));expect(res.status).toBe(503);expect(await res.text()).not.toContain('PRIVATE');});
 it('returns current versions, configured roles and protected account flags',async()=>{m.roster={users:[{id:U,auth_user_id:A,tenant_id:T,version:7}],tenants:[{id:T,name_en:'Synthetic',status:'active',deleted_at:null}],roles:[{tenant_id:T,name:'accountant'},{tenant_id:T,name:'general_manager'}]};expect(await(await GET(request('GET',null))).json()).toMatchObject({users:[{id:U,version:'7',protected:true,tenant_active:true}],active_roles:[{name:'accountant'}]});});
});
describe('durable platform creation recovery',()=>{
 it('validates password policy, nonce and non-owner role before provisioning',async()=>{expect((await POST(request('POST',{...creation(),password:'weak'}))).status).toBe(400);const{request_id,...missing}=creation();void request_id;expect((await POST(request('POST',missing))).status).toBe(400);expect((await POST(request('POST',{...creation(),role:'general_manager'}))).status).toBe(400);expect(m.rpc).not.toHaveBeenCalled();});
 it('binds legacy tenant and request IDs to their canonical database representation', async () => {
   const tenantId = '00000000-0000-0000-0000-0000000000ab';
   const requestId = '14600000-00ab-4000-8000-00000000000a';
   const identity = {
     ...owned(),
     app_metadata: {
       ...owned().app_metadata,
       _platform_provision_tenant: tenantId,
       _platform_provision_request: requestId,
     },
   };
   m.create.mockImplementation(async () => {
     m.identity = identity;
     return { data: { user: identity }, error: null };
   });
   const response = await POST(request('POST', {
     ...creation(), tenant_id: tenantId.toUpperCase(), request_id: requestId.toUpperCase(),
   }));
   expect(response.status).toBe(200);
   expect(m.rpc).toHaveBeenCalledWith('reserve_platform_user', expect.objectContaining({
     p_tenant_id: tenantId, p_request_id: requestId,
   }));
   expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ app_metadata: identity.app_metadata }));
   expect(m.rpc).toHaveBeenCalledWith('finalize_platform_user', { p_request_id: requestId });
 });
 it('keeps a strict request ID when the company has a legacy ID', async () => {
   const tenantId = '00000000-0000-0000-0000-000000000001';
   const response = await POST(request('POST', { ...creation(), tenant_id: tenantId, request_id: tenantId }));
   expect(response.status).toBe(400);
   expect(m.rpc).not.toHaveBeenCalled();
 });
 it('uses reserved Auth ID and server metadata before atomic finalization',async()=>{const res=await POST(request('POST',creation()));expect(res.status).toBe(200);expect(await res.json()).toMatchObject({success:true,kind:'user',id:U});expect(m.create).toHaveBeenCalledWith({id:AUTH,email:'new@example.test',password:creation().password,email_confirm:true,app_metadata:owned().app_metadata});expect(m.rpc).toHaveBeenCalledWith('finalize_platform_user',{p_request_id:R});expect(m.from).not.toHaveBeenCalled();expect(m.deleteUser).not.toHaveBeenCalled();});
 it('recovers a lost create response only through exact-ID proof',async()=>{m.createLost=true;const res=await POST(request('POST',creation()));expect(res.status).toBe(200);expect(await res.json()).toHaveProperty('notice');expect(m.lookup).toHaveBeenCalledWith(AUTH);expect(m.create).toHaveBeenCalledTimes(1);expect(m.deleteUser).not.toHaveBeenCalled();});
 it('preserves the original password on an already-owned identity retry',async()=>{m.identity=owned();const res=await POST(request('POST',{...creation(),password:'DifferentPass123!'}));expect(res.status).toBe(200);expect(await res.json()).toHaveProperty('notice');expect(m.create).not.toHaveBeenCalled();expect(m.updateUser).not.toHaveBeenCalled();expect(m.deleteUser).not.toHaveBeenCalled();});
 it.each(['email','metadata','confirmation'])('rejects mismatched %s ownership proof',async(kind)=>{m.identity=owned();if(kind==='email')m.identity.email='other@example.test';if(kind==='metadata')m.identity.app_metadata={_invite_provisioned:true};if(kind==='confirmation')m.identity.email_confirmed_at=null;expect((await POST(request('POST',creation()))).status).toBe(503);expect(m.rpc.mock.calls.map(c=>c[0])).not.toContain('finalize_platform_user');expect(m.deleteUser).not.toHaveBeenCalled();});
 it('retains unknown identities and recovers on a later same-request retry',async()=>{m.lookup.mockResolvedValueOnce({data:{user:null},error:{status:404}});m.lookupLost=true;m.createLost=true;expect((await POST(request('POST',creation()))).status).toBe(503);expect(m.identity).not.toBeNull();expect(m.deleteUser).not.toHaveBeenCalled();m.lookupLost=false;m.createLost=false;expect((await POST(request('POST',creation()))).status).toBe(200);expect(m.create).toHaveBeenCalledTimes(1);});
 it('reconciles lost DB finalization without repeating Auth creation',async()=>{m.finalizeLost=true;expect((await POST(request('POST',creation()))).status).toBe(200);expect(m.finalizeCount).toBe(2);expect(m.create).toHaveBeenCalledTimes(1);expect(m.deleteUser).not.toHaveBeenCalled();});
 it('issues managed invitations with truthful queue acknowledgement',async()=>{const res=await POST(request('POST',invitation()));expect(res.status).toBe(200);expect(await res.json()).toMatchObject({success:true,kind:'invitation',delivery:'queued'});expect(m.rpc).toHaveBeenCalledWith('issue_platform_user_invite',expect.objectContaining({p_request_id:R,p_role:'accountant'}));expect(m.send).toHaveBeenCalledTimes(1);expect(m.create).not.toHaveBeenCalled();});
 it('reconciles a lost invitation RPC response using only its matching original token',async()=>{m.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST500'}}).mockResolvedValueOnce({data:{id:U,replayed:true,send_current_token:true},error:null});const res=await POST(request('POST',invitation()));expect(await res.json()).toMatchObject({success:true,delivery:'queued'});expect(m.rpc.mock.calls[0][1]).toEqual(m.rpc.mock.calls[1][1]);expect(m.send).toHaveBeenCalledTimes(1);});
 it('keeps the original invitation link after an unknown-outcome retry',async()=>{m.inviteReplayed=true;expect(await(await POST(request('POST',invitation()))).json()).toMatchObject({success:true,delivery:'unconfirmed'});expect(m.send).not.toHaveBeenCalled();});
 it('does not claim invitation delivery without queue acknowledgement',async()=>{m.queued=false;expect(await(await POST(request('POST',invitation()))).json()).toMatchObject({success:true,delivery:'unavailable'});});
 it('validates invitation origin before issuing a token',async()=>{m.originError=true;expect((await POST(request('POST',invitation()))).status).toBe(503);expect(m.rpc).not.toHaveBeenCalled();expect(m.send).not.toHaveBeenCalled();});
});
