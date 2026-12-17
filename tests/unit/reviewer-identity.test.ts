import { beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createReviewerVerifier, makeReviewerVerifier } from '../../apps/cloudflare/src/security/reviewer_identity';

const now=new Date('2026-12-01T00:00:00.000Z');
const seconds=Math.floor(now.getTime()/1000);
const policy={issuer:'https://fixture.cloudflareaccess.com',audience:'a'.repeat(64),humanSubjects:['user-123']};
let privateKey:CryptoKey;
let otherPrivateKey:CryptoKey;
let verifier:ReturnType<typeof makeReviewerVerifier>;
async function token(options:{issuer?:string;audience?:string;subject?:string;issuedAt?:number;expiry?:number;otherKey?:boolean;tokenType?:string;commonName?:string}={}) {
  return await new SignJWT({type:options.tokenType ?? 'app',email:'reviewer@example.invalid',...(options.commonName ? {common_name:options.commonName} : {})}).setProtectedHeader({alg:'RS256',kid:'key-1'})
    .setIssuer(options.issuer ?? policy.issuer).setAudience(options.audience ?? policy.audience)
    .setSubject(options.subject ?? 'user-123').setNotBefore(seconds-10).setIssuedAt(options.issuedAt ?? seconds-10)
    .setExpirationTime(options.expiry ?? seconds+60).sign(options.otherKey ? otherPrivateKey : privateKey);
}
describe('reviewer access assertion validation (local public keys only)',()=>{
  beforeAll(async()=>{
    const a=await generateKeyPair('RS256',{extractable:true});const b=await generateKeyPair('RS256',{extractable:true});
    privateKey=a.privateKey as CryptoKey;otherPrivateKey=b.privateKey as CryptoKey;
    const jwk={...await exportJWK(a.publicKey),kid:'key-1',alg:'RS256',use:'sig'};
    verifier=makeReviewerVerifier(policy,createLocalJWKSet({keys:[jwk]}));
  });
  it('accepts only a signed, current, individually allowlisted Access subject',async()=>{
    expect(await verifier(await token(),now)).toEqual({actorId:'cf-access:user-123'});
    expect(await verifier(await token({subject:'other-user'}),now)).toBeNull();
    expect(await verifier(await token({otherKey:true}),now)).toBeNull();
    expect(await verifier(await token({tokenType:'org'}),now)).toBeNull();
    expect(await verifier(await token({commonName:'service-token.access'}),now)).toBeNull();
  });
  it('rejects wrong issuer and audience, expired and future assertions',async()=>{
    expect(await verifier(await token({issuer:'https://other.cloudflareaccess.com'}),now)).toBeNull();
    expect(await verifier(await token({audience:'b'.repeat(64)}),now)).toBeNull();
    expect(await verifier(await token({expiry:seconds-1}),now)).toBeNull();
    expect(await verifier(await token({issuedAt:seconds+30}),now)).toBeNull();
    expect(await verifier(await token({issuedAt:seconds-3601}),now)).toBeNull();
  });
  it('rejects malformed tokens and unsafe issuer configuration without fetching keys',async()=>{
    expect(await verifier('not-a-jwt',now)).toBeNull();
    expect(await verifier('x'.repeat(8193),now)).toBeNull();
    for(const issuer of ['http://fixture.cloudflareaccess.com','https://fixture.cloudflareaccess.com.evil.invalid',
      'https://fixture.cloudflareaccess.com/anything','https://user@fixture.cloudflareaccess.com']) {
      expect(()=>createReviewerVerifier({...policy,issuer})).toThrow('INVALID_REVIEWER_ACCESS_POLICY');
    }
    expect(()=>createReviewerVerifier({...policy,humanSubjects:[]})).toThrow();
  });
});
