/* Animation behavior adapted from Claude PR #204. Shared v8 app handles CRM, consent and language. */
(function () {
  var root = document.querySelector(".v4-home");
  if (!root) return;
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var header = document.getElementById("header");
  var hero = document.getElementById("inicio");
  // La altura de la portada se lee solo al cambiar el tamaño, no en cada scroll (evita relayout continuo).
  var heroH = hero.offsetHeight, shown = null, ticking = false;
  function scrollHeader() {
    ticking = false;
    var next = window.scrollY > heroH - 60;
    if (next !== shown) { shown = next; header.classList.toggle("v4-shown", next); }
  }
  window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(scrollHeader); } }, {passive:true});
  window.addEventListener("resize", function () { heroH = hero.offsetHeight; scrollHeader(); }, {passive:true});
  scrollHeader();
  // El visor 3D (three.js + modelo, ~4.8 MB) se descarga solo cuando el visitante abre «Explorar el auto 3D».
  var car = root.querySelector(".v4-car");
  if (car) car.addEventListener("toggle", function () {
    if (!car.open || car.dataset.loaded) return;
    car.dataset.loaded = "1";
    var s = document.createElement("script");
    s.type = "module"; s.src = "assets/car3d.js";
    document.head.appendChild(s);
  });
  var reveal = root.querySelectorAll(".reveal");
  var final = document.getElementById("cierre");
  if ("IntersectionObserver" in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          if (entry.target===final) final.classList.add("play");
          observer.unobserve(entry.target);
        }
      });
    },{threshold:0.08});
    reveal.forEach(function(el){observer.observe(el)});
    observer.observe(final);
  } else {
    reveal.forEach(function(el){el.classList.add("visible")});
    final.classList.add("play");
  }
  var tabs = Array.from(root.querySelectorAll("[data-need]"));
  var descriptions = [
    ["Rechinan, vibran o el pedal se siente esponjoso.","Squeaking, vibration or a spongy brake pedal."],
    ["El motor pierde fuerza o gasta más gasolina.","The engine loses power or uses more fuel."],
    ["Se prendió un testigo o no sabes qué falla.","A warning light is on, or you are unsure what is wrong."],
    ["Golpetea, se inclina o rebota de más.","Knocking, leaning or excessive bouncing."]
  ];
  var services=["frenos","afinacion-mayor","diagnostico","suspension"];
  var caption=document.getElementById("need-caption"), cta=document.getElementById("need-cta"), box=root.querySelector(".need-box");
  var serviceImages=["assets/video-v4/frenos.jpg","assets/servicios/afinacion-mayor.webp","assets/servicios/diagnostico.webp","assets/servicios/suspension.webp"];
  var serviceImage=box.querySelector("img");
  var selected=0;
  function renderNeed() {
    var en=document.documentElement.lang==="en";
    var source=serviceImages[selected];
    if(serviceImage.getAttribute("src")!==source)serviceImage.src=source;
    serviceImage.classList.toggle("service-illustration",selected!==0);
    var label=(window.TW_SERVICES||{})[services[selected]];
    serviceImage.alt=label ? label[en?"en":"es"] : "";
    caption.textContent=descriptions[selected][en?1:0];
    cta.textContent=en?"Get a quote":"Cotizar";
    cta.href="cotizar.html?service="+services[selected];
  }
  // The caption is dynamic and is rendered separately from the shared static text dictionary.
  caption.removeAttribute("data-i18n");
  caption.querySelectorAll("[data-i18n]").forEach(function(el){el.removeAttribute("data-i18n")});
  cta.removeAttribute("data-i18n");
  tabs.forEach(function(tab,index){
    tab.tabIndex=index===0?0:-1;
    tab.addEventListener("click",function(){
      selected=index;
      tabs.forEach(function(t,i){t.setAttribute("aria-selected",String(i===index));t.tabIndex=i===index?0:-1});
      renderNeed();
      if(!reduced.matches){box.classList.remove("switching");requestAnimationFrame(function(){box.classList.add("switching")})}
    });
    tab.addEventListener("keydown",function(event){
      var target=index;
      if(["ArrowRight","ArrowDown"].includes(event.key))target=(index+1)%tabs.length;
      else if(["ArrowLeft","ArrowUp"].includes(event.key))target=(index+tabs.length-1)%tabs.length;
      else if(event.key==="Home")target=0;
      else if(event.key==="End")target=tabs.length-1;
      else return;
      event.preventDefault();tabs[target].click();tabs[target].focus();
    });
  });
  new MutationObserver(renderNeed).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  renderNeed();
  var steps=Array.from(document.querySelectorAll("#v4-steps .step")), messages=Array.from(root.querySelectorAll(".chat .msg"));
  var step=0,message=0;
  function showAll(){messages.forEach(function(m){m.classList.add("in")});final.classList.add("play")}
  if(reduced.matches)showAll();
  var timer=window.setInterval(function(){
    if(document.visibilityState!=="visible")return;
    if(reduced.matches){showAll();return}
    steps.forEach(function(s,i){s.classList.toggle("on",i===step)});step=(step+1)%steps.length;
    if(message===0)messages.forEach(function(m){m.classList.remove("in")});
    if(messages[message])messages[message].classList.add("in");
    message=(message+1)%(messages.length+2);
  },1800);
  window.addEventListener("pagehide",function(){clearInterval(timer)});
})();
