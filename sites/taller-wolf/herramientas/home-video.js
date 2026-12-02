// Portada v8 idéntica al video v3 (PR #204): imagen del video, servicios 3×3, «¿Qué necesita tu auto?» sobre el disco
// de freno, pasos con chat, escudo con mapa y horario, y cierre rojo con el lobo. Textos en ES/EN con el mismo sistema
// del generador (tag/tr/aria). Las cotizaciones se envían desde cotizar.html al CRM; aquí solo se enlaza.
// Estilos: bloque «Portada video v3» al final de assets/styles.css. Animaciones: «Portada video v3» en assets/app.js.
module.exports = function homeVideo({ tag, tr, aria, services }) {
  const WA = '<svg aria-hidden="true"><use href="#i-wa"/></svg>';
  const ico = (id) => `<svg aria-hidden="true"><use href="#vd-${id}"/></svg>`;
  const title = (key, es, en, cls = "") => tag("h2", key, es, en, `class="vd-title${cls ? " " + cls : ""} reveal"`);
  const q = '<span class="vd-q">¿</span>';
  // Íconos de línea blancos como los del video (uno por servicio, mismo orden que SERVICES).
  const SVC_ICONS = ["engine", "plug", "filter", "brake", "engine", "gear", "shock", "scan", "check", "battery", "rotate"];

  let html = `
    <section class="vd-hero" id="inicio">
      ${tag("h1", "vd.h1", "Taller Wolf · Servicio automotriz en Monterrey, N.L. · Mecánica que te respalda", "Taller Wolf · Auto service in Monterrey, N.L. · Mechanics that back you up", 'class="sr-only"')}
      <div class="vd-hero-media"><img src="assets/video/hero.jpg" alt="" width="580" height="412" fetchpriority="high"></div>
      <div class="vd-hero-cta">
        <a class="vd-btn vd-pulse js-wa" href="https://wa.me/528711079931" data-msg="Hola Taller Wolf, quiero cotizar un servicio para mi vehículo." target="_blank" rel="noopener noreferrer"><span data-i18n="h.cta">${tr("h.cta", "Cotizar por WhatsApp", "Get a quote on WhatsApp")}</span>${WA}</a>
      </div>
    </section>

    <section class="vd-services vd-wrap" aria-labelledby="vd-services-title">
      ${tag("h2", "h.servicesTitle", "Un servicio para cada necesidad", "A service for every need", 'id="vd-services-title" class="vd-title reveal"')}
      <div class="vd-grid">
        ${services.map((s, i) => `<a class="vd-svc reveal" href="cotizar.html?service=${s[0]}">${ico(SVC_ICONS[i])}<span data-i18n="s.${i}.t">${tr(`s.${i}.t`, s[1], s[2])}</span></a>`).join("\n        ")}
      </div>
    </section>`;

  // ¿Qué necesita tu auto? — pestañas a la izquierda sobre la foto del disco de freno.
  const needs = [
    [3, "vd.need.brakes", "Rechinan, vibran o el pedal se siente esponjoso.", "They squeak, vibrate or the pedal feels spongy."],
    [0, "vd.need.tune", "El motor pierde fuerza o gasta más gasolina.", "The engine loses power or uses more fuel."],
    [7, "vd.need.diag", "Se prendió un testigo o no sabes qué falla.", "A warning light is on or you don't know what's wrong."],
    [6, "vd.need.susp", "Golpetea, se inclina o rebota de más.", "It knocks, leans or bounces too much."]
  ];
  const needLabel = { 3: ["Frenos", "Brakes"], 0: ["Afinación", "Tune-up"], 7: ["Diagnóstico", "Diagnostics"], 6: ["Suspensión", "Suspension"] };
  html += `
    <section class="vd-need vd-wrap" id="necesita">
      ${title("vd.needTitle", q + "Qué necesita tu auto?", q + "What does your car need?")}
      <div class="vd-need-box reveal">
        <img src="assets/video/frenos.jpg" alt="" width="334" height="350" loading="lazy">
        <span class="vd-flash" aria-hidden="true"></span>
        <div class="vd-need-tabs" role="tablist" ${aria("vd.needTabs", "Servicios frecuentes", "Common services")}>
          ${needs.map(([i], n) => `<button type="button" class="vd-need-tab" role="tab" id="vd-tab-${i}" aria-controls="vd-panel-${i}" aria-selected="${n === 0}" tabindex="${n === 0 ? 0 : -1}" data-vd-tab="${i}"><span data-i18n="vd.tab.${i}">${tr(`vd.tab.${i}`, needLabel[i][0], needLabel[i][1])}</span></button>`).join("\n          ")}
        </div>
        ${needs.map(([i, key, es, en], n) => `<div class="vd-need-panel" role="tabpanel" id="vd-panel-${i}" aria-labelledby="vd-tab-${i}" ${n ? "hidden" : ""}>${tag("p", key, es, en)}</div>`).join("\n        ")}
      </div>
      <div class="vd-need-cta">
        ${needs.map(([i], n) => `<a class="vd-btn vd-pulse" href="cotizar.html?service=${services[i][0]}" data-vd-cta="${i}" ${n ? "hidden" : ""}><span data-i18n="vd.cta.${i}">${tr(`vd.cta.${i}`, "Cotizar " + needLabel[i][0].toLowerCase(), "Quote " + needLabel[i][1].toLowerCase())}</span>${WA.replace("i-wa", "i-arrow")}</a>`).join("\n        ")}
      </div>
    </section>`;

  // ¿Cotizar es así de fácil? — los 4 pasos y el celular con el chat que se escribe solo.
  const steps = [["Pides tu cotización", "You request a quote"], ["Diagnóstico en taller", "In-shop diagnosis"], ["Apruebas por escrito", "You approve in writing"], ["Entrega con garantía", "Delivery with warranty"]];
  const chat = [
    ["me", "vd.chat.0", "Hola, me gustaría cotizar una afinación mayor para mi auto", "Hi, I'd like a quote for a major tune-up for my car", "10:33"],
    ["them", "vd.chat.1", "Claro, agenda tu cita", "Sure, book your appointment", "10:34"],
    ["me", "vd.chat.2", "Perfecto, ¿qué datos necesitan?", "Great, what details do you need?", "10:34"],
    ["them", "vd.chat.3", "Marca, modelo, año y kilometraje, y te mandamos tu cotización", "Make, model, year and mileage, and we'll send you your quote", "10:35"]
  ];
  html += `
    <section class="vd-steps-sec vd-wrap" id="como-funciona">
      ${title("vd.howTitle", q + "Cotizar es así de fácil?", q + "Getting a quote is this easy?", "left")}
      <div class="vd-steps-layout">
        <ol class="vd-steps">
          ${steps.map(([es, en], i) => `<li class="vd-step${i === 0 ? " on" : ""}"><span class="vd-num">${i + 1}</span><span class="vd-lbl" data-i18n="vd.step.${i}">${tr(`vd.step.${i}`, es, en)}</span></li>`).join("\n          ")}
        </ol>
        <div class="vd-phone reveal" role="img" ${aria("vd.phone", "Ejemplo de conversación por WhatsApp con Taller Wolf", "Example WhatsApp conversation with Taller Wolf")}>
          <div class="vd-screen" aria-hidden="true">
            <div class="vd-bar"><span>9:33</span><span>● ● ●</span></div>
            <div class="vd-appbar">‹ WhatsApp Chat</div>
            <div class="vd-contact"><img src="taller-wolf-logo-limpio.png" alt="" width="26" height="26"><div><b>Taller Wolf</b><span>Monterrey</span></div></div>
            <div class="vd-chat">
              ${chat.map(([who, key, es, en, time]) => `<p class="vd-msg ${who}"><span data-i18n="${key}">${tr(key, es, en)}</span><time>${time}</time></p>`).join("\n              ")}
              <span class="vd-typing"><i></i><i></i><i></i></span>
            </div>
            <div class="vd-input"><span data-i18n="vd.msgPh">${tr("vd.msgPh", "Mensaje", "Message")}</span><i><svg><use href="#i-send"/></svg></i></div>
          </div>
        </div>
      </div>
    </section>`;

  // Confianza y Ubicación — escudo de garantía, mapa (se carga solo con permiso) y horario.
  const promises = [
    ["vd.p.0", "Garantía de 90 días o 5,000 km en mano de obra, lo que ocurra primero.", "90-day or 5,000 km warranty on labor, whichever comes first."],
    ["vd.p.1", "Refacciones con la garantía de su fabricante.", "Parts carry their manufacturer's warranty."],
    ["vd.p.2", "Ningún trabajo adicional sin tu autorización previa.", "No additional work without your prior authorization."],
    ["vd.p.3", "Te entregamos las refacciones que se reemplazaron.", "We return the parts we replace."]
  ];
  html += `
    <section class="vd-trust vd-wrap" id="ubicacion-inicio">
      <div class="vd-trust-top">
        <svg class="vd-shield reveal" viewBox="0 0 200 230" role="img" ${aria("vd.shield", "Garantía de 90 días o 5,000 km en mano de obra", "90-day or 5,000 km warranty on labor")}>
          <defs><linearGradient id="vd-sh-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f5f7"/><stop offset=".5" stop-color="#9da1a8"/><stop offset="1" stop-color="#e2e4e8"/></linearGradient><linearGradient id="vd-sh-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff2a35"/><stop offset=".6" stop-color="#c50a15"/><stop offset="1" stop-color="#7c050c"/></linearGradient></defs>
          <path d="M100 6 186 34v70c0 60-38 102-86 120C52 206 14 164 14 104V34Z" fill="url(#vd-sh-s)"/>
          <path d="M100 18 174 42v62c0 52-32 89-74 105C58 193 26 156 26 104V42Z" fill="url(#vd-sh-r)"/>
          <path d="M24 70h152v58H24z" fill="#fff" opacity=".96"/>
          <text x="100" y="62" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif" font-weight="700" font-size="17" data-i18n="vd.shieldTop">${tr("vd.shieldTop", "Garantía 90 días", "90-day warranty")}</text>
          <text x="100" y="108" text-anchor="middle" fill="#c50a15" font-family="Arial, sans-serif" font-weight="900" font-size="34">5,000 km</text>
          <text x="100" y="124" text-anchor="middle" fill="#333" font-family="Arial, sans-serif" font-weight="700" font-size="12" data-i18n="vd.shieldBottom">${tr("vd.shieldBottom", "en mano de obra", "on labor")}</text>
          <path d="M80 160l14 14 28-30" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        ${title("vd.trustTitle", "Confianza y Ubicación", "Trust and Location", "left")}
      </div>
      <div class="vd-trust-grid">
        <div class="vd-map-card reveal">
          <div class="vd-map map" id="map">
            <div class="map-gate">
              ${tag("p", "u.mapP", "El mapa lo carga Google y puede usar cookies. Se muestra solo si lo permites.", "The map is loaded by Google and may use cookies. It only appears if you allow it.")}
              ${tag("button", "u.mapB", "Mostrar mapa", "Show map", 'class="btn btn-ghost btn-sm" type="button" data-allow-map')}
            </div>
          </div>
          <div class="vd-addr"><svg aria-hidden="true"><use href="#vd-pin"/></svg><span>Burocratas 515, Colonia Burócratas del Estado, 64380 Monterrey, N.L.</span></div>
        </div>
        <div class="vd-info reveal">
          <div class="vd-block">
            ${tag("h3", "vd.hoursTitle", "Horario:", "Hours:")}
            <p><svg aria-hidden="true"><use href="#vd-clock"/></svg><span data-i18n="vd.hoursWk">${tr("vd.hoursWk", "Lun-Vie 9am-7pm", "Mon-Fri 9am-7pm")}</span></p>
            <p><svg aria-hidden="true"><use href="#vd-clock"/></svg><span data-i18n="vd.hoursSat">${tr("vd.hoursSat", "Sáb 9am-3pm", "Sat 9am-3pm")}</span></p>
          </div>
          <h3>WhatsApp:</h3>
          <p class="vd-wa-line">${WA}<a class="js-wa" href="https://wa.me/528711079931" data-msg="Hola Taller Wolf, quiero pedir una cotización." target="_blank" rel="noopener noreferrer">8711079931</a></p>
          <a class="vd-map-link" href="ubicacion.html" data-i18n="vd.howToGet">${tr("vd.howToGet", "Cómo llegar →", "Get directions →")}</a>
        </div>
      </div>
      <ul class="vd-promises reveal">
        ${promises.map(([key, es, en]) => tag("li", key, es, en)).join("\n        ")}
      </ul>
    </section>

    <section class="vd-quote vd-wrap">
      ${tag("h2", "vd.quoteTitle", "Cotiza tu servicio", "Get a quote", 'class="vd-title reveal"')}
      ${tag("p", "vd.quoteP", "Envía los datos de tu vehículo y el taller te contactará con tu cotización. Placas y kilometraje son opcionales.", "Send your vehicle details and the shop will contact you with your quote. License plate and mileage are optional.", 'class="vd-lead"')}
      <a class="vd-btn vd-wide" href="cotizar.html"><span data-i18n="vd.quoteBtn">${tr("vd.quoteBtn", "Llenar formulario de cotización", "Fill out the quote form")}</span><svg aria-hidden="true"><use href="#i-arrow"/></svg></a>
    </section>

    <section class="vd-final" id="cierre">
      <span class="vd-sweep" aria-hidden="true"></span>
      ${tag("h2", "vd.final", "¿Tu auto<br>ya necesita<br>servicio?", "Does your<br>car need<br>service?")}
      <a class="vd-btn js-wa" href="https://wa.me/528711079931" data-msg="Hola Taller Wolf, quiero cotizar un servicio para mi vehículo." target="_blank" rel="noopener noreferrer">${WA}<span data-i18n="h.cta">${tr("h.cta", "Cotizar por WhatsApp", "Get a quote on WhatsApp")}</span></a>
      <img class="vd-final-wolf" src="assets/video/cierre-wolf.jpg" alt="WOLF · Mecánica que te respalda" width="720" height="470" loading="lazy">
      ${tag("p", "mw.slogan", "MECÁNICA QUE TE RESPALDA", "MECHANICS THAT BACK YOU UP", 'class="vd-slogan-en"')}
    </section>`;
  return html;
};

