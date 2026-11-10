"use client";

import { useMemo, useState } from "react";
import { PRESET_LABEL, rangeFor, type Preset } from "@/lib/dashboard";

/** Period state shared by the report tabs: a preset or a custom range. */
export function usePeriod(initial: Preset = "month") {
  const [preset, setPreset] = useState<Preset>(initial);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const range = useMemo(() => rangeFor(preset, customFrom, customTo), [preset, customFrom, customTo]);
  const valid = !!range.from && !!range.to && range.from <= range.to;
  return { preset, setPreset, customFrom, setCustomFrom, customTo, setCustomTo, range, valid };
}

export function PeriodPicker({ p }: { p: ReturnType<typeof usePeriod> }) {
  return (
    <>
      <label className="block text-xs font-semibold text-slate-500">Period
        <select className="field mt-1 w-44 text-sm font-normal text-slate-900" value={p.preset} onChange={(e) => p.setPreset(e.target.value as Preset)}>
          {(Object.keys(PRESET_LABEL) as Preset[]).map((k) => <option key={k} value={k}>{PRESET_LABEL[k]}</option>)}
        </select>
      </label>
      {p.preset === "custom" && (
        <>
          <label className="block text-xs font-semibold text-slate-500">From<input className="field mt-1 text-sm font-normal text-slate-900" type="date" value={p.customFrom} max={p.customTo || undefined} onChange={(e) => p.setCustomFrom(e.target.value)} /></label>
          <label className="block text-xs font-semibold text-slate-500">To<input className="field mt-1 text-sm font-normal text-slate-900" type="date" value={p.customTo} min={p.customFrom || undefined} onChange={(e) => p.setCustomTo(e.target.value)} /></label>
        </>
      )}
    </>
  );
}
