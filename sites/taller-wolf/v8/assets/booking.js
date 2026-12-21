/* Source for the static arrival booking form. Copied by paginas-v8.js. */
(() => {
  const form=document.getElementById('arrival-form');if(!form)return;
  const date=form.elements.date,time=form.elements.time,status=document.getElementById('arrival-status'),submit=form.querySelector('[type=submit]');
  const result=document.getElementById('arrival-result'),summary=document.getElementById('arrival-summary');
  const es=()=>document.documentElement.lang.startsWith('es');
  const words={loading:['Consultando horarios…','Loading arrival times…'],choose:['Selecciona un horario','Choose an arrival time'],empty:['No hay horarios libres para ese día. Prueba otra fecha.','No arrival times are available that day. Try another date.'],unavailable:['La agenda en línea no está disponible por ahora. Contacta al taller por WhatsApp.','Online arrival booking is not available right now. Contact the shop on WhatsApp.'],slot_unavailable:['Ese horario acaba de ocuparse. Elige otro horario.','That arrival time was just taken. Please choose another.'],invalid:['Revisa los campos y acepta el uso de datos para tu cita.','Check the fields and consent to using your information for this appointment.'],rate_limited:['Hubo demasiados intentos. Espera un poco o contacta al taller.','Too many attempts. Wait a while or contact the shop.'],request_conflict:['Cambiaste la solicitud. Revisa el horario y vuelve a enviarla.','The request changed. Check the arrival time and submit again.'],network:['No se pudo confirmar el envío. Tus datos siguen aquí; intenta otra vez.','We could not confirm submission. Your details are still here; please try again.'],sending:['Apartando tu horario…','Reserving your arrival time…'],success:['Tu visita quedó agendada, pendiente de confirmación del taller.','Your visit is scheduled, pending confirmation by the shop.']};
  const text=k=>(words[k]||words.unavailable)[es()?0:1];
  let key=crypto.randomUUID(),config=null,busy=false,controller=null,posted=null;
  function announce(message,error=false){status.textContent=message;status.style.color=error?'#fca5a5':'';}
  function resetTimes(){time.replaceChildren(new Option(text('choose'),''));time.disabled=true;}
  async function loadTimes(){
    controller?.abort();controller=new AbortController();resetTimes();if(!date.value)return;announce(text('loading'));
    try{const response=await fetch(`/api/workshop/public/arrival-slots?date=${encodeURIComponent(date.value)}`,{signal:controller.signal,cache:'no-store'});const data=await response.json();if(!response.ok)throw new Error(data.error||'unavailable');
      config=data;for(const value of data.slots){time.add(new Option(new Intl.DateTimeFormat(es()?'es-MX':'en-US',{hour:'numeric',minute:'2-digit',timeZone:data.timezone}).format(new Date(value)),value));}
      time.disabled=!data.slots.length;announce(data.slots.length?'':text('empty'));time.setCustomValidity('');
    }catch(error){if(error.name!=='AbortError')announce(text(error.message),true);}
  }
  date.addEventListener('change',loadTimes);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!form.reportValidity()||!time.value)return;
    const data=new FormData(form);const payload={requestKey:key,name:String(data.get('name')).trim(),phone:String(data.get('phone')).trim(),startsAt:time.value,consent:data.get('consent')==='on',source:new URLSearchParams(location.search).get('source')==='smartcard'?'smartcard':'web',marca:String(data.get('marca')||'').trim(),modelo:String(data.get('modelo')||'').trim(),placas:String(data.get('placas')||'').trim(),notes:String(data.get('notes')||'').trim(),website:String(data.get('website')||'')};
    const fingerprint=JSON.stringify({...payload,requestKey:undefined});if(posted&&posted!==fingerprint){key=crypto.randomUUID();payload.requestKey=key;}posted=fingerprint;
    busy=true;submit.disabled=true;announce(text('sending'));
    try{const response=await fetch('/api/workshop/public/appointments',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const reply=await response.json();if(!response.ok){if(reply.error==='slot_unavailable')await loadTimes();if(reply.error==='request_conflict'){key=crypto.randomUUID();posted=null;}throw new Error(reply.error||'unavailable');}
      form.hidden=true;result.hidden=false;summary.textContent=`${text('success')} ${new Intl.DateTimeFormat(es()?'es-MX':'en-US',{dateStyle:'full',timeStyle:'short',timeZone:config.timezone}).format(new Date(reply.startsAt))}`;result.focus();
    }catch(error){announce(text(error instanceof TypeError?'network':error.message),true);}
    finally{busy=false;submit.disabled=false;}
  });
  document.getElementById('arrival-again').addEventListener('click',()=>{result.hidden=true;form.hidden=false;form.reset();key=crypto.randomUUID();posted=null;resetTimes();announce('');form.elements.name.focus();});
  const observer=new MutationObserver(()=>{if(date.value)loadTimes();else resetTimes();});observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  (async()=>{submit.disabled=true;resetTimes();announce(text('loading'));try{const response=await fetch('/api/workshop/public/arrival-slots',{cache:'no-store'});const data=await response.json();if(!response.ok)throw new Error(data.error);config=data;date.min=data.today;date.max=data.maxDate;submit.disabled=false;announce('');}catch(error){announce(text(error.message),true);}})();
})();
