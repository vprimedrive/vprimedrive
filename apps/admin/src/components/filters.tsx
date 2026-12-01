"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Input, Select } from "./ui";

/** URL-driven search + select filters so lists are shareable and server-rendered. */
export function Filters({ search, selects }: { search?: string; selects?: Array<{ name: string; label: string; options: Array<[string, string]> }> }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  function update(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value); else next.delete(key);
    next.delete("page");
    router.replace(`${path}?${next.toString()}`);
  }
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get("q") ?? "") !== q) update("q", q); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
      {search && <Input className="max-w-xs" placeholder={search} value={q} onChange={(e) => setQ(e.target.value)} />}
      {selects?.map((s) => (
        <Select key={s.name} aria-label={s.label} value={params.get(s.name) ?? ""} onChange={(e) => update(s.name, e.target.value)}>
          <option value="">{s.label}: all</option>
          {s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      ))}
    </div>
  );
}
