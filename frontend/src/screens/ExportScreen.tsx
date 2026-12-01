import { useState } from 'react';
import { ApiError, exportDdcl } from '../api';

interface Props {
  ddclId: string | null;
}

export function ExportScreen({ ddclId }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function download() {
    if (!ddclId) return;
    setError(null);
    setBusy(true);
    try {
      const { blob, fileName } = await exportDdcl(ddclId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="screen-export">
      <h2>Unduh Excel</h2>
      {!ddclId ? (
        <p data-testid="export-hint">Buka atau buat DDCL di tab Susun DDCL terlebih dahulu.</p>
      ) : (
        <button type="button" data-testid="export-download" onClick={download} disabled={busy}>
          Unduh Excel
        </button>
      )}
      {error && (
        <p role="alert" data-testid="export-error">
          {error}
        </p>
      )}
    </section>
  );
}
