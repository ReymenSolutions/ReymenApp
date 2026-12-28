// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({appointment:vi.fn(),lead:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{appointment:{findFirst:mocks.appointment},lead:{findFirst:mocks.lead}}}));
import { getAppointmentDetail } from './detail';
beforeEach(()=>{vi.resetAllMocks();});
describe('appointment details organization boundary',()=>{
  it('requires the appointment to belong to the current organization',async()=>{
    mocks.appointment.mockResolvedValue(null);
    expect(await getAppointmentDetail('org-a','foreign-id')).toBeNull();
    expect(mocks.appointment.mock.calls[0][0].where).toEqual({id:'foreign-id',organizationId:'org-a'});
    expect(mocks.lead).not.toHaveBeenCalled();
  });
  it('includes full submitted description and vehicle, but omits internal hashes and consent metadata',async()=>{
    mocks.appointment.mockResolvedValue({id:'a',title:'Recepción',description:'Detalle sin truncar',leadId:'l',metadata:{vehicle:{marca:'Nissan',modelo:'Sentra',placas:'ABC123'},requestKey:'private-key',payloadHash:'private-hash'}});
    mocks.lead.mockResolvedValue({id:'l',name:'Ana',phone:'+528111111111',email:null});
    const detail=await getAppointmentDetail('org-a','a');
    expect(detail).toMatchObject({description:'Detalle sin truncar',contact:{name:'Ana'},vehicle:{modelo:'Sentra'}});
    expect(detail).not.toHaveProperty('metadata');
    expect(mocks.lead.mock.calls[0][0].where).toEqual({id:'l',organizationId:'org-a',deletedAt:null});
  });
  it('handles appointments without contact or public vehicle data',async()=>{
    mocks.appointment.mockResolvedValue({id:'a',leadId:null,metadata:null});
    expect(await getAppointmentDetail('org-a','a')).toMatchObject({contact:null,vehicle:{marca:null,modelo:null,placas:null}});
    expect(mocks.lead).not.toHaveBeenCalled();
  });
});
