import { describe, expect, it } from 'vitest';
import { appointmentInputDate, appointmentInputValue } from './datetime-input';
describe('appointment form business timezone conversions',()=>{
 it('sends explicit UTC for a Monterrey arrival instead of a timezone-free string',()=>{expect(appointmentInputDate('2026-12-04T14:00','America/Monterrey').toISOString()).toBe('2026-12-04T20:00:00.000Z');expect(appointmentInputValue(new Date('2026-12-04T20:00:00Z'),'America/Monterrey')).toBe('2026-12-04T14:00');});
 it('respects other organizations and half-hour offsets',()=>{expect(appointmentInputDate('2026-12-04T14:00','America/New_York').toISOString()).toBe('2026-12-04T19:00:00.000Z');expect(appointmentInputDate('2026-12-04T14:00','Asia/Kolkata').toISOString()).toBe('2026-12-04T08:30:00.000Z');});
 it('round-trips midnight across the UTC date boundary',()=>{const date=appointmentInputDate('2026-12-04T00:00','America/Monterrey');expect(date.toISOString()).toBe('2026-12-04T06:00:00.000Z');expect(appointmentInputValue(date,'America/Monterrey')).toBe('2026-12-04T00:00');});
 it('rejects malformed dates and nonexistent DST wall times',()=>{expect(()=>appointmentInputDate('2026-02-30T14:00','UTC')).toThrow();expect(()=>appointmentInputDate('invalid','UTC')).toThrow();expect(()=>appointmentInputDate('2026-03-08T02:30','America/New_York')).toThrow();});
 it('resolves a valid DST date without depending on the device timezone',()=>{const date=appointmentInputDate('2026-07-04T14:00','America/New_York');expect(date.toISOString()).toBe('2026-07-04T18:00:00.000Z');});
});
