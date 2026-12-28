/** Format datetime-local fields in the business timezone, never the browser/server timezone. */
export function appointmentInputValue(date: Date, timezone: string) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const get=(type:string)=>parts.find(part=>part.type===type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
/** Resolve a wall time into an explicit UTC instant; reject invalid/nonexistent DST times. */
export function appointmentInputDate(value: string, timezone: string) {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw new Error('Invalid appointment date/time');
  const wall=Date.parse(value+':00Z');
  if(!Number.isFinite(wall)||appointmentInputValue(new Date(wall),'UTC')!==value)throw new Error('Invalid appointment date/time');
  let instant=wall;
  for(let attempt=0;attempt<6;attempt++){
    const actual=appointmentInputValue(new Date(instant),timezone);
    const delta=wall-Date.parse(actual+':00Z');
    if(delta===0)return new Date(instant);
    instant+=delta;
  }
  throw new Error('Invalid appointment date/time in business timezone');
}
