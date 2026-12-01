import { useCallback, useEffect, useState } from 'react';
import {
  addChecklistItem,
  ApiError,
  BundleListItem,
  ChecklistItem,
  createVersion,
  Ddcl,
  deleteChecklistItem,
  deleteDdcl,
  deleteRollbackItem,
  duplicateChecklistItem,
  executeDdcl,
  getDdcl,
  installBundle,
  listBundles,
  ParameterValues,
  patchChecklistItem,
  patchDates,
  patchHeader,
  patchRollbackItem,
  ReleaseHeaderInput,
  rollbackDdcl,
  RollbackItem,
  Step,
  submitDdcl,
} from '../api';
import { useDdclLock } from '../useDdclLock';
import { HEADER_FIELDS } from './ComposeScreen';

interface Props {
  ddclId: string;
  steps: Step[];
  canWrite: boolean;
  /** Admin only: the delete button (the backend enforces it, BR3.16). */
  canDelete: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
}

type Draft = Record<string, ParameterValues>;
type StatusAction = 'submit' | 'execute' | 'rollback';

/** "2026-11-01T08:00:00.000Z" -> "2026-11-01T08:00" for a datetime-local input (shown and sent as UTC). */
const toInput = (iso: string | null): string => (iso ? iso.slice(0, 16) : '');
const fromInput = (v: string): string | undefined => (v ? `${v}:00Z` : undefined);

const STATUS_BUTTONS: Record<StatusAction, { from: string; label: string }> = {
  submit: { from: 'Draft', label: 'Tandai Sudah Dikirim' },
  execute: { from: 'Sudah Dikirim', label: 'Tandai Tereksekusi' },
  rollback: { from: 'Tereksekusi', label: 'Tandai Rollback' },
};

