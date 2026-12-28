import { askConfirm } from "@/components/ui/confirm";
import type { PhoneOwner } from "@/lib/workshop/customers";

/** El teléfono ya es de alguien: se dice quién es antes de agregarle el auto. «Volver» deja corregir el teléfono. */
export function confirmPhoneOwner(owner: PhoneOwner, es: boolean): Promise<boolean> {
  const name = owner.name || owner.phone;
  return askConfirm({
    title: es ? `Ese teléfono ya es de ${name}` : `That phone already belongs to ${name}`,
    note: es ? "Si es la misma persona, el auto se agrega a su ficha con el nombre que ya tiene. Si es otra, vuelve y revisa el teléfono."
      : "If it is the same person, the vehicle is added to their record under the existing name. If not, go back and check the phone.",
    rows: [[es ? "Teléfono" : "Phone", owner.phone], ...(owner.vehicles.length ? [[es ? "Autos" : "Vehicles", owner.vehicles.join(", ")] as [string, string]] : []), [es ? "Ya es" : "Already a", owner.customer ? (es ? "Cliente del taller" : "Workshop customer") : (es ? "Contacto del CRM" : "CRM contact")]],
    confirm: es ? "Es la misma persona" : "Same person",
  });
}
