/* eslint-disable @typescript-eslint/no-require-imports */
// Claude PR #204 layout, with the connected v8 form and generated translations.
const fs = require("fs");
const path = require("path");
const texts = require("./home-v4-texts.json");
module.exports = function ({tr, form, car}) {
  texts.forEach(([es,en],i)=>tr("v4."+i,es,en));
  return '<div class="page v4-home"><main>' + fs.readFileSync(path.join(__dirname,"home-v4.html"),"utf8")
    .replace("{{FORM}}",form.replace(/<h1/g,"<h2").replace(/<\/h1>/g,"</h2>")).replace("{{CAR}}",car).replace("{{CAR_LABEL}}",'<span data-i18n="v4.car">'+tr("v4.car","Explorar el auto 3D","Explore the 3D car")+'</span>') + '</main></div>';
};