/** The screen where a DDCL is composed (U3): header, checklist, rollback, capture table, status, versions, lock. */
export function DdclEditorScreen({ ddclId, steps, canWrite, canDelete, onOpen, onClose }: Props) {
  const [ddcl, setDdcl] = useState<Ddcl | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latestId, setLatestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [bundles, setBundles] = useState<BundleListItem[]>([]);

  // What the person is typing; it survives a failed save (the server's answer never clears it).
  const [headerDraft, setHeaderDraft] = useState<ReleaseHeaderInput & { title?: string }>({});
  const [badFields, setBadFields] = useState<string[]>([]);
  const [itemDrafts, setItemDrafts] = useState<Draft>({});
  const [rollbackDrafts, setRollbackDrafts] = useState<Draft>({});
  const [stepId, setStepId] = useState('');
  const [position, setPosition] = useState('');
  const [bundleId, setBundleId] = useState('');
  const [statusDate, setStatusDate] = useState('');
  const [rollbackNote, setRollbackNote] = useState('');
  const [dateDraft, setDateDraft] = useState<{ sentAt: string; executedAt: string; rolledBackAt: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isDraft = ddcl?.status === 'Draft';
  const lock = useDdclLock({ ddclId, enabled: canWrite && isDraft, initial: ddcl?.lock ?? null });
  const editable = canWrite && isDraft && lock.state === 'holding';

  const load = useCallback(async () => {
    try {
      const d = await getDdcl(ddclId);
      setDdcl(d);
      setLoadError(null);
      return d;
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Terjadi kesalahan.');
      return null;
    }
  }, [ddclId]);

  useEffect(() => {
    void load().then((d) => {
      if (!d) return;
      setHeaderDraft({ title: d.title, ...nullsToEmpty(d.releaseHeader) });
      setDateDraft({ sentAt: toInput(d.sentAt), executedAt: toInput(d.executedAt), rolledBackAt: toInput(d.rolledBackAt) });
    });
    listBundles()
      .then(setBundles)
      .catch(() => undefined);
  }, [load]);

  /** One place for what a failed write means: the message, the lock loss, the newer version, the status. */
  function fail(err: unknown): void {
    if (!(err instanceof ApiError)) {
      setError('Terjadi kesalahan.');
      return;
    }
    if (err.status === 409 && (err.code === 'lock_required' || err.code === 'locked_by_other')) {
      lock.markLost(err.code, err.data);
      setError(null);
      return;
    }
    if (err.code === 'newer_version_exists') setLatestId((err.data?.latestId as string | null) ?? null);
    if (err.code === 'status_conflict') {
      setError(`${err.message} Muat ulang halaman ini untuk melihat status terbaru.`);
      void load();
      return;
    }
    setError(err.message);
    setBadFields(err.fields);
  }

  /** Runs a write, then reloads the DDCL. `keep` leaves the typed values alone on failure. */
  async function run<T>(fn: () => Promise<T>, after?: (result: T) => void): Promise<boolean> {
    setError(null);
    setBadFields([]);
    setNotice(null);
    setLatestId(null);
    setBusy(true);
    try {
      const result = await fn();
      after?.(result);
      await load();
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loadError && !ddcl) {
    return (
      <section data-testid="screen-editor">
        <p role="alert" data-testid="editor-load-error">
          {loadError}
        </p>
        <button type="button" data-testid="editor-close" onClick={onClose}>
          Kembali
        </button>
      </section>
    );
  }
  if (!ddcl) {
    return (
      <p role="status" data-testid="editor-loading">
        Memuat DDCL...
      </p>
    );
  }

  const values = (item: ChecklistItem | RollbackItem, drafts: Draft, name: string) =>
    drafts[item.id]?.[name] ?? item.parameterValues?.[name] ?? '';
  const setValue = (set: React.Dispatch<React.SetStateAction<Draft>>, item: ChecklistItem | RollbackItem, name: string, v: string) =>
    set((d) => ({ ...d, [item.id]: { ...(d[item.id] ?? item.parameterValues ?? {}), [name]: v } }));
  const clearDraft = (set: React.Dispatch<React.SetStateAction<Draft>>, id: string) =>
    set((d) => Object.fromEntries(Object.entries(d).filter(([key]) => key !== id)));

  const forwardSteps = steps.filter((s) => s.kind === 'forward');
  const lastItem = ddcl.checklistItems.length;
  const lastRollback = ddcl.rollbackItems.length;

  async function saveHeader() {
    const { title, ...rest } = headerDraft;
    const releaseHeader = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v ?? ''])) as ReleaseHeaderInput;
    // BR3.14: a derived version title ("<v1> vN") may exceed 200 characters, so it is sent only when changed.
    const titleChanged = title !== undefined && title !== ddcl?.title;
    await run(() => patchHeader(ddclId, titleChanged ? { title, releaseHeader } : { releaseHeader }));
  }

  async function changeStatus(action: StatusAction) {
    const at = fromInput(statusDate);
    const call = {
      submit: () => submitDdcl(ddclId, at ? { sentAt: at } : {}),
      execute: () => executeDdcl(ddclId, at ? { executedAt: at } : {}),
      rollback: () => rollbackDdcl(ddclId, { ...(at ? { rolledBackAt: at } : {}), ...(rollbackNote.trim() ? { rollbackNote } : {}) }),
    }[action];
    const ok = await run(call, (d) => setDateDraft({ sentAt: toInput(d.sentAt), executedAt: toInput(d.executedAt), rolledBackAt: toInput(d.rolledBackAt) }));
    if (ok) {
      setStatusDate('');
      setRollbackNote('');
    }
  }

  const rows = (list: Array<ChecklistItem | RollbackItem>, kind: 'item' | 'rb') =>
    list.map((it, i) => {
      const prefix = kind === 'item' ? 'item' : 'rb';
      const drafts = kind === 'item' ? itemDrafts : rollbackDrafts;
      const setDrafts = kind === 'item' ? setItemDrafts : setRollbackDrafts;
      const move = (to: number) =>
        run(() => (kind === 'item' ? patchChecklistItem(ddclId, it.id, { order: to }) : patchRollbackItem(ddclId, it.id, { order: to })));
      const save = () =>
        run(
          () => {
            const body = { parameterValues: { ...(it.parameterValues ?? {}), ...(drafts[it.id] ?? {}) } };
            return kind === 'item' ? patchChecklistItem(ddclId, it.id, body) : patchRollbackItem(ddclId, it.id, body);
          },
          () => clearDraft(setDrafts, it.id),
        );
      const last = kind === 'item' ? lastItem : lastRollback;
      return (
        <tr key={it.id} data-testid={`${prefix}-${it.id}`}>
          <td>{it.order}</td>
          <td>
            <span data-testid={`${prefix}-${it.id}-name`}>{it.step.name}</span>
            {kind === 'item' && (it as ChecklistItem).noRollback && (
              <em data-testid={`${prefix}-${it.id}-norollback`}> Belum ada rollback</em>
            )}
            {it.step.columns.map((c, ci) => (
              <div key={ci}>
                {c.label && <strong>{c.label}</strong>}
                {c.lines.map((line, li) => (
                  <div key={li}>{line}</div>
                ))}
              </div>
            ))}
          </td>
          <td>
            {it.variables.map((name) => (
              <label key={name}>
                {name}{' '}
                <input
                  data-testid={`${prefix}-${it.id}-value-${name}`}
                  value={values(it, drafts, name) ?? ''}
                  readOnly={!editable}
                  onChange={(e) => setValue(setDrafts, it, name, e.target.value)}
                />
              </label>
            ))}
          </td>
          {editable && (
            <td>
              {it.variables.length > 0 && (
                <button type="button" data-testid={`${prefix}-${it.id}-save`} disabled={busy} onClick={save}>
                  Simpan nilai
                </button>
              )}
              <button type="button" data-testid={`${prefix}-${it.id}-up`} disabled={busy || i === 0} onClick={() => move(it.order - 1)}>
                Naik
              </button>
              <button type="button" data-testid={`${prefix}-${it.id}-down`} disabled={busy || i === last - 1} onClick={() => move(it.order + 1)}>
                Turun
              </button>
              {kind === 'item' && (
                <button type="button" data-testid={`${prefix}-${it.id}-dup`} disabled={busy} onClick={() => run(() => duplicateChecklistItem(ddclId, it.id))}>
                  Duplikasi
                </button>
              )}
              <button
                type="button"
                data-testid={`${prefix}-${it.id}-del`}
                disabled={busy}
                onClick={() => run(() => (kind === 'item' ? deleteChecklistItem(ddclId, it.id) : deleteRollbackItem(ddclId, it.id)))}
              >
                Hapus
              </button>
            </td>
          )}
        </tr>
      );
    });

  const statusButton = (Object.keys(STATUS_BUTTONS) as StatusAction[]).find((a) => STATUS_BUTTONS[a].from === ddcl.status);

  return (
    <section data-testid="screen-editor">
      <h2>
        <span data-testid="editor-title">{ddcl.title}</span> — <span data-testid="editor-status">{ddcl.status}</span>
      </h2>

      <div>
        <label htmlFor="version-select">Versi</label>
        <select id="version-select" data-testid="version-select" value={ddcl.id} onChange={(e) => onOpen(e.target.value)}>
          {ddcl.versions.map((v) => (
            <option key={v.id} value={v.id}>
              {`v${v.versionNumber} — ${v.title} (${v.status})`}
            </option>
          ))}
        </select>
        <button type="button" data-testid="editor-close" onClick={onClose}>
          Tutup
        </button>
      </div>

      {canWrite && isDraft && lock.state === 'heldByOther' && (
        <p role="status" data-testid="lock-readonly-notice">
          Sedang diedit oleh {lock.holder?.lockedBy ?? 'pengguna lain'}
          {lock.holder?.lockExpiresAt ? ` (lock berakhir ${new Date(lock.holder.lockExpiresAt).toLocaleTimeString('id-ID')})` : ''}.
          Anda melihat DDCL ini dalam mode baca.
          <button type="button" data-testid="lock-retake" onClick={() => void lock.take()}>
            Coba ambil lock
          </button>
        </p>
      )}
      {canWrite && isDraft && lock.state === 'lost' && (
        <p role="alert" data-testid="lock-lost-banner">
          Lock habis atau diambil orang lain. Isian Anda tetap ada di layar.
          <button type="button" data-testid="lock-retake" onClick={() => void lock.take()}>
            Ambil lock lagi
          </button>
        </p>
      )}
      {lock.warning && (
        <p role="alert" data-testid="lock-warning">
          Perpanjangan lock gagal dua kali berturut-turut. Simpan pekerjaan Anda; lock bisa habis.
        </p>
      )}
      {!isDraft && (
        <p role="status" data-testid="editor-readonly">
          DDCL ini sudah dikirim dan tidak bisa diedit langsung. Buat versi baru untuk mengubahnya.
        </p>
      )}
      {!canWrite && (
        <p role="status" data-testid="compose-readonly">
          Role Anda hanya bisa membaca: DDCL tidak bisa dibuat atau diubah.
        </p>
      )}
      {error && (
        <p role="alert" data-testid="editor-error">
          {error}
          {badFields.length > 0 && <span data-testid="editor-error-fields"> ({badFields.join(', ')})</span>}
          {latestId && (
            <button type="button" data-testid="open-latest" onClick={() => onOpen(latestId)}>
              Buka versi terbaru
            </button>
          )}
        </p>
      )}
      {notice && (
        <p role="status" data-testid="bundle-notice">
          {notice}
        </p>
      )}

      <h3>Release Header</h3>
      <div data-testid="header-form">
        <div>
          <label htmlFor="edit-title">Judul DDCL</label>
          <input
            id="edit-title"
            data-testid="edit-header-title"
            value={headerDraft.title ?? ''}
            readOnly={!editable}
            onChange={(e) => setHeaderDraft((h) => ({ ...h, title: e.target.value }))}
          />
          {badFields.includes('title') && <span data-testid="edit-error-title">Wajib diisi</span>}
        </div>
        {HEADER_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`edit-${f.key}`}>{f.label}</label>
            <input
              id={`edit-${f.key}`}
              data-testid={`edit-header-${f.key}`}
              type={f.type ?? 'text'}
              value={headerDraft[f.key] ?? ''}
              readOnly={!editable}
              onChange={(e) => setHeaderDraft((h) => ({ ...h, [f.key]: e.target.value }))}
            />
            {badFields.includes(f.key) && <span data-testid={`edit-error-${f.key}`}>Wajib diisi dengan benar</span>}
          </div>
        ))}
        {editable && (
          <button type="button" data-testid="header-save" disabled={busy} onClick={saveHeader}>
            Simpan header
          </button>
        )}
      </div>

      <h3>Deployment Checklist</h3>
      {editable && (
        <div data-testid="add-step-form">
          <select data-testid="add-step-select" value={stepId} onChange={(e) => setStepId(e.target.value)} aria-label="Step">
            <option value="">— pilih step —</option>
            {forwardSteps.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            data-testid="add-step-position"
            aria-label="Posisi"
            placeholder="posisi (kosong = akhir)"
            inputMode="numeric"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          />
          <button
            type="button"
            data-testid="add-step-btn"
            disabled={busy || stepId === ''}
            onClick={() => run(() => addChecklistItem(ddclId, { stepId, ...(position ? { order: Number(position) } : {}) }), () => setStepId(''))}
          >
            Tambah ke checklist
          </button>
          <select data-testid="bundle-select" value={bundleId} onChange={(e) => setBundleId(e.target.value)} aria-label="Bundle">
            <option value="">— pilih bundle —</option>
            {bundles.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="bundle-add-btn"
            disabled={busy || bundleId === ''}
            onClick={() =>
              run(
                () => installBundle(ddclId, { bundleId, ...(position ? { order: Number(position) } : {}) }),
                (r) => {
                  setBundleId('');
                  if (r.bundleHasNoRollback) setNotice('Bundle ini tidak punya rangkaian rollback: tidak ada baris rollback yang ditambahkan.');
                },
              )
            }
          >
            Pasang bundle
          </button>
        </div>
      )}
      <table data-testid="checklist-table">
        <thead>
          <tr>
            <th>No</th>
            <th>Step</th>
            <th>Isian</th>
            {editable && <th>Aksi</th>}
          </tr>
        </thead>
        <tbody>{rows(ddcl.checklistItems, 'item')}</tbody>
      </table>

      <h3>Rollback &amp; Recovery Plan</h3>
      <table data-testid="rollback-table">
        <thead>
          <tr>
            <th>No</th>
            <th>Step</th>
            <th>Isian</th>
            {editable && <th>Aksi</th>}
          </tr>
        </thead>
        <tbody>{rows(ddcl.rollbackItems, 'rb')}</tbody>
      </table>

      <h3>Checklist Capture</h3>
      <table data-testid="capture-table">
        <thead>
          <tr>
            {ddcl.capture.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody />
      </table>

      <h3>Status</h3>
      {canWrite && statusButton && (
        <div data-testid="status-panel">
          <label htmlFor="status-date">Tanggal (UTC; kosong = sekarang)</label>
          <input id="status-date" data-testid="status-date-input" type="datetime-local" value={statusDate} onChange={(e) => setStatusDate(e.target.value)} />
          {statusButton === 'rollback' && (
            <input
              data-testid="rollback-note-input"
              aria-label="Catatan rollback"
              placeholder="Catatan rollback (opsional)"
              value={rollbackNote}
              onChange={(e) => setRollbackNote(e.target.value)}
            />
          )}
          <button type="button" data-testid={`status-${statusButton}`} disabled={busy || (statusButton === 'submit' && !editable)} onClick={() => changeStatus(statusButton)}>
            {STATUS_BUTTONS[statusButton].label}
          </button>
        </div>
      )}
      {!isDraft && dateDraft && (
        <div data-testid="dates-form">
          <p>Tanggal status (UTC)</p>
          {(
            [
              ['sentAt', 'Dikirim', true],
              ['executedAt', 'Tereksekusi', ddcl.executedAt !== null],
              ['rolledBackAt', 'Di-rollback', ddcl.rolledBackAt !== null],
            ] as const
          ).map(([key, label, reached]) =>
            reached ? (
              <label key={key}>
                {label}{' '}
                <input
                  data-testid={`date-${key}`}
                  type="datetime-local"
                  value={dateDraft[key]}
                  readOnly={!canWrite}
                  onChange={(e) => setDateDraft((d) => (d ? { ...d, [key]: e.target.value } : d))}
                />
              </label>
            ) : null,
          )}
          {ddcl.rollbackNote && <p data-testid="rollback-note">Catatan rollback: {ddcl.rollbackNote}</p>}
          {canWrite && (
            <button
              type="button"
              data-testid="dates-save"
              disabled={busy}
              onClick={() =>
                run(
                  () =>
                    patchDates(ddclId, {
                      ...(ddcl.sentAt ? { sentAt: fromInput(dateDraft.sentAt) } : {}),
                      ...(ddcl.executedAt ? { executedAt: fromInput(dateDraft.executedAt) } : {}),
                      ...(ddcl.rolledBackAt ? { rolledBackAt: fromInput(dateDraft.rolledBackAt) } : {}),
                    }),
                )
              }
            >
              Perbaiki tanggal
            </button>
          )}
        </div>
      )}

      {canWrite && !isDraft && (
        <button
          type="button"
          data-testid="new-version"
          disabled={busy}
          onClick={async () => {
            await lock.release();
            await run(
              () => createVersion(ddclId),
              (d) => onOpen(d.id),
            );
          }}
        >
          Buat Versi Baru
        </button>
      )}

      {canDelete && isDraft && (
        <div>
          {!confirmDelete ? (
            <button type="button" data-testid="delete-open" onClick={() => setConfirmDelete(true)}>
              Hapus DDCL
            </button>
          ) : (
            <p data-testid="delete-dialog">
              Hapus DDCL &quot;{ddcl.title}&quot;? Ini tidak bisa dibatalkan.
              <button
                type="button"
                data-testid="delete-confirm"
                disabled={busy}
                onClick={() => run(() => deleteDdcl(ddclId), onClose)}
              >
                Ya, hapus
              </button>
              <button type="button" data-testid="delete-cancel" onClick={() => setConfirmDelete(false)}>
                Batal
              </button>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function nullsToEmpty(h: Ddcl['releaseHeader']): ReleaseHeaderInput {
  return Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k, v ?? ''])) as ReleaseHeaderInput;
}
