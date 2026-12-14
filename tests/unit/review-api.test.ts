import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtomicDatabase } from '../../apps/cloudflare/src/outbox/create';
vi.mock('../../apps/cloudflare/src/security/reviewer_identity',()=>({createReviewerVerifier:vi.fn(()=>vi.fn())}));
vi.mock('../../apps/cloudflare/src/security/reviewer_approval',()=>({approveReviewedText:vi.fn(async()=>({kind:'approved',reviewId:'test-review'}))}));
import { handleReviewApproval } from '../../apps/cloudflare/src/security/review_api';
import { approveReviewedText } from '../../apps/cloudflare/src/security/reviewer_approval';
const db={} as AtomicDatabase, now=new Date('2026-12-01');
const config={REVIEW_APPROVAL_ENABLED:'true',REVIEW_ACCESS_ISSUER:'https://fixture.cloudflareaccess.com',REVIEW_ACCESS_AUDIENCE:'a'.repeat(64),REVIEW_ACCESS_SUBJECTS:'human-1'};
const body=JSON.stringify({expectedContentHash:'a'.repeat(64),expectedSourceUrl:'https://agency.gov.in/n',reviewedText:'आधिकारिक सूचना'});
function request(options:{origin?:string|null;type?:string;assertion?:string;body?:string}={}){
  const h=new Headers({'content-type':options.type??'application/json','cf-access-jwt-assertion':options.assertion??'fixture'});
  if(options.origin!==null)h.set('origin',options.origin??'https://staging.test');
  return new Request('https://staging.test/api/admin/updates/item/review',{method:'POST',headers:h,body:options.body??body});
}
describe('default-off signed review API boundary',()=>{
  beforeEach(()=>vi.clearAllMocks());
  it('rejects disabled, cross-origin, missing-origin and wrong content-type requests',async()=>{
    expect((await handleReviewApproval(request(),db,{},'item',now)).status).toBe(503);
    expect((await handleReviewApproval(request({origin:'https://evil.invalid'}),db,config,'item',now)).status).toBe(403);
    expect((await handleReviewApproval(request({origin:null}),db,config,'item',now)).status).toBe(403);
    expect((await handleReviewApproval(request({type:'text/plain'}),db,config,'item',now)).status).toBe(415);
    expect(approveReviewedText).not.toHaveBeenCalled();
  });
  it('rejects missing assertions, extra fields and oversized bodies without calling approval',async()=>{
    expect((await handleReviewApproval(request({assertion:''}),db,config,'item',now)).status).toBe(401);
    expect((await handleReviewApproval(request({body:'{"reviewedText":"x","actorId":"attacker"}'}),db,config,'item',now)).status).toBe(400);
    expect((await handleReviewApproval(request({body:'x'.repeat(20001)}),db,config,'item',now)).status).toBe(400);
    expect(approveReviewedText).not.toHaveBeenCalled();
  });
  it('returns pending, not sent, after successful verified approval',async()=>{
    const r=await handleReviewApproval(request(),db,config,'item',now);
    expect(r.status).toBe(200);expect(await r.json()).toEqual({ok:true,reviewId:'test-review',publication:'pending_not_sent'});
    expect(approveReviewedText).toHaveBeenCalledOnce();
  });
});
