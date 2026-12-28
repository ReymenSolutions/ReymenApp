type Identity = {id:string; placas:string|null; vin?:string|null; identificacionAlterna?:string|null};

export function vehicleLabel(v:Identity, es:boolean) {
  const identifier=v.identificacionAlterna || v.vin;
  return v.placas || (es?"Sin placas · ":"No plates · ")+
    (identifier ? "ID "+identifier : (es?"Ficha ":"Record ")+v.id);
}

export function identifierKey(value:string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g,"");
}

export function placeholderIdentifier(value:string) {
  return /^(?:AUTO|X+|NINGUN[AO]?|NOTIENE|SINPLACAS?|NOPLATES?|SINVIN|NA|PENDIENTE|PERMISO|123|0+|NONE|PENDING)?$/.test(identifierKey(value));
}
