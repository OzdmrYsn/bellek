import { AudioLines, FileUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cleanHashtags } from '../../shared/hashtags.ts';
import type { EntityData, EntityDetail, VoiceLearning } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Notice, Spinner } from '../ui/kit.tsx';

const EMOJI_LABEL: Record<NonNullable<EntityData['emoji']>, string> = { none: 'hiç ya da çok az', light: 'arada bir', rich: 'bol' };

/** Var olan kurallara yalnızca yeni satırlar eklenir; aynı kural iki kez yazılmaz. */
function mergeLines(current: string | undefined, next: string): string {
  const lines = (current ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const seen = new Set(lines.map((line) => line.toLocaleLowerCase('tr-TR')));
  for (const line of next.split('\n').map((item) => item.replace(/^[-•*]\s*/, '').trim()).filter(Boolean)) {
    if (!seen.has(line.toLocaleLowerCase('tr-TR'))) {
      lines.push(line);
      seen.add(line.toLocaleLowerCase('tr-TR'));
    }
  }
  return lines.join('\n');
}

function Choice({ checked, onChange, title, children }: { checked: boolean; onChange: (next: boolean) => void; title: string; children: React.ReactNode }) {
  return (
    <label className={cx('flex cursor-pointer gap-3 rounded-xl border p-3', checked ? 'border-ink bg-sunken' : 'border-line')}>
      <input type="checkbox" className="mt-1" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.93rem] font-medium">{title}</span>
        <span className="mt-1 block text-[0.88rem] leading-relaxed text-ink-2">{children}</span>
      </span>
    </label>
  );
}

/**
 * Markanın geçmiş gönderilerinden sesini öğrenir. Gönderiler Instagram ya da LinkedIn
 * dışa aktarımından, bir tablodan ya da yapıştırılarak gelir; Bellek'te yayınlanmış
 * gönderiler de katılabilir. Öneriler gösterilir, yalnızca seçilenler uygulanır.
 */