// Íconos de línea del video (se agregan al sprite del generador).
module.exports.SPRITE = `
    <symbol id="vd-engine" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M14 26h6l4-5h12l3 5h7l4 4h6v14h-6l-4 5H20l-6-6H8V30h6z"/><path d="M26 21v-5h10M31 16v5M8 34H4M4 30v8M50 30v-4"/></g></symbol>
    <symbol id="vd-plug" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M44 8l12 12M47 17l-6-6M38 14l12 12-8 8-12-12z"/><path d="M30 22l12 12-4 4-12-12zM26 30l-14 14M18 34l12 12"/><path d="M12 44l-6 12 12-6M22 38l4 4M26 34l4 4"/></g></symbol>
    <symbol id="vd-filter" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><rect x="20" y="10" width="24" height="44" rx="5"/><path d="M26 6h12v4H26zM26 54h12v4H26zM26 18v28M32 18v28M38 18v28"/></g></symbol>
    <symbol id="vd-brake" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"><circle cx="28" cy="32" r="22"/><circle cx="28" cy="32" r="9"/><circle cx="28" cy="32" r="3"/><path d="M44 14c8 4 12 11 12 18s-4 14-12 18c3-5 4-11 4-18s-1-13-4-18z" fill="currentColor" fill-opacity=".15"/></g><g fill="currentColor"><circle cx="20" cy="20" r="1.4"/><circle cx="36" cy="20" r="1.4"/><circle cx="16" cy="32" r="1.4"/><circle cx="40" cy="32" r="1.4"/><circle cx="20" cy="44" r="1.4"/><circle cx="36" cy="44" r="1.4"/></g></symbol>
    <symbol id="vd-gear" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><circle cx="14" cy="14" r="5"/><circle cx="32" cy="14" r="5"/><circle cx="50" cy="14" r="5"/><circle cx="14" cy="50" r="5"/><circle cx="32" cy="50" r="5"/><path d="M14 19v26M32 19v26M50 19v13H14"/></g></symbol>
    <symbol id="vd-shock" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><circle cx="32" cy="7" r="3"/><circle cx="32" cy="57" r="3"/><path d="M32 10v6M26 16h12M27 20l10 4-10 4 10 4-10 4 10 4M28 44h8v9h-8z"/></g></symbol>
    <symbol id="vd-scan" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><rect x="16" y="6" width="32" height="52" rx="5"/><rect x="22" y="12" width="20" height="14" rx="2"/><circle cx="32" cy="41" r="7"/><path d="M32 38v3l2 2M25 31h4M35 31h4"/></g></symbol>
    <symbol id="vd-check" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M14 10v44M22 16l3 3 6-6M22 31l3 3 6-6M22 46l3 3 6-6M36 16h16M36 31h16M36 46h16"/></g></symbol>
    <symbol id="vd-battery" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><rect x="8" y="18" width="48" height="30" rx="3"/><path d="M14 18v-5h8v5M42 18v-5h8v5M15 30h8M41 30h8M45 26v8"/></g></symbol>
    <symbol id="vd-rotate" viewBox="0 0 64 64"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><circle cx="32" cy="32" r="13"/><circle cx="32" cy="32" r="4"/><path d="M32 19v9M32 36v9M19 32h9M36 32h9"/><path d="M10 28A22 22 0 0 1 48 13M48 13h-7M48 13v7M54 36a22 22 0 0 1-38 15M16 51h7M16 51v-7"/></g></symbol>
    <symbol id="vd-pin" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a8 8 0 0 0-8 8c0 6 8 12 8 12s8-6 8-12a8 8 0 0 0-8-8Zm0 11a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"/></symbol>
    <symbol id="vd-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M12 7v5l3.5 2"/></symbol>`;
