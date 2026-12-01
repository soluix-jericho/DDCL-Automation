import { FormEvent, useState } from 'react';
import { ApiError, createDdcl, Ddcl, ReleaseHeaderInput } from '../api';
import { tabLabel } from '../tabLabel';

interface Props {
  onDdclCreated: (ddcl: Ddcl) => void;
  /** Convenience only: the backend refuses writes from a viewer (BR4.9). Default true. */
  canWrite?: boolean;
}

export const HEADER_FIELDS: Array<{ key: keyof ReleaseHeaderInput; label: string; type?: string; required: boolean }> = [
  { key: 'date', label: 'Tanggal', type: 'date', required: true },
  { key: 'startDate', label: 'Tanggal mulai', type: 'date', required: true },
  { key: 'impactedSystem', label: 'Impacted system', required: true },
  { key: 'environment', label: 'Environment', required: true },
  { key: 'phaseRelease', label: 'Phase / Release #', required: true },
  { key: 'releaseObjective', label: 'Release objectives', required: true },
  { key: 'technicalChange', label: 'Technical changes (opsional)', required: false },
];

/** Create form: the title and every header field except Technical Change are required (BR3.1). */
export function ComposeScreen({ onDdclCreated, canWrite = true }: Props) {
  const [title, setTitle] = useState('');
  const [header, setHeader] = useState<ReleaseHeaderInput>({});
  const [error, setError] = useState<string | null>(null);
  const [badFields, setBadFields] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const label = tabLabel(header.date, title || 'DDCL baru');

  async function submitDdcl(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBadFields([]);
    setBusy(true);
    try {
      const cleaned = Object.fromEntries(
        Object.entries(header).filter(([, v]) => typeof v === 'string' && v !== ''),
      ) as ReleaseHeaderInput;
      onDdclCreated(await createDdcl({ title, releaseHeader: cleaned }));
    } catch (err) {
      // Every field the server names is marked at once; what the person typed stays where it is.
      setError(err instanceof ApiError ? err.message : 'Terjadi kesalahan.');
      if (err instanceof ApiError) setBadFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="screen-compose">
      <h2>
        Susun DDCL — <span data-testid="tab-label">{label}</span>
      </h2>

      {!canWrite && (
        <p role="status" data-testid="compose-readonly">
          Role Anda hanya bisa membaca: DDCL tidak bisa dibuat atau diubah.
        </p>
      )}

      {canWrite && (
        <form onSubmit={submitDdcl} noValidate>
          <div>
            <label htmlFor="ddcl-title">Judul DDCL</label>
            <input id="ddcl-title" data-testid="ddcl-title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            {badFields.includes('title') && (
              <span role="alert" data-testid="compose-field-error-title">
                Judul wajib diisi (maks. 200 karakter).
              </span>
            )}
          </div>
          {HEADER_FIELDS.map((f) => (
            <div key={f.key}>
              <label htmlFor={`header-${f.key}`}>{f.label}</label>
              <input
                id={`header-${f.key}`}
                data-testid={`header-${f.key}-input`}
                type={f.type ?? 'text'}
                value={header[f.key] ?? ''}
                onChange={(e) => setHeader((h) => ({ ...h, [f.key]: e.target.value }))}
              />
              {badFields.includes(f.key) && (
                <span role="alert" data-testid={`compose-field-error-${f.key}`}>
                  Wajib diisi dengan benar.
                </span>
              )}
            </div>
          ))}
          <button type="submit" data-testid="ddcl-submit" disabled={busy}>
            Buat DDCL
          </button>
        </form>
      )}

      {error && (
        <p role="alert" data-testid="compose-error">
          {error}
        </p>
      )}
    </section>
  );
}
