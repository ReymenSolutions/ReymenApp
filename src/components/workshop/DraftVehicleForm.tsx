"use client";

import { useState } from "react";
import { completeDraftVehicle } from "@/actions/workshop";
import { getErrorMessage } from "@/lib/user-error";
import { useRefreshSuccess } from "./useWorkshopAttempt";

type Props = {
  es:boolean; quoteId:string; quoteVersion:string; vehicleVersion:string; missingPlates:boolean; missingMileage:boolean;
  identifier:string|null; plateReason:string|null; mileageReason:string|null;
};

export function DraftVehicleForm(props: Props) {
  const {es,quoteId,identifier,missingPlates,missingMileage} = props;
  const [noPlates,setNoPlates] = useState(!!props.plateReason);
  const [unreadable,setUnreadable] = useState(!!props.mileageReason);
  const [version,setVersion] = useState<{quoteVersion:string;vehicleVersion:string}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const refresh = useRefreshSuccess();
  const current = {quoteVersion:props.quoteVersion,vehicleVersion:props.vehicleVersion};
  const field = "block w-full min-w-0 rounded-md border p-2";
  return <form className="w-full min-w-0 rounded-lg border p-3 text-sm" onChange={() => setVersion(version ?? current)} onSubmit={async e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (key:string) => String(data.get(key) ?? "");
    setBusy(true);
    setError("");
    try {
      await completeDraftVehicle({quoteId,...(version ?? current),noPlates:missingPlates && noPlates,unreadable:missingMileage && unreadable,
        plates:value("plates"),alternative:value("alternative"),mileage:value("mileage"),
        plateReason:value("plateReason"),mileageReason:value("mileageReason")});
      setVersion(undefined);
      refresh(es?"Datos del vehículo guardados":"Vehicle details saved");
    } catch (err) { setError(getErrorMessage(err, es?"Revisa el vehículo":"Check the vehicle")); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <legend className="font-semibold">{es?"Completar vehículo del borrador":"Complete draft vehicle details"}</legend>
      {missingPlates && <>
        <label className="block"><input type="checkbox" checked={noPlates} onChange={e=>setNoPlates(e.target.checked)}/> {es?"Sin placas":"No plates"}</label>
        {noPlates ? <>
          {identifier ? <p>ID · {identifier}</p> : <label>{es?"Otra identificación única del auto":"Other unique vehicle ID"}<input className={field} name="alternative" required minLength={3} maxLength={24}/></label>}
          <label>{es?"Motivo sin placas":"Reason for missing plates"}<input name="plateReason" required minLength={3} maxLength={500} className={field} defaultValue={props.plateReason ?? ""}/></label>
        </> : <label>{es?"Placas":"Plates"}<input className={field} name="plates" required maxLength={20}/></label>}
      </>}
      {missingMileage && <>
        <label className="block"><input type="checkbox" checked={unreadable} onChange={e=>setUnreadable(e.target.checked)}/> {es?"Odómetro no legible":"Unreadable odometer"}</label>
        {unreadable ? <label>{es?"Motivo de lectura imposible":"Reason mileage cannot be read"}<input className={field} name="mileageReason" required minLength={3} maxLength={500} defaultValue={props.mileageReason ?? ""}/></label>
          : <label>{es?"Kilometraje":"Mileage"}<input name="mileage" inputMode="numeric" required pattern="[0-9]{1,8}" className={field}/></label>}
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="rounded-lg border p-2 font-semibold">{es?"Guardar identificación":"Save vehicle identification"}</button>
    </fieldset>
  </form>;
}
