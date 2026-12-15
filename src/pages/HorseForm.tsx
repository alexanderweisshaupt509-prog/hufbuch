import { FormEvent, useState } from "react";
import { Horse, must, refreshAll, sb, uploadFile } from "../lib/supabase";
import { ErrorBox, Field, FilePick, Img, PendingPhotos, Sheet } from "../components/ui";

const BREEDS = [
  "Shetlandpony", "Mini-Shetlandpony", "Welsh Pony", "Haflinger", "Islandpferd", "Fjordpferd", "Connemara",
  "Deutsches Reitpony", "Tinker", "Norweger", "Quarter Horse", "Araber", "Friese", "Warmblut", "Kaltblut", "Mix",
];

export default function HorseForm({ horse, onSaved, onClose, inline }: { horse?: Horse; onSaved?: (h: Horse) => void; onClose?: () => void; inline?: boolean }) {
  const [f, setF] = useState({
    name: horse?.name ?? "",
    breed: horse?.breed ?? "",
    birth_date: horse?.birth_date ?? "",
    sex: horse?.sex ?? "",
    height_cm: horse?.height_cm?.toString() ?? "",
    weight_kg: horse?.weight_kg?.toString() ?? "",
    hoof_interval_weeks: (horse?.hoof_interval_weeks ?? 7).toString(),
    notes: horse?.notes ?? "",
  });
  const [photo, setPhoto] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!f.name.trim()) { setErr("Bitte einen Namen eingeben."); return; }
    setBusy(true); setErr(null);
    try {
      let photo_path = horse?.photo_path ?? null;
      if (photo[0]) photo_path = (await uploadFile(photo[0], "profil", 800)).path;
      const row = {
        name: f.name.trim(),
        breed: f.breed || null,
        birth_date: f.birth_date || null,
        sex: f.sex || null,
        height_cm: f.height_cm ? Number(f.height_cm) : null,
        weight_kg: f.weight_kg ? Number(f.weight_kg.replace(",", ".")) : null,
        hoof_interval_weeks: Number(f.hoof_interval_weeks) || 7,
        notes: f.notes || null,
        photo_path,
      };
      const saved = horse
        ? await must<Horse>(sb.from("horses").update(row).eq("id", horse.id).select().single())
        : await must<Horse>(sb.from("horses").insert(row).select().single());
      refreshAll();
      onSaved?.(saved);
      onClose?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <form onSubmit={save} className="form">
      <div className="photo-row">
        {photo.length ? <PendingPhotos files={photo} onRemove={() => setPhoto([])} /> : <Img path={horse?.photo_path} className="avatar big" />}
        <FilePick label={horse?.photo_path || photo.length ? "Foto ändern" : "Foto wählen"} multiple={false} onFiles={setPhoto} />
      </div>
      <Field label="Name *"><input value={f.name} onChange={set("name")} required /></Field>
      <Field label="Rasse">
        <input list="breeds" value={f.breed} onChange={set("breed")} placeholder="z. B. Shetlandpony" />
        <datalist id="breeds">{BREEDS.map((b) => <option key={b} value={b} />)}</datalist>
      </Field>
      <div className="row2">
        <Field label="Geburtsdatum"><input type="date" value={f.birth_date} onChange={set("birth_date")} /></Field>
        <Field label="Geschlecht">
          <select value={f.sex} onChange={set("sex")}>
            <option value="">–</option><option>Stute</option><option>Wallach</option><option>Hengst</option>
          </select>
        </Field>
      </div>
      <div className="row2">
        <Field label="Stockmaß (cm)"><input inputMode="numeric" value={f.height_cm} onChange={set("height_cm")} /></Field>
        <Field label="Gewicht (kg)"><input inputMode="decimal" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
      </div>
      <Field label="Hufpflege alle … Wochen" hint="Für die Erinnerung an den nächsten Termin">
        <input inputMode="numeric" value={f.hoof_interval_weeks} onChange={set("hoof_interval_weeks")} />
      </Field>
      <Field label="Notizen"><textarea rows={3} value={f.notes} onChange={set("notes")} placeholder="Charakter, Besonderheiten, Allergien …" /></Field>
      <ErrorBox error={err} />
      {inline && <button className="btn" disabled={busy}>{busy ? "Speichert …" : "Speichern"}</button>}
    </form>
  );

  if (inline) return body;
  return (
    <Sheet title={horse ? "Tier bearbeiten" : "Neues Tier"} onClose={onClose!} footer={<button className="btn" disabled={busy} onClick={() => save()}>{busy ? "Speichert …" : "Speichern"}</button>}>
      {body}
    </Sheet>
  );
}
