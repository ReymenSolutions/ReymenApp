'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePreferences } from '@/context/preferences';
import { CreateAppointmentDialog } from '@/components/portal/CreateAppointmentDialog';
import { addDays, clock, dayKey, filterAppointments, isIncomplete, sourceLabel, statusLabel, agendaCounts, type AgendaItem } from './presentation';
import s from './appointments.module.css';
export function Agenda({items,timezone,today,canConfigure,services,now,workshop=false}:{items:AgendaItem[];timezone:string;today:string;canConfigure:boolean;services:{id:string;name:string;durationMinutes:number}[];now?:string;workshop?:boolean}) {
  const {lang}=usePreferences();const es=lang==='es';
  const counts=agendaCounts(items,now??today+'T00:00:00Z',today,timezone);
  const [query,setQuery]=useState(''),[scope,setScope]=useState('all'),[state,setState]=useState(''),[anchor,setAnchor]=useState(today),[selectedDay,setSelectedDay]=useState('');
  const dateLabel=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
  const calendarRange=new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).formatRange(new Date(anchor+'T12:00:00Z'),new Date(addDays(anchor,3)+'T12:00:00Z'));
  const filtered=filterAppointments(items,query,scope,state,timezone,selectedDay);
  const groups=new Map<string,AgendaItem[]>();
  for(const item of filtered){const day=dayKey(item.startTime,timezone);groups.set(day,[...(groups.get(day)??[]),item]);}
  const states=[...new Set(items.map(item=>item.status))];
  const hasFilters=!!(query||state||scope!=='all'||selectedDay);
  const clear=()=>{setQuery('');setScope('all');setState('');setAnchor(today);setSelectedDay('');};
  const navigate=(offset:number)=>{setAnchor(addDays(anchor,offset));setSelectedDay('');};
  return <div className={s.root}>
    <div className={s.header}><div><h1>{es?'Citas':'Appointments'}</h1><p className={s.subtitle}>{counts.upcoming} {es?'próximas':'upcoming'} · {counts.past} {es?'pasadas':'past'} · {counts.today} {es?'hoy':'today'}</p></div></div>
    <div className={s.toolbar}><CreateAppointmentDialog services={services} timezone={timezone}/>{canConfigure&&<Link className={s.secondary} href="/portal/appointments/settings">{es?'Configurar':'Configure'}</Link>}</div>
    <section className={s.filters} aria-label={es?'Filtros de citas':'Appointment filters'}>
      <label className={s.filterField}><span>{es?'Buscar':'Search'}</span><input className={s.search} aria-label={es?'Buscar citas':'Search appointments'} placeholder={workshop?(es?'Buscar por nombre, auto, placas o motivo…':'Search by name, vehicle, plate or reason…'):(es?'Buscar por nombre o motivo…':'Search by name or reason…')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <div className={s.filterRow}>
        <label className={s.filterField}><span>{es?'Estado':'Status'}</span><select aria-label={es?'Estado':'Status'} value={state} onChange={e=>setState(e.target.value)}><option value="">{es?'Todos los estados':'All statuses'}</option>{states.map(status=><option key={status} value={status}>{statusLabel(status,es)}</option>)}</select></label>
        {workshop&&<label className={s.filterField}><span>{es?'Datos del auto':'Vehicle details'}</span><select aria-label={es?'Datos del auto':'Vehicle details'} value={scope} onChange={e=>setScope(e.target.value)}><option value="all">{es?'Todos':'All'}</option><option value="complete">{es?'Datos completos':'Complete details'}</option><option value="incomplete">{es?'Datos incompletos':'Incomplete details'}</option></select></label>}
      </div>
      <div className={s.dateHeader}><span>{es?'Fecha de la cita':'Appointment date'}</span><div className={s.datePresets}><button className={s.chip} aria-pressed={!selectedDay} onClick={()=>setSelectedDay('')}>{es?'Todas las fechas':'All dates'}</button><button className={s.chip} aria-pressed={selectedDay===today} onClick={()=>{setSelectedDay(today);setAnchor(today);}}>{es?'Hoy':'Today'}</button></div></div>
      <p className={s.calendarCaption}>{calendarRange}</p>
      <div className={s.calendarRow}><button className={s.calendarNav} aria-label={es?'Días anteriores':'Previous days'} onClick={()=>navigate(-4)}>‹</button><div className={s.calendar}>{[0,1,2,3].map(offset=>{const day=addDays(anchor,offset),count=items.filter(item=>dayKey(item.startTime,timezone)===day).length;return <button key={day} className={s.day} data-date={day} data-has-appointments={count>0} aria-pressed={selectedDay===day} aria-label={dateLabel(day,{dateStyle:'full'})} onClick={()=>setSelectedDay(day)}><span>{dateLabel(day,{weekday:'short'}).replace('.','').toUpperCase()}</span><strong>{Number(day.slice(8))}</strong><span>{count?`${count} ${es?(count===1?'cita':'citas'):(count===1?'appointment':'appointments')}`:'—'}</span></button>;})}</div><button className={s.calendarNav} aria-label={es?'Días siguientes':'Next days'} onClick={()=>navigate(4)}>›</button></div>
      <p className={s.calendarNote}>{es?'El contorno de puntos indica los días con citas.':'Dotted outlines mark days with appointments.'}</p>
      {selectedDay&&<button className={s.clearDate} onClick={()=>setSelectedDay('')}>{dateLabel(selectedDay,{dateStyle:'full'})} × {es?'Quitar fecha':'Clear date'}</button>}
    </section>
    <div className={s.resultHeader}><p className={s.count} aria-live="polite">{filtered.length} {es?'de':'of'} {items.length} {es?'citas':'appointments'}</p>{hasFilters&&filtered.length>0&&<button className={s.clearDate} onClick={clear}>{es?'Limpiar filtros':'Clear filters'}</button>}</div>
    {items.length>=1000&&<p className={s.calendarNote}>{es?'Se muestran hasta 1000 citas del periodo cargado.':'Up to 1000 appointments from the loaded period are shown.'}</p>}
    {!filtered.length?<section className={s.empty}><h2>{items.length?(es?'Sin citas con ese filtro':'No appointments match this filter'):(es?'No hay citas en este periodo':'No appointments in this period')}</h2>{hasFilters&&<button className={s.secondary} onClick={clear}>{es?'Limpiar filtros':'Clear filters'}</button>}</section>:[...groups].map(([day,appointments])=><section className={s.group} key={day}><h2 className={s.groupTitle}>{dateLabel(day,{weekday:'long',day:'numeric',month:'long'})}</h2>{appointments.map(item=><div className={s.timeline} key={item.id}><div className={s.rail}><strong>{clock(item.startTime,timezone)}</strong><span>{es?'a':'to'} {clock(item.endTime,timezone)}</span>{dayKey(item.endTime,timezone)!==day&&<span>{dateLabel(dayKey(item.endTime,timezone),{day:'numeric',month:'short',year:'numeric'})}</span>}<i className={s.dot}/></div><article className={`${s.card} ${workshop&&isIncomplete(item)?s.incomplete:''}`}><div className={s.cardTop}><span className={s.status}>{statusLabel(item.status,es)}</span>{workshop&&isIncomplete(item)?<span className={s.warning}>{es?'Datos incompletos':'Incomplete details'}</span>:day===today&&<span className={s.muted}>{es?'HOY':'TODAY'}</span>}</div><Link className={s.cardTitle} href={`/portal/appointments/${item.id}`}>{item.title}</Link>{item.contact?.name&&<p className={s.client}>{item.contact.name}</p>}{workshop&&<p className={s.vehicleText}>{[item.vehicle.marca,item.vehicle.modelo].filter(Boolean).join(' ')||(es?'Auto no especificado':'Vehicle not specified')}{item.vehicle.placas?` · ${item.vehicle.placas}`:''}</p>}<div className={s.cardFooter}><span>{sourceLabel(item.source,es)}</span><Link href={`/portal/appointments/${item.id}`}>{es?'Ver ficha →':'View details →'}</Link></div></article></div>)}</section>)}
  </div>;
}
