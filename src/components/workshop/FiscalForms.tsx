'use client';
import { translateServerMessage } from '@/lib/server-messages';
import styles from './Fiscal.module.css';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import * as api from '@/actions/workshop-fiscal';
import type { Receiver } from '@/lib/workshop/fiscal/security';
async function unwrap<T>(request: Promise<{
    ok: true;
    value: T;
} | {
    ok: false;
    error: string;
}>): Promise<T> {
    const result = await request;
    if (!result.ok)
        throw Error(result.error);
    return result.value;
}
const saveFiscalConfig = (...args: Parameters<typeof api.saveFiscalConfig>) => unwrap(api.saveFiscalConfig(...args));
const uploadFiscalCsd = (...args: Parameters<typeof api.uploadFiscalCsd>) => unwrap(api.uploadFiscalCsd(...args));
const prepareFiscalInvoice = (...args: Parameters<typeof api.prepareFiscalInvoice>) => unwrap(api.prepareFiscalInvoice(...args));
const stampFiscalInvoice = (...args: Parameters<typeof api.stampFiscalInvoice>) => unwrap(api.stampFiscalInvoice(...args));
const cancelFiscalInvoice = (...args: Parameters<typeof api.cancelFiscalInvoice>) => unwrap(api.cancelFiscalInvoice(...args));
const emailFiscalInvoice = (...args: Parameters<typeof api.emailFiscalInvoice>) => unwrap(api.emailFiscalInvoice(...args));
const shareFiscalInvoice = (...args: Parameters<typeof api.shareFiscalInvoice>) => unwrap(api.shareFiscalInvoice(...args));
const saveFiscalClassification = (...args: Parameters<typeof api.saveFiscalClassification>) => unwrap(api.saveFiscalClassification(...args));
const input = styles.input;
const button = styles.button + ' disabled:opacity-50';
const fields = (es: boolean) => [['rfc', 'RFC'], ['nombre', (es ? "Nombre / razón social" : "Name / legal name")], ['regimenFiscal', (es ? "Régimen fiscal" : "Tax regime")], ['cpFiscal', (es ? "CP fiscal" : "Tax postal code")], ['usoCfdiDefault', (es ? "Uso CFDI" : "CFDI use")]] as const;
export function ReceiverInputs({ es = true, data, set }: {
    es?: boolean;
    data: Receiver;
    set: (v: Receiver) => void;
}) { return <div className="grid gap-3 sm:grid-cols-2">{fields(es).map(([key, label]) => <label key={key}>{label}<input className={input} required value={data[key]} maxLength={key === 'nombre' ? 254 : 13} onChange={e => set({ ...data, [key]: e.target.value })}/></label>)}</div>; }
function message(error: unknown) { return error instanceof Error ? error.message : 'No se completó la operación.'; }
export function FiscalPrepare({ es = true, orderId, configs, receiver, hasCard = false }: {
    hasCard?: boolean;
    es?: boolean;
    orderId: string;
    configs: {
        id: string;
        rfc: string;
    }[];
    receiver: Receiver;
}) {
    const [card, setCard] = useState('');
    const [data, set] = useState(receiver), [configId, setConfig] = useState(configs[0]?.id ?? ''), [error, setError] = useState('');
    const [pending, start] = useTransition();
    const router = useRouter();
    return <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            setError('');
            start(async () => {
                try {
                    const id = await prepareFiscalInvoice(orderId, configId, data, card || undefined);
                    router.push('/portal/workshop/invoices?invoiceId=' + id);
                }
                catch (e) {
                    setError(translateServerMessage(message(e), es ? 'es' : 'en'));
                }
            });
        }}><h2 className="text-xl font-bold">{es ? "Datos fiscales del receptor" : "Recipient tax details"}</h2><p>{es ? "Precargados del CRM. Corregir no modifica una factura ya emitida." : "Prefilled from the CRM. Changes here do not affect previously issued invoices."}</p><label>{es ? "Emisor sandbox" : "Sandbox issuer"}<select className={input} value={configId} onChange={e => setConfig(e.target.value)} required>{configs.map(c => <option key={c.id} value={c.id}>{c.rfc}</option>)}</select></label>{hasCard && <label>
            {es ? 'Tarjeta de esta operación · revisar con contador' : 'Card for this payment · review with accountant'}
            <select className={input} required value={card} onChange={e => setCard(e.target.value)}>
                <option value="">{es ? 'Elige el tipo de tarjeta' : 'Choose a card type'}</option>
                <option value="04">{es ? '04 · Crédito' : '04 · Credit'}</option>
                <option value="28">{es ? '28 · Débito' : '28 · Debit'}</option>
            </select>
        </label>}<ReceiverInputs es={es} data={data} set={set}/><p role="alert" className={styles.danger}>{error}</p><button className={button} disabled={pending || !configId}>{es ? "Preparar vista previa" : "Prepare preview"}</button></form>;
}
export function FiscalActions({ es = true, id, state, revision, canCancelMismatch, cancelMotive, substitution }: {
    es?: boolean;
    id: string;
    state: string;
    revision: number;
    canCancelMismatch?: boolean;
    cancelMotive?: string | null;
    substitution?: string | null;
}) {
    const [pending, start] = useTransition(), [error, setError] = useState(''), [confirmed, setConfirmed] = useState(false), [motive, setMotive] = useState(cancelMotive ?? '02'), [sub, setSub] = useState(substitution ?? ''), [email, setEmail] = useState(''), [links, setLinks] = useState<Record<string, string> | null>(null);
    const router = useRouter();
    const run = (fn: () => Promise<unknown>) => {
        setError('');
        start(async () => {
            try {
                await fn();
                router.refresh();
            }
            catch (e) {
                setError(translateServerMessage(message(e), es ? 'es' : 'en'));
            }
        });
    };
    return <div className="space-y-4">{['BORRADOR', 'INCIERTA', 'ENVIANDO'].includes(state) && <><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>{es ? "Confirmo los datos y totales de esta vista previa. Emitir únicamente en sandbox." : "I confirm the details and totals in this preview. Issue in sandbox only."}</label><button className={button} disabled={pending || !confirmed} onClick={() => run(() => stampFiscalInvoice(id, true, revision))}>{state === 'BORRADOR' ? (es ? "Timbrar en sandbox" : "Stamp in sandbox") : (es ? "Conciliar / recuperar resultado" : "Reconcile / retrieve result")}</button><p>{es ? "Tras un resultado incierto espera 90 segundos. La conciliación conserva la misma operación; no crea otra factura." : "If the result is uncertain, wait 90 seconds. Reconciliation checks the original transaction without creating another invoice."}</p></>}
 {['TIMBRADA', 'CANCELADA', 'CANCELACION_PENDIENTE'].includes(state) && <><div className="flex flex-wrap gap-3">{['pdf', 'xml'].map(f => <a className={button} key={f} href={`/api/workshop/invoices/${id}/${f}`}>{es ? "Descargar " : "Download "}{f.toUpperCase()}</a>)}</div><form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run(() => emailFiscalInvoice(id, email)); }}><label>{es ? "Correo de reenvío" : "Recipient email"}<input className={input} type="email" required value={email} onChange={e => setEmail(e.target.value)}/></label><button className={button} disabled={pending}>{es ? "Reenviar por correo" : "Resend by email"}</button></form><button className={button} disabled={pending} onClick={() => run(async () => setLinks(await shareFiscalInvoice(id)))}>{es ? "Preparar enlaces para WhatsApp" : "Prepare WhatsApp links"}</button>{links && <a className="block underline" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + encodeURIComponent((es ? "Factura sandbox. Enlaces privados válidos 15 minutos. PDF: " : "Sandbox invoice. Private links valid for 15 minutes. PDF: ") + links.pdf + ' XML: ' + links.xml)}>{es ? "Abrir WhatsApp con los enlaces" : "Open WhatsApp with links"}</a>}</>}
 {(canCancelMismatch || ['TIMBRADA', 'CANCELACION_PENDIENTE'].includes(state)) && <form className="space-y-3 border-t border-slate-400 pt-4" onSubmit={e => { e.preventDefault(); run(() => cancelFiscalInvoice(id, motive, sub)); }}><h3 className="font-semibold">{es ? "Cancelación SAT (sandbox)" : "SAT cancellation (sandbox)"}</h3><select aria-label={es ? "Motivo SAT" : "SAT reason"} disabled={state === "CANCELACION_PENDIENTE"} className={input} value={motive} onChange={e => setMotive(e.target.value)}>{[['01', (es ? "01 · Errores con relación" : "01 · Errors with a related document")], ['02', (es ? "02 · Errores sin relación" : "02 · Errors without a related document")], ['03', (es ? "03 · No se realizó la operación" : "03 · Transaction did not take place")], ['04', (es ? "04 · Operación nominativa relacionada en factura global" : "04 · Individual transaction included in a global invoice")]].map(([m, label]) => <option value={m} key={m}>{label}</option>)}</select><label>{es ? "UUID sustituto (obligatorio para motivo 01)" : "Replacement UUID (required for reason 01)"}<input className={input} required={motive === '01'} readOnly={state === "CANCELACION_PENDIENTE"} value={sub} onChange={e => setSub(e.target.value)}/></label><button className={button} disabled={pending}>{state === 'CANCELACION_PENDIENTE' ? (es ? "Consultar cancelación" : "Check cancellation") : (es ? "Solicitar cancelación" : "Request cancellation")}</button><p>{es ? "Se conserva el comprobante y solo se marca cancelado cuando lo confirma el PAC." : "The invoice stays on file. Its status changes to canceled only after the PAC confirms cancellation."}</p></form>}
 <p role="alert" className={styles.danger}>{error}</p></div>;
}
export type SafeFiscalConfig = {
    id: string;
    rfc: string;
    nombre: string;
    regimenFiscal: string;
    cpFiscal: string;
    serie: string;
    folioSiguiente: number;
    providerOrganizationId: string;
    credentialEnvRef: string;
    activo: boolean;
    defaults: unknown;
    csdSerial: string | null;
    csdExpiresAt: string | null;
    csdExpiring: boolean;
};
export function FiscalConfigForm({ es = true, config }: {
    es?: boolean;
    config?: SafeFiscalConfig;
}) {
    const d = (config?.defaults ?? {}) as Record<string, unknown>;
    const [error, setError] = useState(''), [pending, start] = useTransition();
    const router = useRouter();
    const run = (fn: () => Promise<unknown>) => {
        setError('');
        start(async () => {
            try {
                await fn();
                router.refresh();
            }
            catch (e) {
                setError(translateServerMessage(message(e), es ? 'es' : 'en'));
            }
        });
    };
    return <div className="space-y-5"><form className="space-y-4" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveFiscalConfig({ rfc: f.get('rfc'), nombre: f.get('nombre'), regimenFiscal: f.get('regimenFiscal'), cpFiscal: f.get('cpFiscal'), serie: f.get('serie'), folioSiguiente: Number(f.get('folioSiguiente')), providerOrganizationId: f.get('providerOrganizationId'), credentialEnvRef: f.get('credentialEnvRef'), activo: f.get('activo') === 'on', defaults: { serviceProduct: f.get('serviceProduct'), serviceUnit: f.get('serviceUnit'), partProduct: f.get('partProduct') || null, partUnit: f.get('partUnit'), objetoImp: '02', iva: '0.16' } })); }}><h2 className="text-xl font-bold">{config ? (es ? "Emisor " : "Issuer ") + config.rfc : (es ? "Agregar emisor sandbox" : "Add sandbox issuer")}</h2><div className="grid gap-3 sm:grid-cols-2">{[['rfc', 'RFC', config?.rfc], ['nombre', (es ? "Razón social" : "Legal name"), config?.nombre], ['regimenFiscal', (es ? "Régimen fiscal" : "Tax regime"), config?.regimenFiscal], ['cpFiscal', (es ? "CP fiscal" : "Tax postal code"), config?.cpFiscal], ['serie', (es ? "Serie" : "Series"), config?.serie], ['folioSiguiente', (es ? "Siguiente folio" : "Next invoice number"), config?.folioSiguiente], ['providerOrganizationId', (es ? "ID de organización Facturapi" : "Facturapi organization ID"), config?.providerOrganizationId], ['credentialEnvRef', (es ? "Nombre de variable: FACTURAPI_TEST_KEY_WOLF (no la clave)" : "Variable name: FACTURAPI_TEST_KEY_WOLF (enter the name only)"), config?.credentialEnvRef], ['serviceProduct', (es ? "Clave SAT servicios (provisional)" : "SAT service code (provisional)"), d.serviceProduct ?? '78181500'], ['serviceUnit', (es ? "Unidad servicio (provisional)" : "Service unit (provisional)"), d.serviceUnit ?? 'E48'], ['partProduct', (es ? "Clave SAT refacción por defecto (revisar con contador)" : "Default SAT part code (review with accountant)"), d.partProduct], ['partUnit', (es ? "Unidad refacción (provisional)" : "Part unit (provisional)"), d.partUnit ?? 'H87']].map(([name, label, value]) => <label key={String(name)}>{String(label)}<input className={input} name={String(name)} required={name !== 'partProduct'} defaultValue={value == null ? '' : String(value)} readOnly={!!config && name === 'rfc'}/></label>)}</div><p>{es ? "Objeto 02 e IVA 16% en esta fase. Propuestas configurables de clasificación, revisar con contador. Otros tratamientos requieren ampliar el cálculo; no se asignan silenciosamente." : "This phase supports tax object 02 and 16% VAT. Review the proposed classifications with your accountant. Other tax treatments require changes to the calculation."}</p><label className="block"><input type="checkbox" name="activo" defaultChecked={config?.activo}/>{es ? " Emisor activo únicamente en sandbox" : " Enable issuer in sandbox only"}</label><button className={button} disabled={pending}>{es ? "Guardar configuración" : "Save settings"}</button></form>
 {config && <form className="space-y-3" onSubmit={e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget), form = e.currentTarget;
                run(async () => {
                    try {
                        await uploadFiscalCsd(config.id, f);
                    }
                    finally {
                        form.reset();
                    }
                });
            }}><h3 className="font-bold">{es ? "CSD de prueba · cifrado local" : "Test CSD · local encryption"}</h3><p>{config.csdSerial ? (es ? "Certificado: " : "Certificate: ") + config.csdSerial : (es ? "Sin certificado cargado" : "No certificate uploaded")}{config.csdExpiresAt ? (es ? " · Vence " : " · Expires ") + config.csdExpiresAt : ''}</p>{config.csdExpiring && <p className={styles.warningText}>{es ? "El certificado vence en menos de 30 días o está vencido." : "The certificate has expired or expires in less than 30 days."}</p>}<p>{es ? "No subas CSD real. El sandbox del PAC utiliza sus certificados de prueba; esta carga valida y cifra localmente, sin subirlo al PAC." : "Use a test CSD only. The PAC sandbox uses its own test certificates. This upload validates and encrypts the files locally without sending them to the PAC."}</p><label className="block">{es ? "Archivo .cer" : ".cer file"}<input className={input} name="cer" type="file" accept=".cer" required/></label><label className="block">{es ? "Archivo .key" : ".key file"}<input className={input} name="key" type="file" accept=".key" required/></label><label className="block">{es ? "Contraseña CSD" : "CSD password"}<input className={input} name="password" type="password" autoComplete="new-password" maxLength={256} required/></label><button className={button} disabled={pending}>{es ? "Validar y cifrar CSD de prueba" : "Validate and encrypt test CSD"}</button></form>}<p role="alert" className={styles.danger}>{error}</p></div>;
}
export function FiscalSatForm({ es = true, id, label, product, unit }: {
    es?: boolean;
    id: string;
    label: string;
    product: string | null;
    unit: string | null;
}) {
    const [error, setError] = useState(''), [pending, start] = useTransition();
    const router = useRouter();
    return <form className="my-3 grid gap-2 rounded-lg border border-slate-400 p-3 sm:grid-cols-3" onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            start(async () => {
                try {
                    await saveFiscalClassification('order', id, { claveProdServ: f.get('product'), claveUnidad: f.get('unit'), objetoImp: '02' });
                    setError((es ? "Guardado" : "Saved"));
                    router.refresh();
                }
                catch (e) {
                    setError(translateServerMessage(message(e), es ? 'es' : 'en'));
                }
            });
        }}><strong className="sm:col-span-3">{label}{es ? " · Clasificación SAT" : " · SAT classification"}</strong><label>{es ? "Clave producto/servicio" : "Product/service code"}<input name="product" className={input} defaultValue={product ?? ''} required pattern="[0-9]{8}"/></label><label>{es ? "Clave unidad" : "Unit code"}<input name="unit" className={input} defaultValue={unit ?? ''} required pattern="[A-Z0-9]{2,3}"/></label><button className={button} disabled={pending}>{es ? "Guardar (objeto 02)" : "Save (tax object 02)"}</button><p role="status" className="sm:col-span-3">{error}</p></form>;
}
