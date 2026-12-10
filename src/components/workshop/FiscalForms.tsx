'use client';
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
const fields = [['rfc', 'RFC'], ['nombre', 'Nombre / razón social'], ['regimenFiscal', 'Régimen fiscal'], ['cpFiscal', 'CP fiscal'], ['usoCfdiDefault', 'Uso CFDI']] as const;
function ReceiverInputs({ data, set }: {
    data: Receiver;
    set: (v: Receiver) => void;
}) { return <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key, label]) => <label key={key}>{label}<input className={input} required value={data[key]} maxLength={key === 'nombre' ? 254 : 13} onChange={e => set({ ...data, [key]: e.target.value })}/></label>)}</div>; }
function message(error: unknown) { return error instanceof Error ? error.message : 'No se completó la operación.'; }
export function FiscalPrepare({ orderId, configs, receiver }: {
    orderId: string;
    configs: {
        id: string;
        rfc: string;
    }[];
    receiver: Receiver;
}) {
    const [data, set] = useState(receiver), [configId, setConfig] = useState(configs[0]?.id ?? ''), [error, setError] = useState('');
    const [pending, start] = useTransition();
    const router = useRouter();
    return <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            setError('');
            start(async () => {
                try {
                    const id = await prepareFiscalInvoice(orderId, configId, data);
                    router.push('/portal/workshop/invoices?invoiceId=' + id);
                }
                catch (e) {
                    setError(message(e));
                }
            });
        }}><h2 className="text-xl font-bold">Datos fiscales del receptor</h2><p>Precargados del CRM. Corregir no modifica una factura ya emitida.</p><label>Emisor sandbox<select className={input} value={configId} onChange={e => setConfig(e.target.value)} required>{configs.map(c => <option key={c.id} value={c.id}>{c.rfc}</option>)}</select></label><ReceiverInputs data={data} set={set}/><p role="alert" className={styles.danger}>{error}</p><button className={button} disabled={pending || !configId}>Preparar vista previa</button></form>;
}
export function FiscalActions({ id, state, revision, cancelMotive, substitution }: {
    id: string;
    state: string;
    revision: number;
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
                setError(message(e));
            }
        });
    };
    return <div className="space-y-4">{['BORRADOR', 'INCIERTA', 'ENVIANDO'].includes(state) && <><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>Confirmo los datos y totales de esta vista previa. Emitir únicamente en sandbox.</label><button className={button} disabled={pending || !confirmed} onClick={() => run(() => stampFiscalInvoice(id, true, revision))}>{state === 'BORRADOR' ? 'Timbrar en sandbox' : 'Conciliar / recuperar resultado'}</button><p>Tras un resultado incierto espera 90 segundos. La conciliación conserva la misma operación; no crea otra factura.</p></>}
 {['TIMBRADA', 'CANCELADA', 'CANCELACION_PENDIENTE'].includes(state) && <><div className="flex flex-wrap gap-3">{['pdf', 'xml'].map(f => <a className={button} key={f} href={`/api/workshop/invoices/${id}/${f}`}>Descargar {f.toUpperCase()}</a>)}</div><form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run(() => emailFiscalInvoice(id, email)); }}><label>Correo de reenvío<input className={input} type="email" required value={email} onChange={e => setEmail(e.target.value)}/></label><button className={button} disabled={pending}>Reenviar por correo</button></form><button className={button} disabled={pending} onClick={() => run(async () => setLinks(await shareFiscalInvoice(id)))}>Preparar enlaces para WhatsApp</button>{links && <a className="block underline" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + encodeURIComponent('Factura sandbox. Enlaces privados válidos 15 minutos. PDF: ' + links.pdf + ' XML: ' + links.xml)}>Abrir WhatsApp con los enlaces</a>}</>}
 {['TIMBRADA', 'CANCELACION_PENDIENTE'].includes(state) && <form className="space-y-3 border-t border-slate-400 pt-4" onSubmit={e => { e.preventDefault(); run(() => cancelFiscalInvoice(id, motive, sub)); }}><h3 className="font-semibold">Cancelación SAT (sandbox)</h3><select aria-label="Motivo SAT" disabled={state === "CANCELACION_PENDIENTE"} className={input} value={motive} onChange={e => setMotive(e.target.value)}>{[['01', '01 · Errores con relación'], ['02', '02 · Errores sin relación'], ['03', '03 · No se realizó la operación'], ['04', '04 · Operación nominativa relacionada en factura global']].map(([m, label]) => <option value={m} key={m}>{label}</option>)}</select><label>UUID sustituto (obligatorio para motivo 01)<input className={input} required={motive === '01'} readOnly={state === "CANCELACION_PENDIENTE"} value={sub} onChange={e => setSub(e.target.value)}/></label><button className={button} disabled={pending}>{state === 'CANCELACION_PENDIENTE' ? 'Consultar cancelación' : 'Solicitar cancelación'}</button><p>Se conserva el comprobante y solo se marca cancelado cuando lo confirma el PAC.</p></form>}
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
export function FiscalConfigForm({ config }: {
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
                setError(message(e));
            }
        });
    };
    return <div className="space-y-5"><form className="space-y-4" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveFiscalConfig({ rfc: f.get('rfc'), nombre: f.get('nombre'), regimenFiscal: f.get('regimenFiscal'), cpFiscal: f.get('cpFiscal'), serie: f.get('serie'), folioSiguiente: Number(f.get('folioSiguiente')), providerOrganizationId: f.get('providerOrganizationId'), credentialEnvRef: f.get('credentialEnvRef'), activo: f.get('activo') === 'on', defaults: { serviceProduct: f.get('serviceProduct'), serviceUnit: f.get('serviceUnit'), partProduct: f.get('partProduct') || null, partUnit: f.get('partUnit'), objetoImp: '02', iva: '0.16', cardPaymentForm: f.get('cardPaymentForm') || null } })); }}><h2 className="text-xl font-bold">{config ? 'Emisor ' + config.rfc : 'Agregar emisor sandbox'}</h2><div className="grid gap-3 sm:grid-cols-2">{[['rfc', 'RFC', config?.rfc], ['nombre', 'Razón social', config?.nombre], ['regimenFiscal', 'Régimen fiscal', config?.regimenFiscal], ['cpFiscal', 'CP fiscal', config?.cpFiscal], ['serie', 'Serie', config?.serie], ['folioSiguiente', 'Siguiente folio', config?.folioSiguiente], ['providerOrganizationId', 'ID de organización Facturapi', config?.providerOrganizationId], ['credentialEnvRef', 'Nombre de variable: FACTURAPI_TEST_KEY_WOLF (no la clave)', config?.credentialEnvRef], ['serviceProduct', 'Clave SAT servicios (provisional)', d.serviceProduct ?? '78181500'], ['serviceUnit', 'Unidad servicio (provisional)', d.serviceUnit ?? 'E48'], ['partProduct', 'Clave SAT refacción por defecto (validar con contador)', d.partProduct], ['partUnit', 'Unidad refacción (provisional)', d.partUnit ?? 'H87']].map(([name, label, value]) => <label key={String(name)}>{String(label)}<input className={input} name={String(name)} required={name !== 'partProduct'} defaultValue={value == null ? '' : String(value)} readOnly={!!config && name === 'rfc'}/></label>)}</div><label>Forma SAT para cobros con tarjeta<select className={input} name="cardPaymentForm" defaultValue={String(d.cardPaymentForm ?? '')}><option value="">Sin definir: bloquear tarjeta</option><option value="04">04 · Crédito</option><option value="28">28 · Débito</option></select></label><p>Objeto 02 e IVA 16% en esta fase. Propuestas configurables de clasificación, pendientes de validar con el contador. Otros tratamientos requieren ampliar el cálculo; no se asignan silenciosamente.</p><label className="block"><input type="checkbox" name="activo" defaultChecked={config?.activo}/> Emisor activo únicamente en sandbox</label><button className={button} disabled={pending}>Guardar configuración</button></form>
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
            }}><h3 className="font-bold">CSD de prueba · cifrado local</h3><p>{config.csdSerial ? 'Certificado: ' + config.csdSerial : 'Sin certificado cargado'}{config.csdExpiresAt ? ' · Vence ' + config.csdExpiresAt : ''}</p>{config.csdExpiring && <p className={styles.warningText}>El certificado vence en menos de 30 días o está vencido.</p>}<p>No subas CSD real. El sandbox del PAC utiliza sus certificados de prueba; esta carga valida y cifra localmente, sin subirlo al PAC.</p><label className="block">Archivo .cer<input className={input} name="cer" type="file" accept=".cer" required/></label><label className="block">Archivo .key<input className={input} name="key" type="file" accept=".key" required/></label><label className="block">Contraseña CSD<input className={input} name="password" type="password" autoComplete="new-password" maxLength={256} required/></label><button className={button} disabled={pending}>Validar y cifrar CSD de prueba</button></form>}<p role="alert" className={styles.danger}>{error}</p></div>;
}
export function FiscalSatForm({ id, label, product, unit }: {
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
                    setError('Guardado');
                    router.refresh();
                }
                catch (e) {
                    setError(message(e));
                }
            });
        }}><strong className="sm:col-span-3">{label} · Clasificación SAT</strong><label>Clave producto/servicio<input name="product" className={input} defaultValue={product ?? ''} required pattern="[0-9]{8}"/></label><label>Clave unidad<input name="unit" className={input} defaultValue={unit ?? ''} required pattern="[A-Z0-9]{2,3}"/></label><button className={button} disabled={pending}>Guardar (objeto 02)</button><p role="status" className="sm:col-span-3">{error}</p></form>;
}
