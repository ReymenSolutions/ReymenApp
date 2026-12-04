'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePreferences } from '@/context/preferences';
import { CreateAppointmentDialog } from '@/components/portal/CreateAppointmentDialog';
import { addDays, clock, dayKey, filterAppointments, isIncomplete, sourceLabel, statusLabel, type AgendaItem } from './presentation';
import s from './appointments.module.css';
export function AppointmentThemeToggle() {
  const {theme,setTheme,lang}=usePreferences();const es=lang==='es';
  return <div className={s.themes} aria-label={es?'Tema':'Theme'}><button aria-pressed={theme==='light'} onClick={()=>setTheme('light')}>{es?'Claro':'Light'}</button><button aria-pressed={theme==='dark'} onClick={()=>setTheme('dark')}>{es?'Oscuro':'Dark'}</button></div>;
}
export function Agenda({items,timezone,today,canConfigure,services,now,workshop=true}:{items:AgendaItem[];timezone:string;today:string;canConfigure:boolean;services:{id:string;name:string;durationMinutes:number}[];now?:string;workshop?:boolean}) {
  const {lang}=usePreferences();const es=lang==='es';
  const nowMs=Date.parse(now??today+'T00:00:00Z');
  const upcoming=items.filter(item=>Date.parse(item.startTime)>=nowMs).length;
  const [query,setQuery]=useState(''),[scope,setScope]=useState('all'),[state,setState]=useState(''),[anchor,setAnchor]=useState(today);
  const nextDay=addDays(today,((8-new Date(today+'T12:00:00Z').getUTCDay())%7)||7);
  const dateLabel=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(es?'es-MX':'en-US',{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
  const shortNext=dateLabel(nextDay,{weekday:'short',day:'numeric',month:'short'}).replace(/[.,]/g,'').replace(/^./,letter=>letter.toUpperCase());
  const chips=[['all',es?'Todas':'All'],['today',es?'Hoy':'Today'],['next',shortNext],['incomplete',es?'Datos incompletos':'Incomplete details'],['complete',es?'Datos completos':'Complete details']].filter(([key])=>workshop||!['complete','incomplete'].includes(key));
  const filtered=filterAppointments(items,query,scope,state,today,nextDay,timezone);
  const groups=new Map<string,AgendaItem[]>();
  for(const item of filtered){const day=dayKey(item.startTime,timezone);groups.set(day,[...(groups.get(day)??[]),item]);}
  const states=[...new Set(items.map(item=>item.status))];
  const clear=()=>{setQuery('');setScope('all');setState('');setAnchor(today);};
  return <div className={s.root}>
    <div className={s.header}><div><h1>{es?'Citas':'Appointments'}</h1><p className={s.subtitle}>{upcoming} {es?'próximas':'upcoming'} · {items.length-upcoming} {es?'pasadas':'past'} · {items.filter(item=>dayKey(item.startTime,timezone)===today).length} {es?'hoy':'today'}</p></div><AppointmentThemeToggle/></div>
    <input className={s.search} aria-label={es?'Buscar citas':'Search appointments'} placeholder={workshop?(es?'Buscar por nombre, auto, placas o motivo…':'Search by name, vehicle, plate or reason…'):(es?'Buscar por nombre o motivo…':'Search by name or reason…')} value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className={s.chips}>{chips.map(([key,label])=><button className={s.chip} key={key} aria-pressed={scope===key} onClick={()=>setScope(key)}>{label}</button>)}</div>
    <div className={s.filterLine}><label>{es?'Estado:':'Status:'}<select aria-label={es?'Estado':'Status'} value={state} onChange={e=>setState(e.target.value)}><option value="">{es?'Todos':'All'}</option>{states.map(status=><option key={status} value={status}>{statusLabel(status,es)}</option>)}</select></label></div>
    <div className={s.calendarRow}><button className={s.calendarNav} aria-label={es?'Días anteriores':'Previous days'} onClick={()=>setAnchor(addDays(anchor,-4))}>‹</button><div className={s.calendar}>{[0,1,2,3].map(offset=>{const day=addDays(anchor,offset),count=items.filter(item=>dayKey(item.startTime,timezone)===day).length;return <button key={day} className={s.day} data-date={day} data-has-appointments={count>0} aria-pressed={scope==='day:'+day || scope==='today'&&day===today || scope==='next'&&day===nextDay} aria-label={dateLabel(day,{dateStyle:'full'})} onClick={()=>setScope('day:'+day)}><span>{dateLabel(day,{weekday:'short'}).replace('.','').toUpperCase()}</span><strong>{Number(day.slice(8))}</strong><span>{count?`${count} ${es?(count===1?'cita':'citas'):(count===1?'appointment':'appointments')}`:'—'}</span></button>;})}</div><button className={s.calendarNav} aria-label={es?'Días siguientes':'Next days'} onClick={()=>setAnchor(addDays(anchor,4))}>›</button></div>
    <p className={s.calendarNote}>{es?'El contorno de puntos indica los días con citas.':'Dotted outlines mark days with appointments.'}</p>
    <div className={s.toolbar}><CreateAppointmentDialog services={services}/>{canConfigure&&<Link className={s.secondary} href="/portal/appointments/settings">{es?'Configurar':'Configure'}</Link>}</div>
    <p className={s.count} aria-live="polite">{filtered.length} {es?'de':'of'} {items.length} {es?'citas':'appointments'}</p>
    {!filtered.length?<section className={s.empty}><h2>{es?'Sin citas con ese filtro':'No appointments match this filter'}</h2><button className={s.secondary} onClick={clear}>{es?'Limpiar filtros':'Clear filters'}</button></section>:[...groups].map(([day,appointments])=><section className={s.group} key={day}><h2 className={s.groupTitle}>{dateLabel(day,{weekday:'long',day:'numeric',month:'long'})}</h2>{appointments.map(item=><div className={s.timeline} key={item.id}><div className={s.rail}><strong>{clock(item.startTime,timezone)}</strong><span>{es?'a':'to'} {clock(item.endTime,timezone)}</span><i className={s.dot}/></div><article className={`${s.card} ${workshop&&isIncomplete(item)?s.incomplete:''}`}><div className={s.cardTop}><span className={s.status}>{statusLabel(item.status,es)}</span>{workshop&&isIncomplete(item)?<span className={s.warning}>{es?'Datos incompletos':'Incomplete details'}</span>:day===today&&<span className={s.muted}>{es?'HOY':'TODAY'}</span>}</div><Link className={s.cardTitle} href={`/portal/appointments/${item.id}`}>{item.title}</Link>{item.contact?.name&&<p className={s.client}>{item.contact.name}</p>}{workshop&&<p className={s.vehicleText}>{[item.vehicle.marca,item.vehicle.modelo].filter(Boolean).join(' ')||(es?'Auto no especificado':'Vehicle not specified')}{item.vehicle.placas?` · ${item.vehicle.placas}`:''}</p>}<div className={s.cardFooter}><span>{sourceLabel(item.source,es)}</span><Link href={`/portal/appointments/${item.id}`}>{es?'Ver ficha →':'View details →'}</Link></div></article></div>)}</section>)}
  </div>;
}
