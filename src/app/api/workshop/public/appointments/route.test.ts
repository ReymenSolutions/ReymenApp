// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
const mocks=vi.hoisted(()=>({rate:vi.fn(),book:vi.fn()}));
vi.mock('@/lib/rate-limit',()=>({checkRateLimit:mocks.rate}));
vi.mock('@/lib/workshop/arrival-booking',async importOriginal=>({...await importOriginal<typeof import('@/lib/workshop/arrival-booking')>(),bookArrival:mocks.book}));
import { POST } from './route';
const data=()=>({requestKey:randomUUID(),name:'Cliente Prueba',phone:'8112345678',startsAt:'2026-12-07T15:00:00Z',consent:true});
const req=(body:unknown,origin='https://test.tallerwolf.com')=>new Request('https://test.tallerwolf.com/api/workshop/public/appointments',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
beforeEach(()=>{mocks.rate.mockReset().mockResolvedValue({allowed:true});mocks.book.mockReset().mockResolvedValue({success:true,startsAt:'2026-12-07T15:00:00Z'});});
describe('public arrival request boundaries',()=>{
 it('rejects foreign/missing origins before processing data',async()=>{expect((await POST(req(data(),'https://other.example'))).status).toBe(403);expect((await POST(req(data(),''))).status).toBe(403);expect(mocks.book).not.toHaveBeenCalled();});
 it('enforces bounded body, strict tenant-free payload and explicit consent',async()=>{expect((await POST(req({...data(),notes:'x'.repeat(9000)}))).status).toBe(400);expect((await POST(req({...data(),organizationId:'other'}))).status).toBe(400);expect((await POST(req({...data(),consent:false}))).status).toBe(400);expect(mocks.book).not.toHaveBeenCalled();});
 it('silently ignores honeypot without creating any lead or appointment',async()=>{expect((await POST(req({...data(),website:'spam'}))).status).toBe(200);expect(mocks.book).not.toHaveBeenCalled();});
 it('rate limits submissions before business writes',async()=>{mocks.rate.mockResolvedValue({allowed:false});expect((await POST(req(data()))).status).toBe(429);expect(mocks.book).not.toHaveBeenCalled();});
 it('returns only confirmation and prevents response caching',async()=>{const response=await POST(req(data()));expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');expect(await response.json()).toEqual({success:true,startsAt:'2026-12-07T15:00:00Z'});});
});
