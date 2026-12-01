// Şifresini unutan hesabı kurtarır; takımın sahibi de dahil. Bellek'in kurulu olduğu
// bilgisayarda çalıştırılır: veri klasörüne erişebilen kişi bütün verilere zaten sahiptir,
// bu yüzden ayrıca kimlik sorulmaz.
//
// Geçici bir şifre üretir ve hesabın açık oturumlarını kapatır. Bu şifreyle girince Bellek
// hemen yalnızca sizin bileceğiniz yeni bir şifre ister; geçici şifre bir daha işe yaramaz.
//
// Kullanım: npm run sifre-sifirla                  (takımın sahibi)
//           npm run sifre-sifirla -- ad@ornek.com  (başka bir hesap)

import crypto from 'node:crypto';
import fs from 'node:fs';
import { deleteSessionsOf, passwordProblem } from '../server/auth.ts';
import { DATA_DIR, paths } from '../server/config.ts';
import { all, closeDb, openDb, type Row } from '../server/db.ts';
import { logActivity, updateUser } from '../server/repo/teams.ts';

// Karıştırılabilecek karakterler (0/o, 1/l/i) yok; dörderli gruplar kolay yazılır.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function temporaryPassword(): string {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join(''),
  );
  return groups.join('-');
}

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (!fs.existsSync(paths.db)) {
    fail(`Bu klasörde Bellek veritabanı yok: ${DATA_DIR}\nVerileri başka bir klasörde tutuyorsanız komutu BELLEK_DATA_DIR=<klasör> ile çalıştırın.`);
  }
  openDb();
  try {
    const wanted = (process.argv[2] ?? '').trim().toLocaleLowerCase('tr-TR');
    const users = all<Row>(`SELECT id, email, name, role, disabled_at FROM users ORDER BY role = 'owner' DESC, created_at`);
    if (!users.length) fail('Henüz hiç hesap açılmamış. Bellek\'i açın; ilk hesabı orada oluşturabilirsiniz.');
    const list = users.map((user) => `  ${user.email}${user.role === 'owner' ? ' (sahip)' : ''}${user.disabled_at ? ' (kapalı)' : ''}`).join('\n');

    const target = wanted
      ? users.find((user) => String(user.email).toLocaleLowerCase('tr-TR') === wanted)
      : users.find((user) => user.role === 'owner');
    if (!target) fail(`“${wanted}” adresiyle bir hesap yok. Hesaplar:\n${list}`);
    if (target.disabled_at) {
      fail(`${target.email} hesabı kapatılmış. Önce takım sahibi Ayarlar › Takım'dan hesabı yeniden açmalı.`);
    }

    const password = temporaryPassword();
    const problem = passwordProblem(password);
    if (problem) fail(problem);
    await updateUser(String(target.id), { password, mustChangePassword: true });
    deleteSessionsOf(String(target.id));
    const label = String(target.name || target.email);
    logActivity(null, 'member.password', `${label} hesabının şifresi, Bellek'in kurulu olduğu bilgisayardan kurtarma komutuyla sıfırlandı.`);

    console.log(`
${target.email} hesabının şifresi sıfırlandı.

  Geçici şifre: ${password}

Bellek'te bu e-posta ve geçici şifreyle giriş yapın; hemen yeni bir şifre belirlemeniz
istenecek. Hesabın açık bütün oturumları kapatıldı.
`);
  } finally {
    closeDb();
  }
}

await main();