/** `initial` verilirse (ör. Instagram aktarımından gelen öneriler) pencere doğrudan sonuçla açılır. */
export function VoiceDialog({ entity, open, onClose, initial = null }: { entity: EntityDetail; open: boolean; onClose: () => void; initial?: VoiceLearning | null }) {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [bellek, setBellek] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VoiceLearning | null>(null);
  const [pick, setPick] = useState({ tone: true, dos: true, donts: true, emoji: true });
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const accept = (body: VoiceLearning) => {
    setResult(body);
    setPick({ tone: !!body.tone, dos: !!body.dos, donts: !!body.donts, emoji: true });
    const present = new Set(cleanHashtags(entity.data.hashtags ?? []).map((tag) => tag.toLocaleLowerCase('tr-TR')));
    setTags(body.hashtags.filter((item) => !present.has(item.tag.toLocaleLowerCase('tr-TR'))).slice(0, 5).map((item) => item.tag));
    setNotes(body.notes);
  };

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setText('');
    setBusy(false);
    if (initial) accept(initial);
    else setResult(null);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const analyze = async () => {
    setBusy(true);
    try {
      const form = new FormData();
      if (file) form.append('file', file);
      if (text.trim()) form.append('text', text);
      if (bellek) form.append('bellek', '1');
      const response = await fetch(`/api/entities/${entity.id}/voice`, { method: 'POST', body: form });
      const body = (await response.json().catch(() => ({}))) as VoiceLearning & { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Gönderiler incelenemedi.');
      accept(body);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gönderiler incelenemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!result) return;
    setBusy(true);
    const data: EntityData = {};
    if (pick.tone && result.tone) data.tone = result.tone;
    if (pick.dos && result.dos) data.dos = mergeLines(entity.data.dos, result.dos);
    if (pick.donts && result.donts) data.donts = mergeLines(entity.data.donts, result.donts);
    if (pick.emoji) data.emoji = result.emoji;
    if (tags.length) data.hashtags = cleanHashtags([...(entity.data.hashtags ?? []), ...tags]);
    let ok = true;
    if (Object.keys(data).length) {
      const detail = await attempt(() => api.patch<EntityDetail>(`/api/entities/${entity.id}`, { data }));
      if (detail) queryClient.setQueryData(keys.entity(entity.id), detail);
      else ok = false;
    }
    for (const note of notes) {
      if (!(await attempt(() => api.post('/api/memories', { content: note, category: 'style', entityId: entity.id })))) ok = false;
    }
    void queryClient.invalidateQueries({ queryKey: ['memories'] });
    setBusy(false);
    if (ok) {
      toast(`${entity.name} için marka sesi güncellendi.`, 'ok');
      onClose();
    }
  };

  const chosen = (pick.tone && !!result?.tone) || (pick.dos && !!result?.dos) || (pick.donts && !!result?.donts) || pick.emoji || tags.length > 0 || notes.length > 0;

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      size="lg"
      title="Geçmiş gönderilerden marka sesini öğren"
      description={
        result
          ? 'Uygulamak istediklerinizi seçin. Ses tonu şimdikinin yerine geçer; kurallar ve etiketler var olanlara eklenir; notlar hafızaya yazılır.'
          : `${entity.name} hesabının eski gönderilerini verin; Bellek ses tonunu, kurallarını, emoji alışkanlığını ve sık kullandığı etiketleri çıkarsın.`
      }
      footer={
        <>
          {result && (
            <button type="button" className="btn btn-ghost mr-auto" disabled={busy} onClick={() => setResult(null)}>Başka gönderilerle dene</button>
          )}
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Vazgeç</button>
          {result ? (
            <button type="button" className="btn btn-primary" disabled={busy || !chosen} onClick={() => void apply()}>
              {busy && <Spinner />} Seçilenleri uygula
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy || (!file && !text.trim() && !bellek)} onClick={() => void analyze()}>
              {busy ? <Spinner /> : <AudioLines />} {busy ? 'İnceleniyor…' : 'Gönderileri incele'}
            </button>
          )}
        </>
      }
    >
      {!result ? (
        <div className="flex flex-col gap-4">
          <div>
            <input
              ref={input}
              type="file"
              accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/plain"
              className="sr-only"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <button type="button" className="btn btn-outline" onClick={() => input.current?.click()}>
              <FileUp /> {file ? file.name : 'Dışa aktarım dosyası seç'}
            </button>
            <p className="hint mt-2 leading-relaxed">
              Instagram: Hesap Merkezi › Bilgilerin ve izinlerin › Bilgilerini indir (JSON biçiminde); içindeki <code className="font-mono text-[0.92em]">posts_1.json</code>.
              LinkedIn: Ayarlar › Veri gizliliği › Verilerinin bir kopyasını al; içindeki <code className="font-mono text-[0.92em]">Shares.csv</code>.
              Metin sütunu olan başka bir tablo da olur.
            </p>
          </div>
          <label className="block">
            <span className="label">Ya da gönderileri yapıştırın</span>
            <textarea
              className="input"
              rows={7}
              placeholder={'Birinci gönderinin metni…\n---\nİkinci gönderinin metni…'}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <span className="hint mt-1 block">Gönderilerin arasına ayrı bir satırda --- koyun.</span>
          </label>
          <label className="flex items-center gap-2 text-[0.9rem] text-ink-2">
            <input type="checkbox" checked={bellek} onChange={(event) => setBellek(event.target.checked)} />
            Bellek’te “Yayınlandı” olarak işaretlenmiş {entity.name} gönderilerini de kat
          </label>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Notice>
            {result.postCount} gönderi incelendi{result.sampleCount < result.postCount ? ` (yapay zekâ ilk ${result.sampleCount} tanesini okudu)` : ''}. Ortalama{' '}
            {result.averageLength} karakter; emoji {EMOJI_LABEL[result.emoji]}.
          </Notice>
          {result.tone && (
            <Choice checked={pick.tone} onChange={(tone) => setPick({ ...pick, tone })} title="Ses tonu">
              {result.tone}
            </Choice>
          )}
          {result.dos && (
            <Choice checked={pick.dos} onChange={(dos) => setPick({ ...pick, dos })} title="Her zaman">
              <span className="whitespace-pre-line">{result.dos}</span>
            </Choice>
          )}
          {result.donts && (
            <Choice checked={pick.donts} onChange={(donts) => setPick({ ...pick, donts })} title="Asla">
              <span className="whitespace-pre-line">{result.donts}</span>
            </Choice>
          )}
          <Choice checked={pick.emoji} onChange={(emoji) => setPick({ ...pick, emoji })} title="Emoji kullanımı">
            Gönderilerde emoji {EMOJI_LABEL[result.emoji]}; marka kitindeki tercih buna göre ayarlanır.
          </Choice>
          {result.hashtags.length > 0 && (
            <div className="rounded-xl border border-line p-3">
              <span className="block text-[0.93rem] font-medium">Sık kullanılan etiketler</span>
              <span className="hint mt-0.5 block">Seçtikleriniz imza etiketlerine eklenir. Sayı, kaç gönderide geçtiği.</span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {result.hashtags.map((item) => {
                  const on = tags.includes(item.tag);
                  return (
                    <button
                      key={item.tag}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTags(on ? tags.filter((tag) => tag !== item.tag) : [...tags, item.tag])}
                      className={cx('chip', on && '!border-ink !bg-sunken font-medium')}
                    >
                      {item.tag} <span className="text-ink-3">{item.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {result.notes.length > 0 && (
            <div className="rounded-xl border border-line p-3">
              <span className="block text-[0.93rem] font-medium">Hafızaya not olarak</span>
              <ul className="mt-2 flex flex-col gap-1.5">
                {result.notes.map((note) => (
                  <li key={note}>
                    <label className="flex cursor-pointer gap-2.5 text-[0.88rem] leading-relaxed text-ink-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={notes.includes(note)}
                        onChange={(event) => setNotes(event.target.checked ? [...notes, note] : notes.filter((item) => item !== note))}
                      />
                      {note}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
