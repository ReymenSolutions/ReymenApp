type Fields = Record<string,string>;
type Choice = "mine"|"saved";
export type Decisions = Record<string,Choice>;

// La excepción y su lectura, y la declaración de daños y su descripción, forman una sola respuesta.
export function receptionChanges<T extends Fields>(base:T, mine:T, latest:T) {
  const groups:string[][]=[["kilometrajeIngreso","unreadable","reason"],["noDamage","danosPrevios"]];
  const keys=Object.keys(base);
  const grouped=new Set(groups.flat());
  groups.push(...keys.filter(k=>!grouped.has(k)).map(k=>[k]));
  return groups.filter(g=>g.some(k=>latest[k]!==base[k]) && g.some(k=>latest[k]!==mine[k]))
    .map(group=>({group,id:group[0],both:group.some(k=>mine[k]!==base[k])}));
}

export function mergeReception<T extends Fields>(base:T, mine:T, latest:T, choices:Decisions={}):T {
  const result={...mine};
  for (const {group,id,both} of receptionChanges(base,mine,latest)) {
    if (both && !choices[id]) throw new Error("Falta elegir la respuesta de recepción");
    if (!both || choices[id]==="saved") for (const key of group) {
      if (key in latest) Object.assign(result,{[key]:latest[key]});
    }
  }
  return result;
}

export function completeChecklist(list:Record<string,unknown>) {
  return typeof list.pertenencias === "string" && !!list.pertenencias.trim() &&
    (list.sinDanos === "yes" || (typeof list.danosPrevios === "string" && !!list.danosPrevios.trim()));
}
