"use client";

import { DatePicker } from "./DatePicker";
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
        <select className="field mt-1 w-44 font-normal" value={p.preset} onChange={(e) => p.setPreset(e.target.value as Preset)}>
          {(Object.keys(PRESET_LABEL) as Preset[]).map((k) => <option key={k} value={k}>{PRESET_LABEL[k]}</option>)}
        </select>
      </label>
      {p.preset === "custom" && (
        <>
          <label className="block text-xs font-semibold text-slate-500">From<DatePicker value={p.customFrom} onChange={(v) => p.setCustomFrom(v)} max={p.customTo || undefined} className="mt-1" /></label>
          <label className="block text-xs font-semibold text-slate-500">To<DatePicker value={p.customTo} onChange={(v) => p.setCustomTo(v)} min={p.customFrom || undefined} className="mt-1" /></label>
        </>
      )}
    </>
  );
}
