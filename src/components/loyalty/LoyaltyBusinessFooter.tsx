import css from "./ClassicLoyaltyCard.module.css";

/** Only explicitly supplied public business details. Empty fields have no placeholder. */
export function LoyaltyBusinessFooter({ name, address, hours, whatsapp }: { name: string; address?: string | null; hours?: string | null; whatsapp?: string | null }) {
  const phone = whatsapp?.trim();
  return <address className={css.footer}>
    <p>{name}</p>
    {address?.trim() && <p>{address.trim()}</p>}
    {hours?.trim() && <p>{hours.trim()}</p>}
    {phone && <p>WhatsApp · {phone}</p>}
  </address>;
}
