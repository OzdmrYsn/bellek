import { FileSpreadsheet, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toCsv } from '../../shared/csv.ts';
import { getPlatform } from '../../shared/platforms.ts';
import type { PostStatus } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { dateTime } from '../lib/format.ts';
import { queryClient } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { STATUS_LABEL } from '../studio/PostCard.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Notice, Spinner } from '../ui/kit.tsx';

interface ImportRow {
  row: number;
  title: string;
  platform: string;
  status: PostStatus;
  scheduledAt: string | null;
  brandName: string | null;
  caption: string;
}

interface ImportResult {
  rows: ImportRow[];
  errors: { row: number; error: string }[];
  created: number;
  ignored: string[];
}

/**
 * Türkçe Excel "CSV (virgülle ayrılmış)" seçeneğinde dosyayı Windows-1254 ile kaydeder;
 * UTF-8 olarak okunamazsa o kodlamayla denenir, yoksa Türkçe harfler bozulur.
 */
function decode(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1254').decode(buffer);
  }
}

function downloadTemplate(): void {
  const csv = toCsv([
    ['tarih', 'platform', 'marka', 'başlık', 'metin', 'etiketler', 'görsel istemi', 'durum'],
    ['2027-01-15 09:30', 'Instagram', 'Acme', 'Yeni sezon', 'Yeni sezon kahvelerimiz geldi.', '#kahve #yenisezon', 'Fresh coffee beans on marble, morning light', 'Planlandı'],
    ['16.01.2027', 'LinkedIn', '', 'Ekibimiz', 'Kavurma ustamızla tanışın.', '', '', 'Taslak'],
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'bellek-ornek-tablo.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Excel ya da Google E-Tablolar'dan gönderi içe aktarma: önce önizleme, sonra tek seferde ekleme. */
export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setCsv('');
    setFileName('');
    setPreview(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const check = async (text: string) => {
    setBusy(true);
    const result = await attempt(() => api.post<ImportResult>('/api/posts/import', { csv: text }));
    setBusy(false);
    if (result) setPreview(result);
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    const text = decode(await file.arrayBuffer());
    setCsv(text);
    setFileName(file.name);
    await check(text);
  };

  const commit = async () => {
    setBusy(true);
    const result = await attempt(() => api.post<ImportResult>('/api/posts/import', { csv, commit: true }));
    setBusy(false);
    if (!result) return;
    if (result.errors.length) {
      setPreview(result);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    toast(`${result.created} gönderi eklendi.`, 'ok');
    close();
  };

  const ready = preview && !preview.errors.length && preview.rows.length > 0;

  return (
    <Dialog
      open={open}
      onClose={close}
      size="xl"
      title="Tablodan içe aktar"
      description="Excel ya da Google E-Tablolar’da hazırladığınız planı CSV olarak kaydedip buraya verin. Sütunlar Türkçe ya da İngilizce olabilir: tarih, platform, marka, başlık, metin, etiketler, görsel istemi, biçim, durum, not."
      footer={
        <>
          <button type="button" className="btn btn-ghost mr-auto" onClick={downloadTemplate}>
            <FileSpreadsheet /> Örnek tablo
          </button>
          <button type="button" className="btn btn-outline" onClick={close}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={() => void commit()}>
            {busy && preview ? <Spinner /> : <Upload />} {ready ? `${preview!.rows.length} gönderiyi ekle` : 'Ekle'}
          </button>
        </>
      }
    >
      <input ref={input} type="file" hidden accept=".csv,.tsv,.txt,text/csv" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void choose(event.dataTransfer.files[0]);
        }}
        className="flex w-full flex-col items-center gap-1.5 rounded-2xl border border-dashed border-line-strong px-6 py-7 text-center transition-colors hover:bg-sunken"
      >
        {busy && !preview ? <Spinner /> : <FileSpreadsheet className="h-6 w-6 text-ink-3" />}
        <span className="font-medium">{fileName || 'CSV dosyasını seçin ya da buraya bırakın'}</span>
        <span className="hint">Tarihler “2027-01-15 09:30” ya da “15.01.2027” olabilir; saat yoksa 10:00 kabul edilir. Markalar hafızadaki adıyla eşleşir.</span>
      </button>

      {preview && (
        <div className="mt-5 flex flex-col gap-3">
          {preview.errors.length > 0 && (
            <Notice level="error">
              <span className="block font-medium">Bu satırlar düzeltilmeden içe aktarma yapılmaz:</span>
              <ul className="mt-1 list-disc pl-5">
                {preview.errors.slice(0, 12).map((item) => (
                  <li key={`${item.row}${item.error}`}>{item.row}. satır: {item.error}</li>
                ))}
                {preview.errors.length > 12 && <li>…ve {preview.errors.length - 12} hata daha</li>}
              </ul>
            </Notice>
          )}
          {preview.ignored.length > 0 && <Notice level="warn">Tanınmayan sütunlar atlanacak: {preview.ignored.join(', ')}</Notice>}
          {preview.rows.length > 0 && (
            <div className="max-h-[22rem] overflow-auto rounded-xl border border-line">
              <table className="w-full min-w-[44rem] border-collapse text-[0.84rem]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-line text-left text-[0.78rem] text-ink-3">
                    <th className="px-3 py-2 font-medium">Satır</th>
                    <th className="px-3 py-2 font-medium">Tarih</th>
                    <th className="px-3 py-2 font-medium">Platform</th>
                    <th className="px-3 py-2 font-medium">Marka</th>
                    <th className="px-3 py-2 font-medium">Gönderi</th>
                    <th className="px-3 py-2 font-medium">Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 100).map((row) => (
                    <tr key={row.row} className="border-b border-line align-top last:border-0">
                      <td className="px-3 py-2 text-ink-3 tabular-nums">{row.row}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.scheduledAt ? dateTime(row.scheduledAt) : '—'}</td>
                      <td className="px-3 py-2">{getPlatform(row.platform).label}</td>
                      <td className="px-3 py-2">{row.brandName ?? '—'}</td>
                      <td className="max-w-[22rem] px-3 py-2">
                        {row.title && <span className="block font-medium">{row.title}</span>}
                        <span className="line-clamp-2 text-ink-2">{row.caption}</span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{STATUS_LABEL[row.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.rows.length > 100 && <p className="hint">İlk 100 satır gösteriliyor; hepsi eklenecek.</p>}
        </div>
      )}
    </Dialog>
  );
}
