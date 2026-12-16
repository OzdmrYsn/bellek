// Uçtan uca testler için deneme sunucusu: geçici veri klasörü, anahtarsız deneme
// sağlayıcısı (BELLEK_MOCK=1) ve boş bir port. Gerçek hafızaya asla dokunmaz.

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

export interface TestServer {
  base: string;
  dataDir: string;
  logs: () => string;
  stop: () => Promise<void>;
}

/** `env` ile ortam değişkenleri değiştirilir (ör. hatırlatma süresini kısaltmak için). */
export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bellek-test-'));
  let output = '';
  const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      BELLEK_MOCK: '1',
      BELLEK_DATA_DIR: dataDir,
      // Derlenmiş arayüzü sunmasın; testler yalnızca API'yle konuşur.
      BELLEK_DIST_DIR: path.join(dataDir, 'dist-yok'),
      BELLEK_PASSWORD: '',
      HOST: '127.0.0.1',
      BELLEK_WEBHOOK_COALESCE_MS: '300',
      BELLEK_DUE_INTERVAL_MS: '250',
      PORT: String(port),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Deneme sunucusu açılamadı:\n${output}`);
    try {
      const res = await fetch(`${base}/api/auth`);
      if (res.ok) break;
    } catch {
      // Henüz dinlemiyor.
    }
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error(`Deneme sunucusu zamanında açılmadı:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  return {
    base,
    dataDir,
    logs: () => output,
    stop: async () => {
      if (child.exitCode === null) {
        const exited = new Promise((r) => child.once('exit', r));
        child.kill('SIGTERM');
        await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
        if (child.exitCode === null) child.kill('SIGKILL');
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Çerezini kendisi taşıyan küçük bir API istemcisi; her biri ayrı bir tarayıcı gibidir. */
export class Client {
  private cookie = '';

  /** `userAgent` verilirse istekler o tarayıcıdan geliyormuş gibi gider. */
  constructor(private readonly base: string, private readonly userAgent?: string) {}

  async request<T = unknown>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await fetch(`${this.base}${url}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(this.userAgent ? { 'User-Agent': this.userAgent } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Düz metin yanıt.
    }
    return { status: res.status, data: data as T };
  }

  /** Tarayıcının bir adrese gitmesi gibi: yönlendirme izlenmez, gidilecek adres döner. */
  async navigate(url: string): Promise<{ status: number; location: string | null }> {
    const res = await fetch(`${this.base}${url}`, { redirect: 'manual', headers: this.cookie ? { Cookie: this.cookie } : {} });
    await res.arrayBuffer();
    return { status: res.status, location: res.headers.get('location') };
  }

  /** Çok parçalı form gönderir (dosya yükleme). */
  async upload<T = unknown>(url: string, form: FormData): Promise<{ status: number; data: T }> {
    const res = await fetch(`${this.base}${url}`, {
      method: 'POST',
      headers: { ...(this.cookie ? { Cookie: this.cookie } : {}), ...(this.userAgent ? { 'User-Agent': this.userAgent } : {}) },
      body: form,
    });
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Düz metin yanıt.
    }
    return { status: res.status, data: data as T };
  }

  /** Canlı olay akışını açar; `stop` çağrılana kadar gelen olayları biriktirir. */
  async events(): Promise<{ events: Record<string, unknown>[]; stop: () => void }> {
    const controller = new AbortController();
    const res = await fetch(`${this.base}/api/events`, { headers: this.cookie ? { Cookie: this.cookie } : {}, signal: controller.signal });
    const events: Record<string, unknown>[] = [];
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut = buffer.indexOf('\n\n');
          while (cut >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            for (const line of block.split('\n')) if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)) as Record<string, unknown>);
            cut = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Akış kapatıldı.
      }
    })();
    return { events, stop: () => controller.abort() };
  }

  /** İsteğe ek başlıklarla JSON gönderir. */
  async send<T = unknown>(method: string, url: string, body: unknown, headers: Record<string, string>): Promise<{ status: number; data: T }> {
    const res = await fetch(`${this.base}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, data: (text ? JSON.parse(text) : null) as T };
  }

  /** Ham yanıt gövdesi (ZIP gibi ikili indirmeler için). */
  async download(url: string): Promise<{ status: number; body: Buffer; headers: Headers }> {
    const res = await fetch(`${this.base}${url}`, { headers: this.cookie ? { Cookie: this.cookie } : {} });
    return { status: res.status, body: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  }

  get<T = unknown>(url: string) {
    return this.request<T>('GET', url);
  }

  post<T = unknown>(url: string, body: unknown = {}) {
    return this.request<T>('POST', url, body);
  }

  patch<T = unknown>(url: string, body: unknown) {
    return this.request<T>('PATCH', url, body);
  }

  put<T = unknown>(url: string, body: unknown) {
    return this.request<T>('PUT', url, body);
  }

  del<T = unknown>(url: string) {
    return this.request<T>('DELETE', url);
  }
}

/** Koşul sağlanana kadar bekler; sağlanmazsa son değeri hata mesajına yazar. */
export async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 15000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value)) {
    if (Date.now() > deadline) throw new Error(`Beklenen durum gelmedi: ${JSON.stringify(value).slice(0, 600)}`);
    await new Promise((r) => setTimeout(r, 150));
    value = await read();
  }
  return value;
}
