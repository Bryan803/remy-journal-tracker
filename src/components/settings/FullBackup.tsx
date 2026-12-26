'use client';

import { useState } from 'react';
import { Select } from '@/components/ui/Select';
import { buildBackup, importBackupChunk, removeReplacedBackupRows } from '@/actions/backup';
import { backupSections, backupTables, chunkRows, parseBackup, type Backup, type BackupSection } from '@/lib/backup/schema';
import { matchExistingIds, needsExistingRows } from '@/lib/backup/match';

function downloadBackup(data: string) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/yaml' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = `remy-backup-${new Date().toISOString().slice(0, 10)}.yaml`; anchor.click(); URL.revokeObjectURL(url);
}
const label = (section: BackupSection) => section.replaceAll('_', ' ');
export default function FullBackup({ privateUnlocked }: { privateUnlocked: boolean }) {
  const [sections, setSections] = useState<BackupSection[]>(backupSections);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [backup, setBackup] = useState<Backup | null>(null);
  const [importSections, setImportSections] = useState<BackupSection[]>([]);
  const [modes, setModes] = useState<Partial<Record<BackupSection, 'merge' | 'replace'>>>({});
  const [confirmations, setConfirmations] = useState<Partial<Record<BackupSection, string>>>({});
  const [results, setResults] = useState<string[]>([]);
  async function exportBackup() {
    setBusy(true); setMessage('');
    try {
      const result = await buildBackup({ sections, includePrivate });
      if (result.error || !result.data) throw new Error(result.error ?? 'Backup failed');
      downloadBackup(result.data); setMessage('Backup downloaded. Keep it somewhere safe.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Backup failed'); }
    finally { setBusy(false); }
  }
  async function readBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setBackup(null); setResults([]); setMessage(''); setModes({}); setConfirmations({});
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Backup exceeds 20 MB');
      const parsed = parseBackup(await file.text());
      for (const tables of Object.values(parsed.sections)) for (const rows of Object.values(tables)) chunkRows(rows);
      setBackup(parsed); setImportSections(backupSections.filter((section) => parsed.sections[section]));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Cannot read backup'); }
  }
  async function importBackup() {
    if (!backup || !importSections.length) return;
    setBusy(true); setMessage(''); setResults([]);
    const summary: string[] = []; let failed = false; let before: Backup | null = null;
    try {
      const replacing = importSections.filter((section) => modes[section] === 'replace');
      if (replacing.some((section) => confirmations[section] !== section)) throw new Error('Type each section name to confirm Replace');
      // Rows the account already has under other ids are written onto, not inserted beside.
      let restoring = backup;
      if (replacing.length || needsExistingRows(backup)) {
        const result = await buildBackup({ sections: backupSections, includePrivate: privateUnlocked });
        if (result.error || !result.data) throw new Error(result.error ?? (replacing.length ? 'Safety backup failed; nothing imported' : 'Could not read your current data; nothing imported'));
        const current = parseBackup(result.data, true);
        if (replacing.length) {
          if (new Blob([result.data]).size > 20 * 1024 * 1024) throw new Error('Safety backup exceeds 20 MB; nothing imported');
          before = current; downloadBackup(result.data);
        }
        restoring = matchExistingIds(backup, current, replacing);
      }
      for (const section of backupSections.filter((section) => importSections.includes(section))) {
        let imported = 0; let skipped = 0;
        try {
          for (const table of backupTables[section]) {
            const rows = restoring.sections[section]?.[table]; if (!rows) continue;
            for (const chunk of chunkRows(rows)) {
              const result = await importBackupChunk({ section, table, rows: chunk, mode: modes[section] ?? 'merge', confirmation: confirmations[section] });
              if (result.error) throw new Error(result.error);
              imported += result.imported; skipped += result.skipped;
            }
          }
          summary.push(`${label(section)}: ${imported} imported, ${skipped} existing IDs skipped.`);
        } catch (error) { failed = true; summary.push(`${label(section)}: ${imported} imported before error — ${error instanceof Error ? error.message : 'Import failed'}`); }
        setResults([...summary]);
      }
      // Only remove omitted rows after ALL writes succeeded, children first.
      if (before && !failed) {
        for (const section of [...backupSections].reverse().filter((section) => replacing.includes(section))) {
          for (const table of [...backupTables[section]].reverse()) {
            const rows = restoring.sections[section]?.[table]; if (!rows) continue;
            const keep = new Set(rows.map((row) => row.id));
            const ids = (before.sections[section]?.[table] ?? []).map((row) => row.id as string).filter((id) => !keep.has(id));
            for (let offset = 0; offset < ids.length; offset += 100) {
              const result = await removeReplacedBackupRows({ section, table, ids: ids.slice(offset, offset + 100), confirmation: confirmations[section]! });
              if (result.error) { failed = true; summary.push(`${label(section)} cleanup: ${result.error}`); break; }
              summary.push(`${label(section)}: ${result.removed} omitted ${table} rows removed.`);
            }
          }
        }
      } else if (before && failed) summary.push('Replacement cleanup skipped because an import failed. Existing rows were retained.');
      setResults(summary); setMessage(failed ? 'Finished with errors. Successful chunks remain; review the summary before retrying.' : 'Import complete. Reload other pages to see your restored data.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Import failed'); }
    finally { setBusy(false); }
  }
  return <section className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6">
    <h2 className="font-semibold">Full backup</h2>
    <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">An editable YAML backup with original IDs. Images are referenced, not embedded. Calendar connections and your Private PIN are not exported.</p>
    <fieldset disabled={busy} className="mt-4"><legend className="text-sm font-medium">Sections to export</legend><div className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3">{backupSections.map((section) => <label key={section} className="flex min-h-11 items-center gap-2 text-sm capitalize"><input type="checkbox" checked={sections.includes(section)} onChange={(event) => setSections(event.target.checked ? [...sections, section] : sections.filter((item) => item !== section))} className="accent-[var(--primary)]" />{label(section)}</label>)}</div></fieldset>
    <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={includePrivate} onChange={(event) => setIncludePrivate(event.target.checked)} disabled={!privateUnlocked || busy} aria-describedby="backup-private-help" />Include private items</label>
    <p id="backup-private-help" className="text-xs text-[var(--muted-foreground)]">{privateUnlocked ? 'Private items will be readable in the downloaded file.' : 'Unlock Private, then reload this page to include private items.'}</p>
    <button type="button" disabled={busy || !sections.length} onClick={exportBackup} className="mt-4 min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-foreground)] disabled:opacity-50">{busy ? 'Preparing…' : 'Download YAML backup'}</button>
    <div className="mt-6 border-t border-[var(--border)] pt-5"><h3 className="font-medium">Restore a YAML backup</h3>
      <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">Merge inserts new IDs and skips existing ones, including rows with the same name or date. Replace applies edits and removes omitted rows after successful import. A full safety backup downloads first, including private items when unlocked. Referenced rows cannot be removed until their dependants are removed.</p>
      <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-[var(--border)] px-4 text-sm focus-within:ring-2 focus-within:ring-[var(--ring)]"><input aria-label="Choose YAML backup" type="file" accept=".yaml,.yml" disabled={busy} onChange={readBackup} className="sr-only" />Choose YAML backup</label>
      {backup && <fieldset disabled={busy} className="mt-4 space-y-3"><legend className="mb-2 text-sm font-medium">Preview and import options</legend>{backupSections.filter((section) => backup.sections[section]).map((section) => <div key={section} className="rounded-xl border border-[var(--border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex min-h-11 items-center gap-2 text-sm capitalize"><input type="checkbox" checked={importSections.includes(section)} onChange={(event) => setImportSections(event.target.checked ? [...importSections, section] : importSections.filter((item) => item !== section))} />{label(section)} · {Object.values(backup.sections[section]!).reduce((count, rows) => count + rows.length, 0)} rows</label>
          <Select aria-label={`${section} import mode`} disabled={busy} value={modes[section] ?? 'merge'} onChange={(event) => setModes({ ...modes, [section]: event.target.value as 'merge' | 'replace' })} className="min-h-11 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm"><option value="merge">Merge</option><option value="replace">Replace</option></Select></div>
        {modes[section] === 'replace' && <label className="mt-2 block text-sm">Type <code>{section}</code> to confirm Replace<input aria-label={`Confirm Replace ${section}`} value={confirmations[section] ?? ''} onChange={(event) => setConfirmations({ ...confirmations, [section]: event.target.value })} className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3" /></label>}
      </div>)}<button type="button" disabled={busy || !importSections.length || importSections.some((section) => modes[section] === 'replace' && confirmations[section] !== section)} onClick={importBackup} className="min-h-11 rounded-xl border border-[var(--border)] px-4 text-sm font-medium disabled:opacity-50">{busy ? 'Working…' : 'Import selected sections'}</button></fieldset>}
      {!!results.length && <ul aria-label="Import results" className="mt-4 list-disc space-y-2 pl-5 text-sm">{results.map((result, index) => <li key={index}>{result}</li>)}</ul>}
    </div>
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}
