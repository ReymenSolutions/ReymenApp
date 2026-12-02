// Port of the Muse cb149e3 homepage sections, rendered with v8 translations.
module.exports = function homeMuse({ tag, tr, aria, services }) {
  const icon = id => '<svg aria-hidden="true"><use href="#i-' + id + '"/></svg>';
  const heading = (key, es, en) => '<div class="section-head">' + tag("h2", key, es, en, 'class="display"') + '</div>';
  const section = content => '<section class="mw-section"><div class="container">' + content + '</div></section>';
  const needs = [3, 0, 7, 6];
  const icons = {3:"disc",0:"wrench",7:"scan",6:"susp"};
  let html = section(heading("mw.need", "¿Qué necesita tu auto?", "What does your car need?") +
    '<div class="mw-needs"><div class="mw-need-tabs" role="tablist" aria-orientation="vertical" ' + aria("mw.tabs", "Servicios frecuentes", "Common services") + '>' +
    needs.map((i,n) => '<button type="button" role="tab" id="need-tab-'+i+'" aria-controls="need-panel-'+i+'" aria-selected="'+(n===0)+'" tabindex="'+(n===0?0:-1)+'" data-need-tab="'+i+'">'+icon(icons[i])+tag("span","s."+i+".t",services[i][1],services[i][2])+'</button>').join("")+
    '</div>'+needs.map((i,n) => '<div class="mw-need-panel" role="tabpanel" id="need-panel-'+i+'" aria-labelledby="need-tab-'+i+'" tabindex="0" '+(n?'hidden':'')+'>'+icon(icons[i])+
      tag("h3","s."+i+".t",services[i][1],services[i][2])+tag("p","s."+i+".d",services[i][5],services[i][6])+
      '<a class="btn btn-red" href="cotizar.html?service='+services[i][0]+'">'+tag("span","mw.quote","Cotizar este servicio","Get a quote for this service")+'</a></div>').join("")+'</div>');
  const trust = [
    ["Garantía de 90 días o 5,000 km","90-day or 5,000 km warranty","En mano de obra, lo que ocurra primero.","On labor, whichever comes first."],
    ["Refacciones con garantía","Parts warranty","Las refacciones cuentan con la garantía de su fabricante.","Parts carry their manufacturer's warranty."],
    ["Nada sin tu autorización","Your authorization comes first","Ningún trabajo adicional sin tu autorización previa.","Additional work requires your prior authorization."],
    ["Te entregamos lo reemplazado","We return replaced parts","Recibes las refacciones que se reemplazaron.","You receive the parts we replace."]
  ];
  html += section(heading("mw.trust","Trabajo con respaldo","Work you can trust")+'<div class="mw-trust">'+trust.map(([es,en,descEs,descEn],i)=>'<article class="card reveal">'+tag("h3","mw.trust."+i,es,en)+tag("p","mw.trustDesc."+i,descEs,descEn)+'</article>').join("")+'</div>');
  const steps = [
    ["Pides tu cotización","Request a quote","Por WhatsApp o con el formulario, con los datos de tu vehículo.","Via WhatsApp or the form, with your vehicle details."],
    ["Diagnóstico en taller","Workshop diagnosis","Revisamos tu vehículo en el taller.","We inspect your vehicle at the workshop."],
    ["Apruebas por escrito","Approve in writing","Tú apruebas la cotización antes de iniciar.","You approve the quote before work begins."],
    ["Entrega con garantía","Handover with warranty","Recibes tu vehículo con garantía.","Receive your vehicle with warranty."]
  ];
  html += section(heading("mw.how","¿Cotizar es así de fácil?","Is getting a quote this easy?")+'<div class="mw-how"><ol class="mw-steps">'+steps.map(([es,en,descEs,descEn],i)=>'<li class="card reveal"><span class="mw-num">'+(i+1)+'</span><div>'+tag("h3","mw.step."+i,es,en)+tag("p","mw.stepDesc."+i,descEs,descEn)+'</div></li>').join("")+'</ol>'+
    '<div class="mw-phone reveal"><div class="mw-phone-head"><img src="taller-wolf-logo-limpio.png" alt="" width="38" height="40"><strong>Taller Wolf</strong></div>'+
    tag("p","mw.example","Ejemplo de conversación","Example conversation",'class="mw-example"')+
    tag("p","mw.chatIn","Hola, me gustaría cotizar una afinación mayor para mi auto.","Hi, I would like a quote for a major tune-up.",'class="mw-bubble"')+
    tag("p","mw.chatOut","Claro, compártenos los datos de tu auto para revisar tu solicitud.","Of course. Share your vehicle details so we can review your request.",'class="mw-bubble mw-bubble-out"')+
    '<a class="btn btn-red" href="cotizar.html">'+tag("span","h.quoteNow","Cotizar Ahora","Get a Quote Now")+'</a></div></div>');
  html += '<section class="mw-final"><div class="container">'+tag("h2","mw.final","¿Tu auto ya necesita servicio?","Does your car need service?",'class="display"')+
    '<a class="btn btn-ghost" href="https://wa.me/528711079931" target="_blank" rel="noopener noreferrer">'+tag("span","h.cta","Cotizar por WhatsApp","Get a quote on WhatsApp")+'</a><div class="mw-wordmark" aria-hidden="true">WOLF</div>'+
    tag("p","mw.slogan","MECÁNICA QUE TE RESPALDA","MECHANICS THAT BACK YOU UP")+'</div></section>';
  return html;
};
