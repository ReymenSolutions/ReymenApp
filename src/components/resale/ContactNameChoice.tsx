import { tr, type Lang } from "@/lib/resale/labels";
import type { ContactChoice } from "@/lib/resale/replies";
import { btnSecondary, btnSoft } from "./ui";

export function ContactNameChoice({ contact, enteredName, lang, busy, onChoose, onCancel }: {
  contact: Omit<ContactChoice, "decision">; enteredName: string; lang: Lang; busy: boolean;
  onChoose: (choice: ContactChoice) => void; onCancel: () => void;
}) {
  const t = tr(lang);
  return (
    <div className="space-y-2 rounded-xl bg-amber-50 p-3" role="group" aria-label={t("Teléfono existente", "Existing phone")}>
      <p role="status" className="font-bold">{t(`Este teléfono ya es de ${contact.name}`, `This phone number already belongs to ${contact.name}`)}</p>
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => onChoose({ ...contact, decision: "use" })}>{t("Usar ese contacto", "Use this contact")}</button>
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => onChoose({ ...contact, decision: "rename" })}>{t(`Actualizar nombre a ${enteredName}`, `Rename to ${enteredName}`)}</button>
      <button type="button" className={btnSoft} disabled={busy} onClick={onCancel}>{t("Cancelar", "Cancel")}</button>
    </div>
  );
}
