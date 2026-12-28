/* Taller Wolf · v8 · interacciones. Sin dependencias; todo corre en el navegador del visitante. */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var root = document.documentElement;
  var reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------- Textos que arma JavaScript (español / inglés) ---------- */
  var T = {
    es: {
      dark: "Cambiar a modo oscuro", light: "Cambiar a modo claro", toEn: "Cambiar idioma a inglés", toEs: "Cambiar idioma a español",
      open: "Abierto ahora", closes: "cierra a las", closed: "Cerrado", opens: "abre", today: "hoy a las", tomorrow: "mañana a las", on: "el", at: "a las",
      days: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
      copied: "Dirección copiada", saved: "Preferencia guardada", savedMap: "Preferencia guardada: mapa permitido", cleared: "Preferencias borradas",
      req: "Este dato es necesario.", name: "Escribe tu nombre.", phone: "Escribe un teléfono de 10 dígitos.", year: "Escribe el año con 4 dígitos (2018).",
      km: "Escribe solo números (85000).", plates: "Escribe las placas sin símbolos.", issue: "Describe el servicio o la falla con al menos 5 caracteres.", consent: "Necesitas aceptar el aviso de privacidad para continuar.",
      chatYou: "Tú: ", chatBot: "Asistente: ", chatTyping: "El asistente está escribiendo", chatLeave: "Llamar o dejar datos", chatSending: "Enviando datos…",
      chatHandoff: "Esta consulta la atiende mejor una persona del taller. Llama al taller o deja tus datos para que te escriban.",
      chatOff: "El asistente no está disponible en este momento. Puedes llamar al taller o dejar tus datos.",
      chatLimit: "Llegaste al límite de mensajes por ahora. Tu texto sigue aquí; intenta más tarde o contacta al taller.",
      chatError: "No pudimos confirmar el envío. Tu mensaje sigue aquí; revisa tu conexión e intenta otra vez o contacta al taller.",
      chatSaved: "Recibimos tus datos. Una persona del taller te escribirá por WhatsApp.", chatMore: "Tu mensaje llegó al taller. Una persona te escribirá por WhatsApp.",
      chatPhone: "Escribe un WhatsApp de 10 a 15 dígitos.", chatConsent: "Acepta el uso de tus datos para que podamos contactarte.",
      bookChoose: "Elige un horario", bookLoading: "Consultando horarios…", bookEmpty: "No hay horarios libres ese día. Prueba otra fecha.", bookDate: "Elige una fecha dentro de los próximos 30 días.",
      bookTimesError: "No pudimos consultar los horarios. Elige la fecha otra vez o contacta al taller.", bookPick: "Elige día y horario.", bookSending: "Apartando tu horario…",
      bookTaken: "Ese horario acaba de ocuparse. Elige otro; tus datos siguen aquí.", bookError: "No pudimos confirmar el envío. Tus datos siguen aquí; intenta otra vez o llama al 871 107 9931.",
      bookUnknown: "No pudimos abrir el formulario. Pide tu cita en la página Agendar cita o contacta al taller.", bookPage: "Ir a Agendar cita", apptOther: "En este navegador ya hay una cita en pie: es la de arriba. Para pedir otra, usa la página Agendar cita o contacta al taller.",
      bookOff: "Por ahora no podemos apartar horarios aquí. Deja tu WhatsApp y el taller te escribirá.", bookDone: "Recibimos tu solicitud de cita. La respuesta del taller saldrá arriba, en este chat: vuelve a abrirlo desde este mismo navegador para verla.",
      appt_pending: "Solicitud para el {w}: falta que el taller la autorice. Todavía no está confirmada.", apptInReview: "Tu solicitud para el {w} está en revisión. Todavía no está confirmada.",
      appt_proposed: "El taller te propone otra hora: {w}. Quedará confirmada cuando la aceptes.", appt_confirmed: "Tu cita está confirmada para el {w}. Es tu horario de llegada; no garantiza atención inmediata.",
      appt_scheduled: "Tu cita está programada para el {w}. Todavía no está confirmada.",
      appt_rejected: "El taller no puede recibirte el {w}. Puedes pedir otro horario.", appt_withdrawn: "Cancelaste tu solicitud para el {w}.", appt_expired: "Tu solicitud para el {w} venció sin confirmarse. Puedes pedir otro horario.", appt_cancelled: "El taller canceló la cita del {w}. Puedes pedir otro horario.",
      apptMoved: "El taller cambió tu cita: ahora es el {w}. Es tu horario de llegada; no garantiza atención inmediata.", appt_no_show: "El taller registró que no llegaste a tu cita del {w}. Puedes pedir otro horario.",
      apptAccept: "Aceptar esta hora", apptCancel: "Cancelar solicitud", apptCancelSure: "Sí, cancelar", apptAgain: "Pedir otro horario", apptChanged: "La solicitud cambió mientras respondías. Revisa arriba cómo quedó.", apptAnswerError: "No pudimos confirmar tu respuesta. Intenta otra vez o llama al 871 107 9931.",
      chatContactConflict: "No guardamos este número: ya teníamos uno más reciente, terminado en {n}. Si el correcto es el que escribiste, envíalo otra vez.",
      chatContactBad: "Revisa tu nombre y tu WhatsApp e intenta otra vez.", chatContactLimit: "Hay demasiados envíos por ahora. Tus datos siguen aquí; intenta más tarde o llama al 871 107 9931.",
      chatContactError: "No pudimos confirmar el envío. Tus datos siguen aquí; intenta otra vez o llama al 871 107 9931.",
      bot: "Intenta de nuevo en unos segundos.", wait: "Espera {s} s para enviar otra cotización.", sending: "Enviando solicitud…", sent: "Solicitud recibida. Taller Wolf se pondrá en contacto contigo.", sendError: "No pudimos recibir tu solicitud. Revisa los datos o escríbenos por WhatsApp.", sendLimited: "Hay un límite temporal de solicitudes. Intenta más tarde o escríbenos por WhatsApp.", sendUnconfirmed: "No pudimos confirmar el envío. Es posible que ya haya llegado; antes de intentarlo otra vez, escríbenos por WhatsApp.",
      mapTitle: "Mapa: Burocratas 515, Colonia Burócratas del Estado, 64380 Monterrey, N.L."
    },
    en: {
      dark: "Switch to dark mode", light: "Switch to light mode", toEn: "Switch language to English", toEs: "Switch language to Spanish",
      open: "Open now", closes: "closes at", closed: "Closed", opens: "opens", today: "today at", tomorrow: "tomorrow at", on: "on", at: "at",
      days: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      copied: "Address copied", saved: "Preference saved", savedMap: "Preference saved: map allowed", cleared: "Preferences cleared",
      req: "This field is required.", name: "Enter your name.", phone: "Enter a 10-digit phone number.", year: "Enter the year with 4 digits (2018).",
      km: "Numbers only (85000).", plates: "Enter the plate without symbols.", issue: "Describe the service or issue using at least 5 characters.", consent: "You need to accept the privacy notice to continue.",
      chatYou: "You: ", chatBot: "Assistant: ", chatTyping: "The assistant is typing", chatLeave: "Call or leave details", chatSending: "Sending details…",
      chatHandoff: "Someone from the shop can help you better with this. Call the shop or leave your details.",
      chatOff: "The assistant is not available right now. You can call the shop or leave your details.",
      chatLimit: "You have reached the message limit for now. Your text is still here; try later or contact the shop.",
      chatError: "We could not confirm delivery. Your message is still here; check your connection and try again, or contact the shop.",
      chatSaved: "We received your details. Someone from the shop will message you on WhatsApp.", chatMore: "Your message reached the shop. Someone will message you on WhatsApp.",
      chatPhone: "Enter a WhatsApp number with 10 to 15 digits.", chatConsent: "Accept the use of your details so we can contact you.",
      bookChoose: "Choose a time", bookLoading: "Loading times…", bookEmpty: "No times are available that day. Try another date.", bookDate: "Choose a date within the next 30 days.",
      bookTimesError: "We could not load the times. Choose the date again or contact the shop.", bookPick: "Choose a day and time.", bookSending: "Holding your time…",
      bookTaken: "That time was just taken. Choose another; your details are still here.", bookError: "We could not confirm delivery. Your details are still here; try again or call 871 107 9931.",
      bookUnknown: "We could not open the form. Request your appointment on the booking page or contact the shop.", bookPage: "Go to Book a visit", apptOther: "There is already an active appointment in this browser: it is the one above. To request another, use the booking page or contact the shop.",
      bookOff: "We can’t hold times here right now. Leave your WhatsApp and the shop will message you.", bookDone: "We received your appointment request. The shop’s answer will appear above, in this chat: open it again from this same browser to see it.",
      appt_pending: "Request for {w}: the shop still has to approve it. It is not confirmed yet.", apptInReview: "Your request for {w} is under review. It is not confirmed yet.",
      appt_proposed: "The shop suggests another time: {w}. It will be confirmed once you accept it.", appt_confirmed: "Your appointment is confirmed for {w}. This is your arrival time; it does not guarantee immediate service.",
      appt_scheduled: "Your appointment is scheduled for {w}. It is not confirmed yet.",
      appt_rejected: "The shop can’t see you on {w}. You can request another time.", appt_withdrawn: "You cancelled your request for {w}.", appt_expired: "Your request for {w} expired without being confirmed. You can request another time.", appt_cancelled: "The shop cancelled the appointment on {w}. You can request another time.",
      apptMoved: "The shop changed your appointment: it is now {w}. This is your arrival time; it does not guarantee immediate service.", appt_no_show: "The shop recorded that you did not arrive for your appointment on {w}. You can request another time.",
      apptAccept: "Accept this time", apptCancel: "Cancel request", apptCancelSure: "Yes, cancel", apptAgain: "Request another time", apptChanged: "The request changed while you were answering. Check its status above.", apptAnswerError: "We could not confirm your answer. Try again or call 871 107 9931.",
      chatContactConflict: "We did not save this number: we already had a more recent one ending in {n}. If the one you typed is correct, send it again.",
      chatContactBad: "Check your name and WhatsApp number and try again.", chatContactLimit: "There are too many submissions right now. Your details are still here; try later or call 871 107 9931.",
      chatContactError: "We could not confirm delivery. Your details are still here; try again or call 871 107 9931.",
      bot: "Please try again in a few seconds.", wait: "Wait {s} s before sending another quote.", sending: "Sending request…", sent: "Request received. Taller Wolf will contact you.", sendError: "We could not receive your request. Check the details or message us on WhatsApp.", sendLimited: "There is a temporary request limit. Try again later or message us on WhatsApp.", sendUnconfirmed: "We could not confirm delivery. Your request may have arrived; please message us on WhatsApp before trying again.",
      mapTitle: "Map: Burocratas 515, Colonia Burócratas del Estado, 64380 Monterrey, N.L."
    }
  };
  var lang = store.get("tw-lang") === "en" ? "en" : "es";
  var t = function (k) { return T[lang][k]; };

  /* ---------- Avisos ---------- */
  function toast(msg) {
    var box = $("#toasts");
    if (!box) return;
    var el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.classList.add("out"); }, 2400);
    setTimeout(function () { el.remove(); }, 2800);
  }

  /* ---------- Idioma ---------- */
  var EN = window.TW_EN || {};
  var langListeners = [];
  function applyLang(next) {
    lang = next;
    root.lang = lang === "en" ? "en" : "es-MX";
    root.classList.toggle("lang-en", lang === "en");
    $$("[data-i18n]").forEach(function (el) {
      if (el.__es === undefined) el.__es = el.innerHTML;
      var k = el.getAttribute("data-i18n");
      el.innerHTML = lang === "en" && EN[k] != null ? EN[k] : el.__es;
    });
    [["data-i18n-ph", "placeholder"], ["data-i18n-aria", "aria-label"]].forEach(function (pair) {
      $$("[" + pair[0] + "]").forEach(function (el) {
        var store_ = "__es_" + pair[1];
        if (el[store_] === undefined) el[store_] = el.getAttribute(pair[1]);
        var k = el.getAttribute(pair[0]);
        el.setAttribute(pair[1], lang === "en" && EN[k] != null ? EN[k] : el[store_]);
      });
    });
    $$("[data-lang]").forEach(function (el) { el.hidden = el.getAttribute("data-lang") !== lang; });
    $$("[data-lang-toggle]").forEach(function (b) { b.setAttribute("aria-label", lang === "en" ? t("toEs") : t("toEn")); });
    syncThemeToggles();
    langListeners.forEach(function (fn) { fn(); });
    root.classList.remove("i18n-pending");
  }
  $$("[data-lang-toggle]").forEach(function (b) {
    b.addEventListener("click", function () {
      var next = lang === "en" ? "es" : "en";
      store.set("tw-lang", next);
      applyLang(next);
    });
  });

  /* ---------- Tema ---------- */
  function syncThemeToggles() {
    var dark = root.getAttribute("data-theme") === "dark";
    $$("[data-theme-toggle]").forEach(function (b) {
      b.setAttribute("aria-checked", dark ? "true" : "false");
      b.setAttribute("aria-label", dark ? t("light") : t("dark"));
    });
  }
  function setTheme(v) {
    root.classList.add("theme-anim");
    root.setAttribute("data-theme", v);
    store.set("tw-theme", v);
    syncThemeToggles();
    clearTimeout(setTheme._t);
    setTheme._t = setTimeout(function () { root.classList.remove("theme-anim"); }, 500);
  }
  $$("[data-theme-toggle]").forEach(function (b) {
    b.addEventListener("click", function () { setTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark"); });
  });

  /* ---------- Onda al hacer clic ---------- */
  document.addEventListener("pointerdown", function (e) {
    var b = e.target.closest && e.target.closest(".btn");
    if (!b || reduceMotion) return;
    var r = b.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2.2, dot = document.createElement("span");
    dot.className = "ripple-dot";
    dot.style.width = dot.style.height = size + "px";
    dot.style.left = (e.clientX - r.left - size / 2) + "px";
    dot.style.top = (e.clientY - r.top - size / 2) + "px";
    b.appendChild(dot);
    setTimeout(function () { dot.remove(); }, 650);
  });

  /* ---------- Lobo ----------
     Al pasar el mouse: el lobo crece lento, los ojos se encienden en rojo y sale humo
     (una ráfaga y luego humo continuo mientras el mouse siga encima).
     Anti-abuso: no puede volver a empezar mientras quede un solo rastro de humo. */
  // Foto de humo hecha con ChatGPT (blanco sobre negro). Se pueden agregar más: humo-2.webp, humo-3.webp…
  var PHOTOS = { smoke: ["assets/humo/humo-1.webp"] };
  var CROP = { x: 195, y: 55, w: 430, h: 530 };              // recorte del logo que se muestra
  var EYES = [                                                // en píxeles del logo original
    { side: -1, center: [365.2, 294.6], outer: [354.5, 286.0], angle: 29 },
    { side: 1, center: [458.6, 296.0], outer: [470.4, 288.0], angle: 24 }
  ];
  var pct = function (p) { return [(p[0] - CROP.x) / CROP.w * 100, (p[1] - CROP.y) / CROP.h * 100]; };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };

  function spawnPuff(wolf, ei, delay, ember) {
    var eye = EYES[ei], layer = $(".wolf-smoke", wolf), w = wolf.getBoundingClientRect().width, big = w > 140;
    var outline = $('.rim[data-eye="' + (ei ? "r" : "l") + '"]', wolf);
    var src;
    if (outline && outline.getTotalLength) {                // cualquier punto de la orilla del ojo
      var q = outline.getPointAtLength(Math.random() * outline.getTotalLength());
      src = [q.x, q.y];
    } else src = eye.center;
    var at = pct(src);
    var ang = (eye.angle + 8 + rnd(-8, 10)) * Math.PI / 180;   // diagonal hacia arriba y hacia afuera
    var dist = w * rnd(.16, .38);
    var dx = eye.side * Math.cos(ang) * dist, dy = -Math.sin(ang) * dist;
    var p = document.createElement("span");
    var sprite = PHOTOS.smoke.length ? PHOTOS.smoke[Math.floor(Math.random() * PHOTOS.smoke.length)] : null;
    var sw, sh;
    if (sprite) {
      // Banda de humo horizontal: piezas anchas y bajitas, acostadas, que se abren hacia los lados.
      // La imagen es una voluta en diagonal; al estirarla a 3:1 su diagonal queda a ~18°,
      // así que se gira ese ángulo (espejo incluido) para dejarla casi horizontal.
      var fx = Math.random() < .5 ? -1 : 1;
      sw = Math.max(big ? 80 : 16, w * rnd(.26, .46)); sh = sw / rnd(1.5, 2.2);
      p.className = "puff sprite";
      p.style.setProperty("--img", "url(\"" + new URL(sprite, document.baseURI).href + "\")");   // ruta completa (si no, se resuelve desde assets/)
      p.style.setProperty("--fx", fx);
      p.style.setProperty("--rot", (fx * 18 + rnd(-9, 9)).toFixed(0) + "deg");
      var mid = Math.random() < .18;                       // algunas piezas cruzan entre los dos ojos
      at = mid ? pct([(EYES[0].center[0] + EYES[1].center[0]) / 2 + rnd(-10, 10), (EYES[0].center[1] + EYES[1].center[1]) / 2 + rnd(-4, 3)])
               : pct([eye.center[0] + eye.side * rnd(-4, 26), eye.center[1] + rnd(-11, 9)]);   // alrededor del ojo, hacia afuera
      dx = eye.side * w * rnd(.05, .14); dy = -w * rnd(0, .025); dist = 0;   // se abre hacia los lados, casi sin subir
      if (mid) dx *= .35;
    } else {
      var size = Math.max(big ? 9 : 2.5, w * rnd(.03, .065));
      sw = size * 2.1; sh = size;
      p.className = "puff";
      p.style.setProperty("--rot", (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + "deg");
      p.style.setProperty("--pc", ember ? "255, 96, 60" : "var(--smoke)");
    }
    p.style.left = at[0] + "%";
    p.style.top = at[1] + "%";
    p.style.setProperty("--w", sw.toFixed(1) + "px");
    p.style.setProperty("--h", sh.toFixed(1) + "px");
    p.style.setProperty("--spin", rnd(-12, 12).toFixed(0) + "deg");
    p.style.setProperty("--mx", (dx * .5 + eye.side * rnd(-.02, .02) * w).toFixed(1) + "px");
    p.style.setProperty("--my", (dy * .5).toFixed(1) + "px");
    p.style.setProperty("--tx", dx.toFixed(1) + "px");
    p.style.setProperty("--ty", (dy - dist * .18).toFixed(1) + "px");   // al final sube un poco más
    p.style.setProperty("--o", (ember ? .6 : sprite ? rnd(.6, .9) : rnd(.42, .72)).toFixed(2));
    var dur = sprite ? rnd(3, 4.6) : rnd(1.8, 2.8);
    if (sprite) { p.style.setProperty("--o", rnd(.22, .42).toFixed(2)); p.style.setProperty("--spin", rnd(-7, 7).toFixed(0) + "deg"); }
    p.style.setProperty("--d", dur.toFixed(2) + "s");
    p.style.setProperty("--delay", delay.toFixed(2) + "s");
    wolf._live = (wolf._live || 0) + 1;
    var gone = false;
    var finishPuff = function () {
      if (gone) return;
      gone = true;
      layer.removeChild(p);
      wolf._live--;
      checkDone(wolf);
    };
    p.addEventListener("animationend", finishPuff);
    setTimeout(finishPuff, (delay + dur) * 1000 + 800);    // por si el navegador no avisa el final
    layer.appendChild(p);
  }
  function checkDone(wolf) {
    if (wolf._emitting || wolf._live > 0) return;
    wolf.classList.remove("awake");
    wolf._busy = false;
  }
  // holdMs: cuánto dura el humo continuo cuando no hay mouse (carga de la portada o toque en celular)
  function wake(wolf, holdMs) {
    if (wolf._busy) return;                      // todavía queda humo: se ignora
    wolf._busy = true;
    wolf._live = 0;
    wolf.classList.add("awake");
    if (reduceMotion) { setTimeout(function () { wolf.classList.remove("awake"); wolf._busy = false; }, 1500); return; }
    var big = wolf.getBoundingClientRect().width > 140;
    // ráfaga inicial
    var cloud = PHOTOS.smoke.length > 0;
    for (var ei = 0; ei < 2; ei++) for (var i = 0; i < (cloud ? (big ? 7 : 3) : (big ? 18 : 6)); i++) spawnPuff(wolf, ei, rnd(0, cloud ? 1 : .6), i < 2);
    // humo continuo mientras siga el mouse encima (máximo 12 s)
    var until = performance.now() + (holdMs || 12000), tick = 0;
    wolf._emitting = true;
    clearInterval(wolf._timer);
    wolf._timer = setInterval(function () {
      var keep = performance.now() < until && (holdMs || wolf.classList.contains("hovering"));
      if (!keep) { clearInterval(wolf._timer); wolf._emitting = false; checkDone(wolf); return; }
      tick++;
      if (cloud && tick % 3) return;          // la nube se renueva más despacio
      if (big) { spawnPuff(wolf, 0, 0, false); spawnPuff(wolf, 1, 0, false); }
      else if (tick % 2 === 0) spawnPuff(wolf, tick % 4 === 0 ? 0 : 1, 0, false);
    }, 100);
  }
  $$("[data-wolf]").forEach(function (wolf) {
    wolf.addEventListener("mouseenter", function () { wolf.classList.add("hovering"); wake(wolf); });
    wolf.addEventListener("mouseleave", function () { wolf.classList.remove("hovering"); });
    wolf.addEventListener("touchstart", function () {
      wolf.classList.add("hovering");
      clearTimeout(wolf._lift);
      wolf._lift = setTimeout(function () { wolf.classList.remove("hovering"); }, 2600);
      wake(wolf, 2400);
    }, { passive: true });
    if (wolf.hasAttribute("data-autoplay")) setTimeout(function () { wake(wolf, 1600); }, 1100);
  });

  /* ---------- Scroll: header, volver arriba, WhatsApp flotante ---------- */
  var header = $("#header"), toTop = $("#to-top"), waFloat = $("#wa-float");
  function onScroll() {
    var y = window.scrollY, max = document.documentElement.scrollHeight - innerHeight;
    if (header) header.classList.toggle("scrolled", y > 8);
    if (toTop) { toTop.classList.toggle("show", y > 400); toTop.style.setProperty("--p", max > 0 ? Math.min(1, y / max) : 0); }
  }
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  if (toTop) toTop.addEventListener("click", function () { scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }); });
  if (waFloat) setTimeout(function () { waFloat.classList.add("show"); }, 900);

  /* ---------- Menú móvil ---------- */
  var menuBtn = $("#menu-btn"), sheet = $("#sheet");
  function closeMenu() {
    if (!sheet || !menuBtn) return;
    sheet.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
    menuBtn.querySelector("use").setAttribute("href", "#i-menu");
  }
  if (menuBtn && sheet) {
    menuBtn.addEventListener("click", function () {
      var open = !sheet.classList.contains("open");
      sheet.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      menuBtn.querySelector("use").setAttribute("href", open ? "#i-x" : "#i-menu");
    });
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeMenu(); });

  /* ---------- Aparición al hacer scroll ---------- */
  var reveals = $$(".reveal");
  if ("IntersectionObserver" in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.1, rootMargin: "0px 0px -30px 0px" });
    reveals.forEach(function (el) { io.observe(el); });
  } else reveals.forEach(function (el) { el.classList.add("in"); });

  /* ---------- Cifras que cuentan ---------- */
  var counters = $$("[data-count]");
  if (counters.length && "IntersectionObserver" in window && !reduceMotion) {
    var co = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        co.unobserve(en.target);
        var el = en.target, end = +el.getAttribute("data-count"), t0 = performance.now(), dur = 1600;
        (function tick(now) {
          var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
          el.textContent = Math.round(end * e).toLocaleString("en-US");
          if (k < 1) requestAnimationFrame(tick);
        })(t0);
      });
    }, { threshold: 0.6 });
    counters.forEach(function (c) { co.observe(c); });
  }

  /* ---------- Brillo que sigue al mouse ---------- */
  document.addEventListener("pointermove", function (e) {
    var c = e.target.closest && e.target.closest(".card");
    if (!c) return;
    var r = c.getBoundingClientRect();
    c.style.setProperty("--mx", (e.clientX - r.left) + "px");
    c.style.setProperty("--my", (e.clientY - r.top) + "px");
  });

  /* ---------- Portada: los puntos del pizarrón se iluminan alrededor del mouse ---------- */
  var hero = $(".hero"), decor = $(".decor");
  if (hero && decor && window.matchMedia && matchMedia("(hover: hover)").matches && !reduceMotion) {
    var sx = 0, sy = 0, tx = 0, ty = 0, raf = 0;
    var follow = function () {
      sx += (tx - sx) * .14; sy += (ty - sy) * .14;           // sigue al mouse con suavidad
      decor.style.setProperty("--sx", sx.toFixed(1) + "px");
      decor.style.setProperty("--sy", sy.toFixed(1) + "px");
      raf = Math.abs(tx - sx) + Math.abs(ty - sy) > .5 ? requestAnimationFrame(follow) : 0;
    };
    hero.addEventListener("pointermove", function (e) {
      var r = hero.getBoundingClientRect();
      tx = e.clientX - r.left; ty = e.clientY - r.top;
      if (!decor.style.getPropertyValue("--spot-on")) { sx = tx; sy = ty; }
      decor.style.setProperty("--spot-on", "1");
      if (!raf) raf = requestAnimationFrame(follow);
    });
    hero.addEventListener("pointerleave", function () { decor.style.setProperty("--spot-on", "0"); });
  }

  /* ---------- WhatsApp: mensajes prellenados (siempre en español, los lee el taller) ---------- */
  var WA = "https://wa.me/528711079931";
  var waLink = function (text) { return WA + "?text=" + encodeURIComponent(text); };
  $$(".js-wa[data-msg]").forEach(function (a) { a.href = waLink(a.getAttribute("data-msg")); });
  $$("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });

  /* ---------- Servicios: ventana emergente ---------- */
  var modal = $("#service-modal");
  if (modal && modal.showModal) {
    var closeModal = function () {
      if (!modal.open || modal.classList.contains("closing")) return;
      modal.classList.add("closing");
      setTimeout(function () { modal.classList.remove("closing"); modal.close(); }, reduceMotion ? 0 : 210);
    };
    $$(".service").forEach(function (c) {
      c.addEventListener("click", function () {
        var img = $("#m-img");
        img.src = c.getAttribute("data-img");
        img.style.animation = "none"; void img.offsetWidth; img.style.animation = "";
        $("#m-title").textContent = $(".svc-title", c).textContent;
        $("#m-desc").textContent = $(".svc-desc", c).textContent;
        $("#m-cta").href = waLink("Hola Taller Wolf, quiero cotizar: " + c.getAttribute("data-wa") + ".");
        modal.showModal();
      });
    });
    modal.addEventListener("click", function (e) { if (e.target === modal || e.target.closest("[data-close]")) closeModal(); });
    modal.addEventListener("cancel", function (e) { e.preventDefault(); closeModal(); });
    $("#m-cta").addEventListener("click", function () { setTimeout(closeModal, 150); });
  }

  /* ---------- Proceso: se llena paso por paso, a su propio ritmo ---------- */
  var steps = $("#steps");
  if (steps) {
    var nodes = $$(".step .n", steps), items = $$(".step", steps), line = $(".steps-line", steps), fill = $(".steps-fill", steps);
    var fracs = [];
    var layout = function () {
      var base = steps.getBoundingClientRect();
      var c = nodes.map(function (n) { var r = n.getBoundingClientRect(); return [r.left + r.width / 2 - base.left, r.top + r.height / 2 - base.top]; });
      var horizontal = Math.abs(c[0][1] - c[c.length - 1][1]) < 4;
      steps.classList.toggle("horizontal", horizontal);
      var a = horizontal ? 0 : 1, len = c[c.length - 1][a] - c[0][a];
      fracs = c.map(function (p) { return len ? (p[a] - c[0][a]) / len : 0; });
      line.style.left = (horizontal ? c[0][0] : c[0][0] - 1) + "px";
      line.style.top = (horizontal ? c[0][1] - 1 : c[0][1]) + "px";
      line.style.width = (horizontal ? len : 2) + "px";
      line.style.height = (horizontal ? 2 : len) + "px";
      line.style.right = line.style.bottom = "auto";
    };
    layout();
    addEventListener("resize", layout);
    var play = function () {
      var PAUSE = 420, SEG = 900, i = 0;
      var ease = function (x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
      var light = function (k) { items[k].classList.add("lit"); };
      var next = function () {
        light(i);
        if (i === items.length - 1) { setTimeout(function () { steps.classList.add("done"); }, 600); return; }
        var from = fracs[i], to = fracs[i + 1];
        setTimeout(function () {
          var t0 = performance.now();
          (function frame(now) {
            var k = Math.min(1, (now - t0) / SEG);
            fill.style.setProperty("--p", (from + (to - from) * ease(k)).toFixed(4));
            if (k < 1) requestAnimationFrame(frame); else { i++; next(); }
          })(t0);
        }, PAUSE);
      };
      next();
    };
    if (reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach(function (li) { li.classList.add("lit"); }); fill.style.setProperty("--p", 1); steps.classList.add("done");
    } else {
      var so = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { so.disconnect(); setTimeout(play, 350); }
      }, { threshold: 0.45 });
      so.observe(steps);
    }
  }

  /* ---------- Abierto / cerrado (hora de Monterrey) ---------- */
  var status = $("#status"), statusText = $("#status-text");
  // Horario y dirección los manda el sistema (loadBusiness). Lo escrito aquí y en el HTML es el respaldo si no contesta.
  var HOURS = { 1: [[9, 19]], 2: [[9, 19]], 3: [[9, 19]], 4: [[9, 19]], 5: [[9, 19]], 6: [[9, 15]] }, business = null;
  var fmt = function (h) {
    var hour = Math.floor(h), minute = Math.round((h - hour) * 60);
    return (hour % 12 || 12) + ":" + (minute < 10 ? "0" : "") + minute + " " + (hour % 24 >= 12 ? "pm" : "am");
  };
  function nowMty() {
    var parts = {};
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: (business && business.timezone) || "America/Monterrey", weekday: "short", hour: "numeric", minute: "numeric", hour12: false })
        .formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    } catch (e) { return null; }
    return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday), h: (+parts.hour % 24) + (+parts.minute) / 60 };
  }
  function updateStatus() {
    var n = nowMty();
    if (!n) return;
    $$("#hours [data-days]").forEach(function (el) { el.classList.toggle("today", el.getAttribute("data-days").split(",").indexOf(String(n.day)) > -1); });
    if (!status || !statusText) return;
    var today = HOURS[n.day] || [], now = today.filter(function (r) { return n.h >= r[0] && n.h < r[1]; })[0], later = today.filter(function (r) { return n.h < r[0]; })[0];
    status.classList.toggle("open", !!now);
    if (now) { statusText.innerHTML = "<strong>" + t("open") + "</strong> · " + t("closes") + " " + fmt(now[1]); return; }
    var label;
    if (later) label = t("today") + " " + fmt(later[0]);
    else {
      var d = n.day, tries = 0;
      do { d = (d + 1) % 7; } while (!HOURS[d] && ++tries < 7);
      if (!HOURS[d]) { statusText.innerHTML = "<strong>" + t("closed") + "</strong>"; return; }
      label = d === (n.day + 1) % 7 ? t("tomorrow") + " " + fmt(HOURS[d][0][0]) : t("on") + " " + t("days")[d] + " " + t("at") + " " + fmt(HOURS[d][0][0]);
    }
    statusText.innerHTML = "<strong>" + t("closed") + "</strong> · " + t("opens") + " " + label;
  }
  langListeners.push(updateStatus);
  setInterval(updateStatus, 60000);

  /* ---------- Dirección y horario de Reymen: los mismos que usan las citas, el chat y los PDF ---------- */
  /** Días seguidos con el mismo horario, juntos y empezando en lunes. */
  function hourGroups(language, withClosed) {
    var names = T[language].days, to = language === "en" ? " to " : " a ", and = language === "en" ? " and " : " y ", groups = [];
    [1, 2, 3, 4, 5, 6, 0].forEach(function (day, position) {
      var text = (HOURS[day] || []).map(function (r) { return fmt(r[0]) + to + fmt(r[1]); }).join(and);
      if (!text && !withClosed) return;
      var last = groups[groups.length - 1];
      if (last && last.text === text && last.end === position - 1) { last.end = position; last.days.push(day); }
      else groups.push({ end: position, days: [day], text: text });
    });
    return groups.map(function (g) {
      var name = names[g.days[0]] + (g.days.length > 1 ? to + names[g.days[g.days.length - 1]] : "");
      return { days: g.days, name: name.charAt(0).toUpperCase() + name.slice(1), text: g.text || (language === "en" ? "Closed" : "Cerrado") };
    });
  }
  function renderBusiness() {
    if (!business) return;
    if (business.address) {
      $$("[data-biz=address]").forEach(function (el) { el.textContent = business.address; });
      var copy = $("#copy-address");
      if (copy) { copy.textContent = business.address; copy.setAttribute("data-copy", business.address); }
      $$("[data-biz-map]").forEach(function (el) { el.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(business.address); });
    }
    if (business.hasHours) {
      $$("[data-biz=hours]").forEach(function (el) {
        el.textContent = hourGroups(el.getAttribute("data-biz-lang") || lang).map(function (g) { return g.name + ", " + g.text; }).join(" · ") + ".";
      });
      // Pie: la primera línea lleva todo el horario agrupado y las demás se retiran.
      $$("[data-i18n='f.h1'], [data-biz-foot]").forEach(function (first) {
        first.removeAttribute("data-i18n"); first.setAttribute("data-biz-foot", "");
        var list = first.parentNode;
        $$("[data-i18n='f.h2'], [data-biz-extra]", list).forEach(function (el) { el.remove(); });
        hourGroups(lang).forEach(function (g, i) {
          var line = g.name + ", " + g.text;
          if (!i) { first.textContent = line; return; }
          var li = document.createElement("li"); li.setAttribute("data-biz-extra", ""); li.textContent = line; list.appendChild(li);
        });
      });
      var table = $("#hours");
      if (table) {
        table.textContent = "";
        hourGroups(lang, true).forEach(function (g) {
          [g.name, g.text].forEach(function (text) { var cell = document.createElement("span"); cell.setAttribute("data-days", g.days.join(",")); cell.textContent = text; table.appendChild(cell); });
        });
      }
    }
    // Para buscadores: los mismos datos en la ficha estructurada.
    var ld = $("#ld-business");
    if (ld) try {
      var data = JSON.parse(ld.textContent), DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      var iso = function (h) { var m = Math.round(h * 60); return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2); };
      if (business.address) data.address = business.address;
      if (business.hasHours) {
        delete data.openingHours;
        data.openingHoursSpecification = [];
        Object.keys(HOURS).forEach(function (d) { HOURS[d].forEach(function (r) { data.openingHoursSpecification.push({ "@type": "OpeningHoursSpecification", dayOfWeek: DAY[d], opens: iso(r[0]), closes: iso(r[1]) }); }); });
      }
      ld.textContent = JSON.stringify(data);
    } catch (e) {}
    updateStatus();
  }
  langListeners.push(renderBusiness);
  function loadBusiness() {
    if (!window.fetch) return;
    fetch("/api/workshop/public/business").then(function (res) { return res.ok ? res.json() : null; }).then(function (data) {
      if (!data || typeof data !== "object") return;
      var hours = {};
      Object.keys(data.week || {}).forEach(function (day) { hours[day] = data.week[day].map(function (r) { return [r[0] / 60, r[1] / 60]; }); });
      business = { address: data.address, timezone: data.timezone, hasHours: Object.keys(hours).length > 0 };
      if (business.hasHours) HOURS = hours;
      renderBusiness();
      var frame = map && map.querySelector("iframe");
      if (frame && business.address) { frame.remove(); loadMap(); }
    }).catch(function () { /* Sin respuesta se queda lo que trae la página. */ });
  }

  /* ---------- Copiar dirección ---------- */
  var copyBtn = $("#copy-address");
  if (copyBtn) copyBtn.addEventListener("click", function () {
    var text = copyBtn.getAttribute("data-copy");
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { toast(t("copied")); }, function () { toast(text); });
    else toast(text);
  });

  /* ---------- Cookies y mapa ---------- */
  var cookie = $("#cookie"), map = $("#map");
  // Con el código postal (64380) Google ubica la dirección exacta y pone su pin rojo.
  var MAP_Q = "Burocratas%20515%2C%20Bur%C3%B3cratas%20del%20Estado%2C%2064380%20Monterrey%2C%20N.L.";
  function loadMap() {
    if (!map || map.querySelector("iframe")) return;
    var f = document.createElement("iframe");
    f.title = business && business.address ? (lang === "en" ? "Map: " : "Mapa: ") + business.address : t("mapTitle");
    f.src = "https://www.google.com/maps?q=" + (business && business.address ? encodeURIComponent(business.address) : MAP_Q) + "&z=17&hl=" + (lang === "en" ? "en" : "es") + "&output=embed";
    f.loading = "lazy";
    f.referrerPolicy = "strict-origin-when-cross-origin";
    map.innerHTML = "";
    map.appendChild(f);
  }
  function setConsent(v) { store.set("tw-consent", v); if (cookie) cookie.hidden = true; if (v === "all") loadMap(); }
  var consent = store.get("tw-consent");
  if (consent === "all") loadMap();
  loadBusiness();
  if (cookie && !consent) setTimeout(function () { cookie.hidden = false; }, 1200);
  $$("[data-consent]").forEach(function (b) {
    b.addEventListener("click", function () { var v = b.getAttribute("data-consent"); setConsent(v); toast(v === "all" ? t("savedMap") : t("saved")); });
  });
  $$("[data-allow-map]").forEach(function (b) { b.addEventListener("click", function () { setConsent("all"); }); });
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("[data-reset-consent]")) return;
    store.del("tw-consent"); toast(t("cleared")); if (cookie) cookie.hidden = false;
  });

  /* Accessible service tabs on the homepage. */
  var needTabs = $$("[data-need-tab]");
  function selectNeed(tab, focus) {
    needTabs.forEach(function (item) {
      var active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      document.getElementById(item.getAttribute("aria-controls")).hidden = !active;
    });
    if (focus) tab.focus();
  }
  needTabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () { selectNeed(tab, false); });
    tab.addEventListener("keydown", function (event) {
      var next = index;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % needTabs.length;
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index + needTabs.length - 1) % needTabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = needTabs.length - 1;
      else return;
      event.preventDefault();
      selectNeed(needTabs[next], true);
    });
  });

  /* Shared searchable make/model controls for quotes and arrival bookings. */
  if ($("#quote-form") || $("#arrival-form")) {
    var vehicleCatalog = window.TW_VEHICLES || {}, makeList = $("#vehicle-makes"), modelList = $("#vehicle-models");
    function closePicker(input, list) { list.hidden = true; input.setAttribute("aria-expanded", "false"); }
    function showPicker(input, list, options, choose) {
      var term = input.value.trim().toLocaleLowerCase();
      list.replaceChildren();
      options.filter(function (option) { return option.toLocaleLowerCase().includes(term); }).slice(0, 40).forEach(function (option) {
        var button = document.createElement("button"); button.type = "button"; button.className = "vehicle-picker-option"; button.setAttribute("role", "option"); button.textContent = option;
        button.addEventListener("mousedown", function (event) { event.preventDefault(); });
        button.addEventListener("click", function () { input.value = option; choose(); closePicker(input, list); input.focus(); });
        list.appendChild(button);
      });
      if (!list.children.length) { var note = document.createElement("span"); note.className = "vehicle-picker-empty"; note.textContent = options.length ? (lang === "es" ? "Puedes escribir una opción nueva" : "You can type a new option") : (lang === "es" ? "Selecciona primero la marca" : "Choose a make first"); list.appendChild(note); }
      list.hidden = false; input.setAttribute("aria-expanded", "true");
    }
    var selectedMake = $("#f-marca").value.trim();
    var updateModels = function () {
      var current = $("#f-marca").value.trim();
      var match = Object.keys(vehicleCatalog).find(function (make) { return make.toLowerCase() === current.toLowerCase(); }) || "";
      if (selectedMake !== current) { $("#f-modelo").value = ""; selectedMake = current; }
      closePicker($("#f-modelo"), modelList);
      return match ? vehicleCatalog[match] : [];
    };
    var makeInput = $("#f-marca"), modelInput = $("#f-modelo");
    makeInput.addEventListener("input", function () { updateModels(); showPicker(makeInput, makeList, Object.keys(vehicleCatalog), updateModels); });
    modelInput.addEventListener("input", function () { showPicker(modelInput, modelList, updateModels(), function () {}); });
    [[makeInput, makeList, function () { return Object.keys(vehicleCatalog); }, updateModels], [modelInput, modelList, updateModels, function () {}]].forEach(function (picker) {
      var input = picker[0], list = picker[1], options = picker[2], choose = picker[3];
      input.addEventListener("focus", function () { showPicker(input, list, options(), choose); });
      input.addEventListener("keydown", function (event) { if (event.key === "Escape") closePicker(input, list); });
      input.addEventListener("blur", function () { setTimeout(function () { closePicker(input, list); }, 180); });
      input.parentNode.querySelector(".vehicle-picker-toggle").addEventListener("click", function () { if (list.hidden) { showPicker(input, list, options(), choose); input.focus(); } else closePicker(input, list); });
    });
    updateModels();
  }

  /* ---------- Formulario de cotización ---------- */
  var form = $("#quote-form");
  if (form) {
    var requestedService = new URLSearchParams(location.search).get("service");
    var serviceOption = (window.TW_SERVICES || {})[requestedService];
    if (serviceOption && $("#f-falla")) $("#f-falla").value = serviceOption[lang];
    var fields = { nombre: "nombre", telefono: "telefono", marca: "marca", modelo: "modelo", anio: "anio", placas: "placas", kilometraje: "km", falla: "falla" };
    var maxYear = new Date().getFullYear() + 1, LIMIT_MS = 30000, MIN_FILL_MS = 3000, openedAt = Date.now();
    var fieldInput = function (k) { return document.getElementById("f-" + fields[k]); };
    var clean = function (s) { return s.replace(/[\u0000-\u001f\u007f<>{}]/g, "").trim().replace(/\s+/g, " "); };
    var value = function (k) { return clean(fieldInput(k).value); };
    var check = function (k) {
      var v = value(k), msg = "";
      if (!v) { if (k !== "placas" && k !== "kilometraje") msg = t("req"); }
      else if (k === "nombre" && v.length < 2) msg = t("name");
      else if (k === "telefono" && (v.replace(/\D/g, "").length < 10 || v.replace(/\D/g, "").length > 15)) msg = t("phone");
      else if (k === "anio" && (!/^\d{4}$/.test(v) || +v < 1950 || +v > maxYear)) msg = t("year");
      else if (k === "kilometraje" && !/^\d[\d.,]*$/.test(v)) msg = t("km");
      else if (k === "placas" && !/^[A-Za-z0-9 -]{4,12}$/.test(v)) msg = t("plates");
      else if (k === "falla" && v.length < 5) msg = t("issue");
      var el = fieldInput(k), err = document.getElementById("e-" + fields[k]);
      el.setAttribute("aria-invalid", msg ? "true" : "false");
      if (msg) el.setAttribute("aria-describedby", err.id); else el.removeAttribute("aria-describedby");
      err.textContent = msg;
      return !msg;
    };
    Object.keys(fields).forEach(function (k) {
      fieldInput(k).addEventListener("blur", function () { if (this.value) check(k); });
      fieldInput(k).addEventListener("input", function () { if (this.getAttribute("aria-invalid") === "true") check(k); });
    });
    // al cambiar de idioma, los errores visibles se vuelven a escribir en el idioma nuevo
    langListeners.push(function () { Object.keys(fields).forEach(function (k) { if (fieldInput(k).getAttribute("aria-invalid") === "true") check(k); }); });
    var consentBox = $("#f-consent"), consentErr = $("#e-consent");
    var submitButton = form.querySelector('button[type="submit"]'), status = $("#quote-status"), successPanel = $("#quote-success");
    $("#quote-again").addEventListener("click", function () { successPanel.hidden = true; form.hidden = false; status.hidden = true; form.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "start" }); $("#f-nombre").focus({ preventScroll: true }); });
    var requestKey = null, requestSignature = null, pending = false;
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (pending) return;
      if ($("#f-web").value || Date.now() - openedAt < MIN_FILL_MS) { toast(t("bot")); return; }
      var bad = null;
      Object.keys(fields).forEach(function (k) { if (!check(k) && !bad) bad = fieldInput(k); });
      consentErr.textContent = consentBox.checked ? "" : t("consent");
      if (bad) { bad.focus(); return; }
      if (!consentBox.checked) { consentBox.focus(); return; }
      var last = +(store.get("tw-last-send") || 0), wait = LIMIT_MS - (Date.now() - last);
      if (wait > 0) { toast(t("wait").replace("{s}", Math.ceil(wait / 1000))); return; }
      if (!window.crypto || !window.crypto.randomUUID) { status.hidden = false; status.textContent = t("sendError"); return; }
      var payload = { name: value("nombre"), phone: value("telefono"), marca: value("marca"), modelo: value("modelo"), anio: Number(value("anio")), placas: value("placas") || null, kilometraje: value("kilometraje") ? Number(value("kilometraje").replace(/[^\d]/g, "")) : null, servicioFalla: value("falla"), consent: true, maintenanceConsent: $("#f-maintenance-consent").checked, website: $("#f-web").value };
      var signature = JSON.stringify(payload);
      if (signature !== requestSignature) { requestKey = window.crypto.randomUUID(); requestSignature = signature; }
      pending = true;
      submitButton.disabled = true;
      status.hidden = false;
      status.textContent = t("sending");
      try {
        var body = JSON.stringify(Object.assign({ requestKey: requestKey }, new URLSearchParams(location.search).get("source") === "smartcard" ? { source: "smartcard" } : {}, payload));
        var confirmed = false, rejected = false, rateLimited = false;
        // El mismo requestKey permite repetir una petición cuya respuesta se perdió sin crear otro lead.
        for (var attempt = 0; attempt < 2 && !confirmed && !rejected; attempt++) {
          try {
            var response = await fetch("/api/workshop/public/inquiries", {
              method: "POST", redirect: "error", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body
            });
            var result = await response.json().catch(function () { return null; });
            confirmed = response.ok && result && result.success === true;
            rateLimited = response.status === 429;
            rejected = response.status >= 400 && response.status < 500;
          } catch (error) { /* Es posible que el servidor haya guardado la solicitud antes de perder la respuesta. */ }
        }
        if (!confirmed) { status.textContent = t(rateLimited ? "sendLimited" : rejected ? "sendError" : "sendUnconfirmed"); return; }
        store.set("tw-last-send", String(Date.now()));
        requestKey = null;
        requestSignature = null;
        form.reset();
        updateModels();
        form.hidden = true;
        successPanel.hidden = false;
        successPanel.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "center" });
        successPanel.querySelector("h2").focus({ preventScroll: true });
      } catch (error) {
        status.textContent = t("sendUnconfirmed");
      } finally {
        pending = false;
        submitButton.disabled = false;
      }
    });
  }

  /* ---------- Chat: conversa con /api/public/chat y deja el WhatsApp en /api/public/leads ---------- */
  var chat = $("#chat");
  if (chat) {
    var fab = $("#chat-fab"), panel = $("#chat-panel"), log = $("#chat-log"), quick = $("#chat-quick"), foot = $("#chat-foot");
    var stream = $("#chat-scroll");
    var chatForm = $("#chat-form"), input = $("#chat-input"), chatSend = chatForm.querySelector("button"), alertBox = $("#chat-alert");
    var contact = $("#chat-contact"), contactSend = contact.querySelector('button[type="submit"]'), contactStatus = $("#chat-contact-status");
    var nameInput = $("#chat-name"), phoneInput = $("#chat-phone"), messageInput = $("#chat-message"), chatConsent = $("#chat-consent");
    var CHAT_KEY = "tw-chat", CHAT_TIMEOUT_MS = 45000, CHAT_KEEP = 60, chatBusy = false, contactBusy = false;

    var newSession = function () {
      return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    };
    // Dura lo que la pestaña. Se valida al leer: el contenido solo se usa como texto.
    // apptSid: sesión con la que se pidió la cita, si no es la de esta conversación.
    var chatState = { sid: "", apptSid: "", items: [], draft: "", contacted: false, pending: null, contactVersion: 0, apptSeen: "" };
    try {
      var kept = JSON.parse(sessionStorage.getItem(CHAT_KEY));
      if (kept && /^[a-f0-9]{32}$/.test(kept.sid)) {
        chatState.sid = kept.sid;
        if (/^[a-f0-9]{32}$/.test(kept.apptSid)) chatState.apptSid = kept.apptSid;
        chatState.draft = typeof kept.draft === "string" ? kept.draft.slice(0, 500) : "";
        chatState.contacted = kept.contacted === true;
        if (typeof kept.apptSeen === "string") chatState.apptSeen = kept.apptSeen;
        if (Number.isInteger(kept.contactVersion) && kept.contactVersion > 0) chatState.contactVersion = kept.contactVersion;
        if (kept.pending && /^[a-f0-9]{32}$/.test(kept.pending.id) && typeof kept.pending.text === "string") chatState.pending = { id: kept.pending.id, text: kept.pending.text };
        if (Array.isArray(kept.items)) chatState.items = kept.items.filter(function (i) {
          return i && (i.who === "me" || i.who === "bot") && (typeof i.text === "string" || (typeof i.key === "string" && typeof T.es[i.key] === "string"));
        }).slice(-CHAT_KEEP);
      }
    } catch (e) { /* sin almacenamiento, la conversación vive solo en esta página */ }
    if (!chatState.sid) {
      // Vuelve quien pidió una cita y cerró la pestaña: su sesión se recupera solo para ver, responder o cancelar esa cita.
      // Conversar y dejar datos empieza de nuevo: en el mismo navegador puede estar otra persona.
      try { var saved = JSON.parse(store.get("tw-appt")); if (saved && /^[a-f0-9]{32}$/.test(saved.sid) && saved.until > Date.now()) chatState.apptSid = saved.sid; else store.del("tw-appt"); } catch (e) {}
      chatState.sid = newSession();
    }
    var apptSession = function () { return chatState.apptSid || chatState.sid; };
    var keepChat = function () {
      chatState.items = chatState.items.slice(-CHAT_KEEP);
      try { sessionStorage.setItem(CHAT_KEY, JSON.stringify(chatState)); } catch (e) {}
    };

    // Todo mensaje entra como nodo de texto: lo que mande el servidor nunca se interpreta como HTML.
    var fillMsg = function (p, item) {
      var who = document.createElement("span");
      who.className = "chat-sr";
      who.textContent = t(item.who === "me" ? "chatYou" : "chatBot");
      p.textContent = "";
      p.appendChild(who);
      p.appendChild(document.createTextNode(item.key ? t(item.key) : item.text));
      if (item.who !== "bot" || typeof item.topic !== "string") return;
      var action = function (href, es, en) {
        var link = document.createElement("a");
        link.className = "chat-action";
        link.href = href;
        link.textContent = lang === "en" ? en : es;
        p.appendChild(link);
      };
      if (item.topic === "appointment") action("agendar.html", "Agendar cita", "Book a visit");
      if (item.topic === "location" || item.topic === "hours_location") {
        action("https://www.google.com/maps/search/?api=1&query=Burocratas%20515%2C%20Bur%C3%B3cratas%20del%20Estado%2C%2064380%20Monterrey%2C%20N.L.", "Cómo llegar", "Get directions");
      }
      if (item.topic.indexOf("service:") === 0 || ["quote", "services", "process"].includes(item.topic)) action("cotizar.html" + (item.topic.indexOf("service:") === 0 ? "?service=" + encodeURIComponent(item.topic.slice(8)) : ""), "Cotizar", "Get a quote");
      if (["hours", "location", "hours_location", "quote", "warranty"].includes(item.topic)) action("tel:+528711079931", "Llamar al taller", "Call the shop");
    };
    var shown = [];
    var showLatest = function () {
      var latest = log.lastElementChild;
      stream.scrollTop = latest ? latest.offsetTop - 8 : 0;
    };
    var draw = function (item) {
      var p = document.createElement("p");
      p.className = "msg " + item.who;
      fillMsg(p, item);
      log.appendChild(p);
      shown.push({ p: p, item: item });
      showLatest();
      return p;
    };
    var addMsg = function (item) { chatState.items.push(item); keepChat(); return draw(item); };

    var showAlert = function (key) {
      alertBox.textContent = "";
      alertBox.hidden = !key;
      if (!key) return;
      alertBox.setAttribute("data-key", key);
      var text = document.createElement("span"), leave = document.createElement("button");
      text.textContent = t(key);
      leave.type = "button";
      leave.textContent = t("chatLeave");
      leave.addEventListener("click", function () { openContact(false); });
      alertBox.appendChild(text);
      if (key === "bookUnknown" || key === "apptOther") {
        var page = document.createElement("a");
        page.href = "agendar.html";
        page.textContent = t("bookPage");
        alertBox.appendChild(page);
      }
      alertBox.appendChild(leave);
    };
    var setContactStatus = function (key, ending) {
      contactStatus.setAttribute("data-key", key || "");
      contactStatus.setAttribute("data-ending", ending || "");
      contactStatus.textContent = key ? t(key).replace("{n}", ending || "") : "";
    };
    /** Una cosa a la vez en la ventana: conversación, dejar el WhatsApp o pedir la cita. */
    var showView = function (view) {
      contact.hidden = view !== "contact";
      $("#chat-booking").hidden = view !== "booking";
      chatForm.hidden = foot.hidden = view !== "chat";
      if (view !== "chat") showAlert(null);
      stream.hidden = quick.hidden = view !== "chat";
      showLatest();
    };
    var showContact = function (open) { showView(open ? "contact" : "chat"); };
    // auto: lo abrió el chat y no la persona, así que se enfoca el título (no abre el teclado del celular).
    var openContact = function (auto) {
      if (input.value.trim() && !messageInput.value) messageInput.value = input.value;
      setContactStatus(null);
      showContact(true);
      if (!panel.hidden) (auto ? $("#chat-contact-title") : nameInput).focus();
    };
    // Los avisos ya visibles cambian con el idioma.
    langListeners.push(function () {
      shown.forEach(function (s) { fillMsg(s.p, s.item); });
      if (!alertBox.hidden) showAlert(alertBox.getAttribute("data-key"));
      setContactStatus(contactStatus.getAttribute("data-key"), contactStatus.getAttribute("data-ending"));
      $$(".chat-field-error", contact).forEach(function (e) { if (e.getAttribute("data-key")) e.textContent = t(e.getAttribute("data-key")); });
    });

    var setChat = function (open) {
      chat.classList.toggle("open", open);
      panel.hidden = !open;
      fab.setAttribute("aria-expanded", String(open));
      if (!open) { fab.focus(); return; }
      showLatest();
      refreshAppt();
      var touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
      (!contact.hidden ? $("#chat-contact-title") : !booking.hidden ? $("#chat-booking-title") : touch ? $("#chat-title") : input).focus();
    };
    fab.addEventListener("click", function () { setChat(panel.hidden); });
    $("#chat-close").addEventListener("click", function () { setChat(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) setChat(false); });

    // status 0: sin respuesta (red caída o tiempo agotado).
    var postJson = async function (url, body) {
      var control = new AbortController(), timer = setTimeout(function () { control.abort(); }, CHAT_TIMEOUT_MS);
      try {
        var res = await fetch(url, { method: "POST", redirect: "error", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: control.signal });
        return { status: res.status, data: await res.json().catch(function () { return null; }) };
      } catch (e) {
        return { status: 0, data: null };
      } finally {
        clearTimeout(timer);
      }
    };

    var send = async function (raw) {
      var text = (raw || "").trim().slice(0, 500);
      if (!text || chatBusy) return;
      chatBusy = true;
      showAlert(null);

      // Si la página se cierra a medio envío, el texto vuelve a aparecer al regresar.
      chatState.draft = text;
      // El mismo texto reintentado lleva el mismo identificador: si el primero sí llegó, el servidor no lo repite.
      if (!chatState.pending || chatState.pending.text !== text) chatState.pending = { id: newSession(), text: text };
      var mine = addMsg({ who: "me", text: text });
      input.value = "";
      input.readOnly = true;
      chatSend.disabled = true;
      var typing = document.createElement("p"), typingLabel = document.createElement("span");
      typing.className = "msg bot typing";
      typingLabel.className = "chat-sr";
      typingLabel.textContent = t("chatTyping");
      typing.appendChild(typingLabel);
      for (var i = 0; i < 3; i++) typing.appendChild(document.createElement("i"));
      log.appendChild(typing);
      showLatest();

      var result = await postJson("/api/public/chat", { sessionId: chatState.sid, messageId: chatState.pending.id, message: text, lang: lang }), data = result.data;
      typing.remove();
      input.readOnly = false;
      chatSend.disabled = false;
      chatBusy = false;
      var ok = result.status === 200 && data;
      if (ok && typeof data.reply === "string" && data.reply.trim()) {
        chatState.draft = "";
        chatState.pending = null;
        addMsg({ who: "bot", text: data.reply.trim(), topic: data.topic });
        followAppt(data.topic);
        return;
      }
      if (ok && data.handoff === true) {
        chatState.draft = "";
        chatState.pending = null;
        addMsg({ who: "bot", key: chatState.contacted ? "chatMore" : "chatHandoff" });
        if (!chatState.contacted && contact.hidden) openContact(true);
        return;
      }
      // No se entregó (o no se sabe): el texto regresa al cuadro para no perderlo.
      mine.remove();
      shown = shown.filter(function (s) { return s.p !== mine; });
      chatState.items.pop();
      input.value = text;
      if (result.status === 409) chatState.pending = null;
      keepChat();
      if (!contact.hidden) { if (!messageInput.value) messageInput.value = text; return; }
      if (result.status === 503) { addMsg({ who: "bot", key: "chatOff" }); openContact(true); return; }
      showAlert(result.status === 429 ? "chatLimit" : "chatError");
    };
    chatForm.addEventListener("submit", function (e) { e.preventDefault(); send(input.value); });
    input.addEventListener("input", function () { chatState.draft = input.value; keepChat(); });
    $$("button", quick).forEach(function (b) { b.addEventListener("click", function () { send(b.textContent); }); });

    $("#chat-person").addEventListener("click", function () { openContact(false); });
    $("#chat-contact-back").addEventListener("click", function () { showContact(false); input.focus(); });
    var contactOp = null;
    var contactField = function (el, errorId, key) {
      var error = $(errorId);
      el.setAttribute("aria-invalid", key ? "true" : "false");
      error.setAttribute("data-key", key || "");
      error.textContent = key ? t(key) : "";
      return !key;
    };
    contact.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (contactBusy) return;
      setContactStatus(null);
      var name = nameInput.value.trim(), phone = phoneInput.value.trim(), digits = phone.replace(/\D/g, "").length, message = messageInput.value.trim();
      var okName = contactField(nameInput, "#chat-name-error", name.length < 2 ? "name" : null);
      var okPhone = contactField(phoneInput, "#chat-phone-error", digits < 10 || digits > 15 ? "chatPhone" : null);
      var okConsent = contactField(chatConsent, "#chat-consent-error", chatConsent.checked ? null : "chatConsent");
      if (!okName || !okPhone || !okConsent) { (!okName ? nameInput : !okPhone ? phoneInput : chatConsent).focus(); return; }
      // Reintentar los mismos datos repite la operación. La versión es la que esta pestaña conoce; la nueva la pone el servidor.
      var signature = JSON.stringify([name, phone, message]);
      if (!contactOp || contactOp.signature !== signature) contactOp = { id: newSession(), version: chatState.contactVersion, signature: signature };
      contactBusy = true;
      contactSend.disabled = true;
      setContactStatus("chatSending");
      var body = { name: name, contact: phone, consent: true, source: "webchat", sessionId: chatState.sid, operationId: contactOp.id, contactVersion: contactOp.version, website: $("#chat-web").value };
      if (message) body.message = message;
      if (message && chatState.pending && chatState.pending.text === message) body.messageId = chatState.pending.id;
      var result = await postJson("/api/public/leads", body);
      contactBusy = false;
      contactSend.disabled = false;
      if (result.status === 200 && result.data && result.data.success === true && Number.isInteger(result.data.version)) {
        setContactStatus(null);
        // El borrador ya viajó como mensaje; si en el cuadro había otra cosa, se conserva.
        if (message && input.value.trim() === message) { input.value = ""; chatState.draft = ""; chatState.pending = null; }
        if (message) addMsg({ who: "me", text: message });
        chatState.contacted = true;
        chatState.contactVersion = result.data.version;
        contactOp = null;
        contact.reset();
        addMsg({ who: "bot", key: "chatSaved" });
        showContact(false);
        if (!panel.hidden) $("#chat-title").focus();
        return;
      }
      if (result.status === 409) {
        // No se guardó: hay un dato más reciente (otra pestaña o un envío atrasado). Volver a enviar es confirmarlo.
        contactOp = null;
        if (result.data && Number.isInteger(result.data.version)) {
          chatState.contactVersion = result.data.version;
          keepChat();
          setContactStatus("chatContactConflict", String(result.data.phoneEnding || ""));
          return;
        }
      }
      setContactStatus(result.status === 400 ? "chatContactBad" : result.status === 429 ? "chatContactLimit" : "chatContactError");
    });

    /* ---------- Cita desde el chat: el servidor valida horario, estado y versión; aquí solo se muestra lo que responde ---------- */
    var APPT_URL = "/api/workshop/public/appointment-requests", APPT_POLL_MS = 60000;
    var booking = $("#chat-booking"), bookButton = $("#chat-book"), card = $("#chat-appt"), cardText = $("#chat-appt-text"), cardActions = $("#chat-appt-actions");
    var bDate = $("#chat-b-date"), bTime = $("#chat-b-time"), bName = $("#chat-b-name"), bPhone = $("#chat-b-phone"), bConsent = $("#chat-b-consent");
    var bookingStatus = $("#chat-booking-status"), bookingSend = booking.querySelector('button[type="submit"]');
    var bookingOn = false, appt = null, apptBusy = false, apptAsk = false, bookingOp = null, slotsTurn = 0, slotZone = "America/Monterrey";
    var apptActive = function () { return !!appt && (appt.status === "pending" || appt.status === "proposed"); };
    /** Vigente según el servidor: abierta, o confirmada y por llegar. Mientras la haya no se pide otra. */
    var apptLive = function () { return !!appt && appt.live === true; };
    var apptDate = function (iso, options) { return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-MX", Object.assign({ timeZone: appt ? appt.timezone : slotZone }, options)).format(new Date(iso)); };
    var setBookingStatus = function (key, ending) {
      bookingStatus.setAttribute("data-key", key || "");
      bookingStatus.setAttribute("data-ending", ending || "");
      bookingStatus.textContent = key ? t(key).replace("{n}", ending || "") : "";
    };

    var apptButton = function (key, className, action) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + className;
      b.textContent = t(key);
      b.disabled = apptBusy;
      b.addEventListener("click", action);
      cardActions.appendChild(b);
    };
    var drawAppt = function () {
      // Un día después de la cita ya no hace falta recordarla.
      var show = !!appt && Date.parse(appt.startsAt) > Date.now() - 86400000;
      card.hidden = !show;
      bookButton.hidden = !bookingOn || apptLive();
      cardActions.textContent = "";
      if (!show) { cardText.textContent = ""; return; }
      var key = appt.status === "pending" && appt.inReview ? "apptInReview" : (appt.status === "confirmed" || appt.status === "scheduled") && appt.moved ? "apptMoved" : "appt_" + appt.status;
      var text = (t(key) || "").replace("{w}", apptDate(appt.startsAt, { dateStyle: "full", timeStyle: "short" })).replace(/\.\.(?=\s|$)/g, ".");
      if (cardText.textContent !== text) cardText.textContent = text;
      if (appt.status === "proposed") apptButton("apptAccept", "btn-red", function () { answerAppt(true); });
      if (apptActive()) apptButton(apptAsk ? "apptCancelSure" : "apptCancel", "btn-ghost", function () {
        if (!apptAsk) { apptAsk = true; drawAppt(); cardActions.lastChild.focus(); return; }
        answerAppt(false);
      });
      else if (bookingOn && !apptLive()) apptButton("apptAgain", "btn-ghost", function () { openBooking(false); });
    };
    /** `news`: lo trajo una consulta. Si el taller cambió algo desde la última vez, además se dice en la conversación, una vez. */
    var setAppt = function (next, news) {
      if (!next || !appt || next.version !== appt.version) apptAsk = false;
      appt = next && typeof next.status === "string" && typeof t("appt_" + next.status) === "string" ? next : null;
      // Para volver a ver la respuesta aunque se cierre la pestaña. Caduca con la cita.
      if (appt && (apptLive() || appt.status === "confirmed" || appt.status === "scheduled")) store.set("tw-appt", JSON.stringify({ sid: apptSession(), until: Date.parse(appt.startsAt) + 86400000 }));
      else if (appt) store.del("tw-appt");
      drawAppt();
      var seen = appt ? appt.id + ":" + appt.version : "";
      if (seen === chatState.apptSeen) return;
      var changed = news && seen && chatState.apptSeen && !card.hidden;
      chatState.apptSeen = seen;
      if (changed) addMsg({ who: "bot", text: cardText.textContent }); else keepChat();
    };
    /** true = se sabe el estado. Si falla, se conserva lo último que se supo. */
    var refreshAppt = async function () {
      var result = await postJson(APPT_URL, { action: "status", sessionId: apptSession() });
      if (result.status === 404) { bookingOn = false; drawAppt(); return true; }
      if (result.status !== 200 || !result.data) return false;
      bookingOn = result.data.enabled === true;
      // El permiso de avisos solo se pide cuando el servidor dice que se envían.
      $("#chat-b-wa-row").hidden = result.data.whatsappNotices !== true;
      $("#chat-b-nowa").hidden = result.data.whatsappNotices === true;
      setAppt(result.data.request, true);
      return true;
    };
    // La respuesta del chat remite al formulario o al estado: se comprueba antes, y si no se puede abrir se da otra salida.
    var followAppt = async function (topic) {
      if (topic !== "appointment_form" && topic !== "appointment_status") return;
      var known = await refreshAppt();
      if (!contact.hidden || !booking.hidden) return;
      if (known && apptLive()) {
        if (topic === "appointment_form" && apptSession() !== chatState.sid) showAlert("apptOther");
        card.focus();
      }
      else if (known && bookingOn) openBooking(true);
      else showAlert("bookUnknown");
    };
    var answerAppt = async function (accept) {
      if (apptBusy || !appt) return;
      apptBusy = true;
      drawAppt();
      var result = await postJson(APPT_URL, { action: "answer", sessionId: apptSession(), requestId: appt.id, version: appt.version, accept: accept });
      apptBusy = false;
      apptAsk = false;
      if (result.status === 200 && result.data && result.data.request) setAppt(result.data.request);
      else { addMsg({ who: "bot", key: result.status === 409 ? "apptChanged" : "apptAnswerError" }); await refreshAppt(); drawAppt(); }
      card.focus();
    };

    var resetTimes = function (key) {
      bTime.textContent = "";
      bTime.add(new Option(t("bookChoose"), ""));
      bTime.disabled = true;
      contactField(bTime, "#chat-b-time-error", key);
      if (key === "bookLoading") bTime.setAttribute("aria-invalid", "false");
    };
    var loadTimes = async function () {
      var turn = ++slotsTurn, day = bDate.value;
      resetTimes(day ? "bookLoading" : null);
      if (!day) return;
      var status = 0, data = null;
      try {
        var res = await fetch("/api/workshop/public/arrival-slots?date=" + encodeURIComponent(day), { cache: "no-store" });
        status = res.status;
        data = await res.json();
      } catch (e) { /* se avisa abajo */ }
      if (turn !== slotsTurn) return;
      if (status !== 200 || !data || !Array.isArray(data.slots)) { resetTimes(status === 422 ? "bookDate" : "bookTimesError"); return; }
      slotZone = data.timezone;
      resetTimes(data.slots.length ? null : "bookEmpty");
      data.slots.forEach(function (iso) { bTime.add(new Option(new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-MX", { hour: "numeric", minute: "2-digit", timeZone: slotZone }).format(new Date(iso)), iso)); });
      bTime.disabled = !data.slots.length;
    };
    bDate.addEventListener("change", loadTimes);
    // auto: lo abrió la respuesta del chat, así que se enfoca el título y no el calendario.
    var openBooking = async function (auto) {
      if (!bookingOn || apptLive()) return;
      setBookingStatus(null);
      if (!bName.value) bName.value = nameInput.value;
      if (!bPhone.value) bPhone.value = phoneInput.value;
      showView("booking");
      if (!panel.hidden) (auto ? $("#chat-booking-title") : bDate).focus();
      if (!bDate.min) {
        try {
          var range = await (await fetch("/api/workshop/public/arrival-slots", { cache: "no-store" })).json();
          if (range.today) { bDate.min = range.today; bDate.max = range.maxDate; }
        } catch (e) { /* el servidor valida la fecha de todos modos */ }
      }
    };
    bookButton.addEventListener("click", function () { openBooking(false); });
    $("#chat-booking-back").addEventListener("click", function () { showView("chat"); input.focus(); });
    booking.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (apptBusy) return;
      setBookingStatus(null);
      var name = bName.value.trim(), phone = bPhone.value.trim(), digits = phone.replace(/\D/g, "").length;
      var okTime = !!bTime.value;
      if (!okTime) contactField(bTime, "#chat-b-time-error", "bookPick");
      var okName = contactField(bName, "#chat-b-name-error", name.length < 2 ? "name" : null);
      var okPhone = contactField(bPhone, "#chat-b-phone-error", digits < 10 || digits > 15 ? "chatPhone" : null);
      var okConsent = contactField(bConsent, "#chat-b-consent-error", bConsent.checked ? null : "chatConsent");
      if (!okTime || !okName || !okPhone || !okConsent) { (!okTime ? (bTime.disabled ? bDate : bTime) : !okName ? bName : !okPhone ? bPhone : bConsent).focus(); return; }
      var data = { startsAt: bTime.value, name: name, phone: phone, marca: $("#chat-b-make").value.trim(), modelo: $("#chat-b-model").value.trim(), notes: $("#chat-b-notes").value.trim(), whatsappConsent: !$("#chat-b-wa-row").hidden && $("#chat-b-wa").checked };
      // El mismo envío repetido lleva la misma llave: si la respuesta se perdió, no se piden dos citas.
      var signature = JSON.stringify(data);
      if (!bookingOp || bookingOp.signature !== signature) bookingOp = { id: newSession(), version: chatState.contactVersion, signature: signature };
      apptBusy = true;
      bookingSend.disabled = true;
      setBookingStatus("bookSending");
      var result = await postJson(APPT_URL, Object.assign({ action: "create", sessionId: chatState.sid, requestKey: bookingOp.id, contactVersion: bookingOp.version, consent: true, lang: lang, website: $("#chat-b-web").value }, data));
      apptBusy = false;
      bookingSend.disabled = false;
      var body = result.data || {};
      if (result.status === 200 && body.request) {
        bookingOp = null;
        chatState.apptSid = chatState.sid;
        if (Number.isInteger(body.contactVersion)) chatState.contactVersion = body.contactVersion;
        chatState.contacted = true;
        addMsg({ who: "bot", key: "bookDone" });
        setBookingStatus(null);
        booking.reset();
        resetTimes(null);
        showView("chat");
        setAppt(body.request);
        card.focus();
        return;
      }
      if (result.status === 409 || result.status === 400) bookingOp = null;
      if (body.error === "contact_changed" && Number.isInteger(body.version)) {
        chatState.contactVersion = body.version;
        keepChat();
        setBookingStatus("chatContactConflict", String(body.phoneEnding || ""));
      } else if (body.error === "slot_unavailable" || body.error === "date_invalid") {
        await loadTimes();
        setBookingStatus("bookTaken");
      } else if (body.error === "active_request") {
        chatState.apptSid = chatState.sid;
        showView("chat");
        await refreshAppt();
        card.focus();
      } else if (body.error === "capacity" || result.status === 404) {
        // No se puede apartar aquí; el WhatsApp sí llega al taller.
        addMsg({ who: "bot", key: "bookOff" });
        openContact(true);
      } else setBookingStatus(result.status === 400 ? "chatContactBad" : result.status === 429 ? "chatContactLimit" : "bookError");
    });
    langListeners.push(function () {
      drawAppt();
      setBookingStatus(bookingStatus.getAttribute("data-key"), bookingStatus.getAttribute("data-ending"));
      $$(".chat-field-error", booking).forEach(function (e) { if (e.getAttribute("data-key")) e.textContent = t(e.getAttribute("data-key")); });
      if (bDate.value) loadTimes();
    });
    // Mientras haya algo por responder y la ventana esté a la vista, se pregunta cada minuto.
    setInterval(function () { if (!panel.hidden && !document.hidden && apptLive() && !apptBusy) refreshAppt(); }, APPT_POLL_MS);
    resetTimes(null);

    chatState.items.forEach(draw);
    input.value = chatState.draft;

  }

  applyLang(lang);
})();
