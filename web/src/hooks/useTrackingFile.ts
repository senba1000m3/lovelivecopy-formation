import { useEffect, useState } from "react";
import type { FormationDocument } from "@shared/schema/formation.ts";
import { baseUrl, expandCompactSong, isCompactSong } from "../lib/songLoader";

let cached: { file: string; request: Promise<FormationDocument> } | undefined;

function load(file: string) {
  if (cached?.file === file) return cached.request;
  const request = fetch(baseUrl(file)).then(async res => {
    if (!res.ok) throw new Error(`tracking ${res.status}`);
    const data: unknown = await res.json();
    if (!isCompactSong(data)) throw new Error("Invalid tracking file");
    return expandCompactSong(data);
  });
  cached = { file, request };
  return request;
}

export function useTrackingFile(file?: string) {
  const [result, setResult] = useState<{ file: string; doc: FormationDocument | null }>();
  useEffect(() => {
    if (!file) return;
    let current = true;
    const request = load(file);
    request.then(doc => {
      if (current) setResult({ file, doc });
    }).catch(() => {
      if (cached?.request === request) cached = undefined;
      if (current) setResult({ file, doc: null });
    });
    return () => { current = false; };
  }, [file]);
  const doc = result?.file === file ? result?.doc : undefined;
  return { doc, failed: doc === null };
}
