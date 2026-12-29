# Bellek

Hafızası olan yaratıcı stüdyo. Kişilerinizi, markalarınızı ve tercihlerinizi bir kez tanıtırsınız; sonra sohbette `@yasin`, `@acme` diye çağırıp görsel, video, metin ve sosyal medya gönderisi üretirsiniz. Bellek kendi başına model çalıştırmaz: sizin API anahtarlarınızla, sizin seçtiğiniz yapay zekâlara bağlanır.

## Çalıştırma

Node.js 22.13 ya da üstü gerekir.

```bash
npm install
npm run dev        # geliştirme: http://localhost:5173
```

Günlük kullanım için derlenmiş sürüm tek adresten çalışır:

```bash
npm run build
npm start          # http://localhost:8787
```

İlk açılışta **Ayarlar → Yapay zekâlar** bölümünden en az bir anahtar ekleyin. Tek bir Google anahtarı metin, görsel ve videonun üçünü de açar; diğerlerini istediğiniz zaman eklersiniz.

### Masaüstü uygulaması (macOS)

```bash
npm run app        # ~/Applications/Bellek.app kurar
```

Bellek'i Spotlight'tan ya da Uygulamalar klasöründen çift tıklayarak açarsınız; Dock'a sürükleyebilirsiniz. Uygulama küçük bir başlatıcıdır: sunucu çalışmıyorsa başlatır, hazır olunca tarayıcıda açar. İlk açılışta macOS, proje klasörüne (ör. Belgeler) erişim izni sorabilir; bir kez **İzin Ver** demeniz yeterlidir. Sunucu arka planda çalışmayı sürdürür; durdurmak için `npm run stop`. Günlük `~/Library/Logs/Bellek.log` dosyasındadır. Proje klasörünü taşırsanız `npm run app` komutunu yeniden çalıştırın; kaldırmak için uygulamayı çöpe atmanız yeterlidir.

### Kodu güncelledikten sonra

Kod değiştiğinde (`git pull`, bir dalı birleştirme ya da dal değiştirme) çalışan Bellek eski kodla çalışmayı sürdürür. Yeni sürüme geçmek için:

```bash
npm install        # yeni bir paket eklendiyse gerekir; zararı yok
npm run build      # arayüzü yeniden derler
npm run stop       # çalışan sunucuyu durdurur
```

Sonra Bellek'i her zamanki gibi açın (`npm start` ya da masaüstü uygulaması). Yeni sürüm veritabanında değişiklik gerektiriyorsa ilk açılışta kendiliğinden yükseltilir; hemen öncesinde `backups/` klasörüne adında `surum` ve eski sürüm numarası geçen bir kopya alınır (Ayarlar → Veri ve yedekleme'den o kopyaya dönebilirsiniz). Yükseltme yalnızca tablo ve sütun ekler; gerekirse önceki sürümün kodu da yükseltilmiş veritabanını açar. Neyin değiştiğini kenar çubuğundaki **Yenilikler** sayfası anlatır.

## Neler var

- **Stüdyo** — Sohbet. `@` yazınca hafızadaki kişi ve markalar listelenir; anılanların referans fotoğrafları ve bilgileri isteğe eklenir. Kipler: Otomatik, Metin, Görsel, Video, Gönderi. Görsel kipinde birden fazla model seçip aynı istemi yan yana karşılaştırabilirsiniz.
- **Boyut** — Üç yol: oran (1:1, 4:5, 9:16…), hazır boyut (Instagram gönderi, hikâye, X, LinkedIn, YouTube kapak, web afişi, A4…) ya da **Özel** sekmesinde kendi piksel ölçünüz (64–8192 px). Modeller yalnızca belirli oranlarda üretir; Bellek en yakın oranda ürettirir ve çıktıyı tam istediğiniz ölçüye getirir.
- **Hafıza** — Kişi, marka, ürün, stil ve mekân kayıtları; her birinin referans görselleri, görünüm profili ve notları. Markalarda renk paleti, yazı tipleri ve ses tonu; **Web sitesinden çek** ile logo, renkler, yazı tipleri ve tanıtım metni sitenizden okunur. Serbest notlar: “bundan sonra…” dediğinizde Bellek kendisi not alır; **Favorilerden öğren** kalp verdiğiniz görsellerden zevkinizi çıkarır.
- **Kütüphane** — Yüklediğiniz ve ürettiğiniz her şey. Görselleri seçip kişiye dönüştürün. **Kişileri seç** ile bir fotoğraftaki kişileri tıklayarak, kutu çizerek ya da çevresini serbestçe çizerek seçer, her birini yeni ya da var olan bir kişiye atarsınız; kalabalık fotoğrafta hepsi tek seferde kaydedilir. Tıklama macOS'ta bilgisayarın kendi algılayıcısıyla, anahtarsız çalışır (Xcode komut satırı araçları kuruluysa); değilse bağlı yapay zekâ modeline sorulur. Görsel araçları: **Bölge düzenle** (değişecek yeri fırçayla boyayın, gerisi piksel piksel aynı kalır), **Arka planı sil**, **Büyüt (2×)**. Her araç yeni bir görsel üretir; özgün dosya durur.
- **Montaj** — Kütüphanede birkaç video ya da görsel seçip tek videoda birleştirin: şablon (Sade, Hızlı kesme, Hikâye), açılış yazısı, fon müziği (takımın müzik kitaplığı), seslendirme, altyazı (seslendirme metninden ya da OpenAI ile videodaki konuşmadan) ve logolu kapanış. `ffmpeg` gerekir.
- **Bağlantıdan ekle** — Google Drive (herkese açık dosya), Dropbox (dosya ya da klasör) ya da doğrudan görsel/video bağlantılarını kütüphaneye indirin. Yerel ağ adreslerine gidilmez.
- **Google Drive** — Ayarlar › Entegrasyonlar'da kendi Google Cloud OAuth istemcinizle bağlayın; Kütüphane'de seçtiklerinizi "Drive'a gönder" ile iç içe klasörlere yükleyin. Yalnızca `drive.file` izni istenir.
- **Instagram'dan tanı** — Ayarlar › Entegrasyonlar'da ajansınızın Instagram işletme hesabının Meta anahtarını girin; Hafıza'da markanın hesabını yazınca profil, son gönderiler (görselleri ve beğeni/yorum sayılarıyla), marka kimliği ve ses tonu önerileri gelir. Meta'nın resmî Business Discovery API'si kullanılır; kişisel hesaplar okunamaz.
- **Bugün** — Günün ilk açılışında gelen iş listesi: bugün paylaşılacaklar, tarihi geçenler, müşteri istekleri, yanıt, düzeltme ve onay bekleyenler, paketi eksik markalar ve yarın.
- **Planlama yardımcıları** — Takvimde özel günler (bayramlar, anma günleri, ticari günler), yapay zekâ planına bu günlerin verilmesi, markanın kendi sonuçlarından en iyi paylaşım zamanları ve marka başına aylık gönderi paketi takibi.
- **Sonuçların güncellenmesi** — Instagram bağlıysa son 60 günün yayınlanmış gönderilerinde beğeni ve yorum sayıları günde bir yenilenir; metni aynı olan gönderi Instagram'daki karşılığıyla eşleşir. Erişim, kaydetme ve paylaşım elle girilir.
- **Müşteri istekleri** — Müşteri, portaldan yeni içerik isteği gönderir; istek bildirim olarak gelir ve İçerik'e fikir olarak düşer (marka başına günde en çok 10).
- **Rakip takibi** — Marka sayfasında “Rakipler”: marka başına en fazla 5 Instagram hesabı günde bir okunur; takipçi değişimi, paylaşım sıklığı, etkileşim ve son 30 günün gönderileri görünür, haftanın özetine de girer.
- **İçerik ve Takvim** — Gönderi taslakları, platform önizlemesi, metin yeniden yazma ve etiket önerisi; sürükle-bırak takvim; tarih aralığı için yapay zekâyla içerik planı.
  - **Kampanya paketi** — Tek briften her platforma, o platformun diline ve görsel ölçüsüne uygun ayrı bir gönderi. Bir tasarım düzeni seçerseniz görseller hazır olunca başlık, gerçek logonuz ve marka renkleriniz üzerine yerleştirilir.
  - **Kaydırmalı gönderi** — Kareleri yapay zekâ yazar ya da siz yazarsınız; marka renkleri ve yazı tipiyle görsele çevrilir.
  - **Onay bağlantısı** — Müşteriniz gönderiyi hesap açmadan görür, onaylar ya da düzeltme ister. Bir kampanyanın bütün gönderileri için tek bağlantı da açabilirsiniz; müşteri her gönderiye ayrı karar verir.
  - **Yayın sonuçları** — Erişim, beğeni, kaydetme gibi sayıları girin; **İçgörü çıkar** neyin işe yaradığını hafızaya not olarak önerir.
- **Tasarım** — Katmanlı editör: üretilen görselin üzerine gerçek logonuzu, tam renk kodlarınızı ve hatasız metni yerleştirip PNG olarak dışa aktarırsınız. Tuval hazır boyutlardan ya da özel piksel ölçüsünden açılır.
- **Bütçe** — Ayarlar → Kullanım: bu ayın tahmini harcaması, model başına döküm ve birim fiyatlar. Aylık sınır verirseniz, sınıra ulaşılınca yeni üretimler durur; %80'e ve sınıra gelince bildirim gelir.
- **Bildirimler** — Kenar çubuğundaki zil: müşteri onayı ya da düzeltme isteği, 3 gündür yanıtsız onay bağlantısı, yayın zamanı gelen gönderi, size atanan gönderi, biten ya da başarısız video, bütçe eşikleri, gönderide sizi anan yorum, takıma katılan üye, yedekleme sorunları, yeni cihazdan giriş ve pazartesi sabahları haftanın özeti. Sekme arka plandayken masaüstü bildirimi de çıkabilir. Her üye hangi türleri alacağını Ayarlar › Hesabım › Bildirimler'den seçer; güvenlik ve giriş uyarıları kapatılamaz.
- **Uygulama olarak yükle** — Bellek Dock'a, Başlat menüsüne ya da (HTTPS'li adreste) telefonun ana ekranına eklenir; telefonda Kütüphane'deki kamera düğmesi çekip yükler.
- **Müşteri portalı** — Marka sayfasında “Müşteriyle paylaş” › “Müşteri portalı”: müşteriye kalıcı (isteğe bağlı şifreli) bir bağlantı; planlı ve yayınlanmış gönderileri görür, onaylar, düzeltme ister, gönderi altında ekiple yazışır. Taslaklar ve ekibin iç yorumları görünmez.
- **Aylık müşteri raporu** — Marka sayfasında “Müşteriyle paylaş” › “Aylık rapor”: ayın yayınları, sonuçları, geçen aya göre değişim, öne çıkanlar ve gelecek ayın planı; yazdırılır ya da PDF olarak kaydedilir. Ayın ilk günü hazır olduğu bildirilir.
- **Marka sesini öğren** — Marka kitinde “Geçmiş gönderilerden öğren”: Instagram dışa aktarımı, LinkedIn Shares.csv, tablo ya da yapıştırılan metinden ses tonu, kurallar, emoji alışkanlığı ve sık etiketler; seçtikleriniz uygulanır.
- **Ekip onayı** — Müşteriye gitmeden önce takımdan “İçerik onaylayabilir” yetkisi olan biri gönderiyi onaylar ya da düzeltme ister; onaydan sonra metin ya da medya değişirse onay yeniden bekler. Ayarlar › Genel › İş akışı’ndan müşteri bağlantısını ekip onayına bağlayabilirsiniz.
- **Başka dile çevir** — Gönderinin metni, etiketleri ve kareleri dokuz dile çevrilir; çeviri yeni taslak olur ya da bu gönderinin yerine yazılır.
- **Yayın öncesi denetim** — Gönderi editöründe platform kurallarına göre engel ve uyarı listesi (karakter ve etiket sınırı, zorunlu görsel ya da video, görsel oranı, alt metin, tarih, müşteri kararı); İçerik listesinde “Yayına hazır değil” süzgeci. Yayın zamanı bildirimi ve `post.due` webhook’u (`ready`, `problems`) da bunu bilir.
- **Hafıza kaydını taşı** — Kayıt sayfasında “Dışa aktar (.zip)”: tanım, marka kiti, görseller (rolleri ve notlarıyla), kapak ve notlar tek dosyada; başka bir Bellek'te Hafıza → “İçe aktar” ile açılır, her zaman yeni kayıt olarak.
- **İstem kütüphanesi** — Sık kullanılan istemleri kaydedip stüdyoda yazma alanının yanındaki kitap simgesinden tek tıkla ekleyin; Hafıza → İstemler'den yönetin.
- **Boyut paketi** — Bir görselden tüm platform ölçülerinde kopya: akıllı kırpma, bulanık zemin ya da marka renginde düz zemin. Yerelde, ücretsiz çalışır.
- **Koleksiyonlar** — Kütüphanedeki dosyaları adlandırılmış koleksiyonlarda toplayın ve süzün.
- **Benzer ve yinelenen görseller** — Her görselin algısal parmak izi çıkarılır; görseli açınca benzerleri görünür, Kütüphane → ⋯ → “Yinelenenleri bul” kopyaları gruplar. Gönderide, tasarımda ya da hafızada kullanılan dosyalar silinmek üzere önerilmez. Yerelde, ücretsiz çalışır.
- **Marka uyumu ve kılavuz** — Gönderi editöründe metnin markaya uyumu (emoji, yasaklı sözler, imza etiketleri anında; ton ve kurallar yapay zekâyla, puan ve düzeltilmiş öneriyle). Her marka için yazdırılabilir tek sayfalık marka kılavuzu.
- **Ekip yorumları** — Gönderilerde takım içi yorum ve takım arkadaşını anma; müşteri onay sayfasında görünmez.
- **Takvimde boş günler** — Önümüzdeki 14 günde gönderisi olmayan günler işaretli; tıklayınca o güne gönderi açılır.
- **Kullanılmayan dosyalar** — Kütüphane › “Kullanılmayanları bul”: hiçbir yerde kullanılmayan, favori olmayan eski dosyaları listeler, çöp kutusuna taşır (geri alınabilir).
- **Etiket setleri** — Sık kullanılan etiket grupları; editörde “Setler”den tek tıkla eklenir, markaya bağlanabilir ve marka kitiyle taşınır.
- **Alt metin** — Gönderi görselleri için erişilebilirlik açıklaması; yapay zekâ önerir, siz düzeltirsiniz. Onay sayfasında, CSV'de ve hafıza kaydı taşırken de gider.
- **Eşzamanlı düzenleme** — Gönderi açıkken başkası metni değiştirirse editör anında güncellenir; ikiniz de aynı alana yazıyorsanız kayıt durur ve hangi metnin kalacağını siz seçersiniz.
- **Sürüm geçmişi** — Gönderinin başlık, metin, etiket, görsel tarifi ve notlarının son 20 hâli; kelime düzeyinde fark ve tek tıkla eski sürüme dönüş. Yapay zekânın yazdıkları ayrı sürüm olarak tutulur.
- **Çoğalt, uyarla, şablon** — Bir gönderiyi kopyalayın, başka platforma uyarlayın (metin o platformun diline göre yeniden yazılabilir) ya da şablon olarak kaydedip İçerik → “Şablondan” ile yeni taslak açın.
- **Toplu işlemler ve sorumlu** — İçerik listesinde birden fazla gönderi seçip durumunu, markasını, sorumlusunu değiştirin, tarihlerini kaydırın ya da silin. Her gönderiye bir sorumlu atanır; atanana bildirim gider, “Bana atananlar” süzgeciyle kendi işlerinizi görürsünüz.
- **Sonuçlar** — Yayınlanan gönderilere girilen sayıların panosu: erişim, etkileşim oranı, haftalık grafik, platform karşılaştırması, en iyi gönderiler.
- **Tablo ve takvim** — Gönderileri CSV olarak indirin ya da Excel/E-Tablolar'dan toplu içe aktarın. Takvimi `.ics` olarak indirin ya da Apple/Google Takvim'e abone olun.
- **Entegrasyonlar** — Ayarlar → Entegrasyonlar: olayları (yayın zamanı geldi, müşteri onayladı, üretim bitti…) imzalı webhook'larla Zapier, Make ya da n8n'e iletin; örneğin zamanı gelen gönderiyi otomatik paylaşın.
- **Sohbeti dışa aktar** — Bir sohbeti Markdown olarak ya da ürettiği görsellerle birlikte ZIP olarak indirin.
- **Güvenlik uyarıları** — Yedek alınamazsa, ayna klasöre yazılamazsa ya da veritabanında bozukluk bulunursa veriyi yönetenlere; hesabınıza yeni bir cihazdan girilirse size bildirim gelir.
- **Yenilikler** — Her güncellemede neyin değiştiği uygulamanın içinde, kenar çubuğundaki **Yenilikler** sayfasında yazar. Aynı metin `GUNCELLEMELER.md` dosyasındadır. Klavye kısayolları için `?` tuşuna basın.

## Verileriniz

Her şey bu bilgisayarda durur; veri klasörü bilerek proje klasörünün dışındadır, kodu silmek ya da güncellemek hafızaya dokunmaz.

| Sistem | Konum |
| --- | --- |
| macOS | `~/Library/Application Support/Bellek` |
| Windows | `%APPDATA%\Bellek` |
| Linux | `~/.local/share/bellek` |

İçinde `bellek.db` (SQLite), `media/` (görseller ve videolar), `backups/` (anlık kopyalar) ve `secrets.json` (API anahtarları) bulunur.

Veri kaybına karşı katmanlar:

1. Veritabanı WAL kipinde ve tam eşzamanlamayla yazılır; onaylanan kayıt diske inmiştir.
2. Medya dosyaları içeriğine göre adlandırılır ve bir kez yazılır; üzerine yazılmaz.
3. Silinen her şey önce çöp kutusuna gider (Ayarlar → Çöp kutusu).
4. Veritabanının anlık kopyası açılışta ve varsayılan olarak 6 saatte bir alınır; istediğiniz kopyaya dönebilirsiniz.
5. **Ayna klasör** (Ayarlar → Veri ve yedekleme): her yedekte veritabanı ve tüm medya ikinci bir konuma eşitlenir. Disk arızasına karşı asıl koruma budur; harici disk ya da iCloud Drive / Dropbox klasörü verin.
6. **Google Drive yedeği** (Ayarlar → Veri ve yedekleme): açıksa günde bir kez veritabanı ve yeni medya Drive'daki “Bellek Yedek” klasörüne yüklenir; son 30 veritabanı kopyası saklanır ve aynı ekrandan geri yüklenir. Yedekte hesapların (karma hâlindeki) şifreleri de bulunur; klasörü başkalarıyla paylaşmayın.
7. Tümünü ZIP olarak dışa aktarıp başka bir makinede içe aktarabilirsiniz. Anahtarlar arşive girmez.

## Sağlayıcılar

| Sağlayıcı | Metin | Görsel | Video |
| --- | --- | --- | --- |
| Anthropic (Claude) | ✓ | | |
| OpenAI | ✓ | ✓ | |
| Google (Gemini, Nano Banana, Omni) | ✓ | ✓ | ✓ |
| fal.ai (Kling, Seedance, FLUX, Seedream…) | | ✓ | ✓ |
| OpenRouter, xAI (Grok), DeepSeek, Mistral, Groq, Ollama (yerel) | ✓ | | |
| Başka herhangi bir OpenAI uyumlu uç nokta | ✓ | | |

Hazır katalogda 60'tan fazla model vardır; liste bir başlangıçtır. Her sağlayıcıda **Modelleri getir** ile hesabınızın güncel listesini çekebilir, kimliği elle de yazabilirsiniz (hazır listesi olmayan sağlayıcılarda anahtarı kaydedince liste kendiliğinden açılır). fal.ai için canlı katalogdan model eklersiniz; Bellek modelin girdi şemasını okuyup referans, oran ve süre alanlarını kendisi eşler.

Seslendirme OpenAI ya da Gemini anahtarınızla, macOS'ta ayrıca bilgisayarın yerleşik sesiyle yapılır. Arka plan silme ve bölge düzenleme bağlı görsel modelinizi kullanır; 2× büyütme anahtarsız, bu bilgisayarda çalışır.

## Hesaplar ve takım

Bellek hesapla açılır. İlk açılışta bir **takım sahibi** hesabı oluşturursunuz; var olan hafıza, kütüphane ve sohbetler olduğu gibi kalır ve bu hesabın olur.

- **Üye eklemek:** Ayarlar → Takım → **Üye ekle**. E-postayı ve ilk şifreyi siz belirlersiniz; Bellek size üyeye iletilecek bir **davet bağlantısı** verir. Üye bağlantıyı açıp verdiğiniz şifreyle girer, adını yazar, isterse profil resmi ekler ve **kendi şifresini belirleyip** doğrudan takımınıza katılır. Verdiğiniz şifre yalnızca ilk giriş içindir; üye kendi şifresini koymadan stüdyoya giremez. Bir üyenin şifresini sıfırladığınızda da aynı kural işler.
- **Yetkiler:** Her üyeye hazır bir rol (Yönetici, Editör, İzleyici) verir ya da yetkileri tek tek açıp kapatırsınız: üretim yapabilir mi, hafızadan ve kütüphaneden silebilir mi, bağlı yapay zekâları ve API anahtarlarını görebilir mi, harcamayı, yedekleri, çöp kutusunu ve takımı yönetebilir mi. Yetkiler sunucuda denetlenir; değişiklik anında geçerli olur.
- **Harcama:** Her üretim onu başlatan üyeye yazılır. Ayarlar → Kullanım'da kimin bu ay ne kadar harcadığını görür, üye başına aylık sınır koyarsınız. Sınırına ulaşan üyenin yeni üretimleri durur; diğerleri etkilenmez. Takımın genel sınırı ayrıca geçerlidir.
- **Kim üretti:** Kütüphanede her dosyanın köşesinde onu üreten ya da yükleyen üyenin resmi görünür; listeyi üyeye göre süzebilirsiniz.
- **Sohbetler kişiseldir:** Herkes kendi sohbetlerini görür. “Herkesin sohbetlerini görebilir” yetkisi okuma verir; başkasının sohbetine yalnızca takım sahibi yazabilir. Hafıza, kütüphane ve içerikler takımın ortak malıdır.
- **Güvenlik:** Şifreler tuzlanmış scrypt özeti olarak saklanır; API anahtarlarının tamamı hiçbir üyeye gösterilmez. Hatalı giriş denemeleri sınırlanır. Üyenin şifresini sıfırlayabilir, hesabını kapatabilir ya da takımdan çıkarabilirsiniz (sohbetleri size devredilir). Ayarlar → Takım → **Etkinlik** kimin ne zaman giriş yaptığını, neyi sildiğini, hangi yetkinin ve anahtarın değiştiğini gösterir.
- **Ana sayfa ve hesap değiştirme:** Oturum kapalıyken Bellek bir ana sayfayla açılır; takımın adı ve takıma ait hiçbir bilgi giriş yapmadan gösterilmez. **Giriş yap** (`/giris`) bu cihazda giriş yapılmış hesapları listeler (yalnızca ad, e-posta ve küçük profil resmi; şifre asla); tıklayıp şifrenizi yazarak geçersiniz. Davet bağlantısı da orada yapıştırılır.
- **Aynı bilgisayarda ikinci takım:** Her Bellek bir takımdır. İkinci bir takım için ayrı veri klasörü ve bağlantı noktasıyla ikinci bir Bellek açın, ör. `BELLEK_DATA_DIR="$HOME/Library/Application Support/Bellek-2" PORT=8788 npm start`; ana sayfadaki “Yeni bir takım mı kuracaksınız?” komutu sizin için hazırlar. İki takımın oturumları birbirini kapatmaz.
- **Şifrenizi unuttuysanız:** Üyenin şifresini takım sahibi ya da yöneticisi Ayarlar › Takım'dan sıfırlar. Takımın sahibi şifresini unuttuysa Bellek'in kurulu olduğu bilgisayarda `npm run sifre-sifirla` çalıştırır (başka bir hesap için `npm run sifre-sifirla -- ad@ornek.com`). Komut geçici bir şifre yazar ve açık oturumları kapatır; bu şifreyle girince hemen yeni şifre istenir.
- **Yedekten dönmek hesapları değiştirmez:** Eski bir yedeğe döndüğünüzde ya da arşiv içe aktardığınızda içerik değişir, hesaplar ve oturumlar şimdiki hâliyle kalır.

Takım arkadaşlarınızın kendi bilgisayarlarından girebilmesi için Bellek'i ağa açık başlatın: `HOST=0.0.0.0 npm start`. Girecekleri adres Ayarlar → Takım'da yazar.

## Ortam değişkenleri

| Değişken | Anlamı |
| --- | --- |
| `PORT` | Sunucu portu (varsayılan 8787) |
| `HOST` | Dinlenecek adres (varsayılan `127.0.0.1`). Ağda paylaşmak için `0.0.0.0` |
| `BELLEK_PASSWORD` | Kurulum kodu. İlk hesap normalde yalnızca Bellek'in çalıştığı bilgisayardan açılır; bu değer verilirse ilk hesap başka bir bilgisayardan da bu kodla açılabilir. Hesap açıldıktan sonra kullanılmaz |
| `BELLEK_DATA_DIR` | Veri klasörünü başka bir yere taşır |
| `BELLEK_MOCK=1` | Anahtarsız deneme sağlayıcısını açar; sahte çıktılarla tüm akışı sınamak içindir |
| `BELLEK_DIST_DIR` | Derlenmiş arayüzün klasörü (varsayılan `dist/`) |
| `BELLEK_DUE_INTERVAL_MS` | Yayın zamanı ve haftalık özet denetiminin sıklığı (varsayılan 30 sn; testler kısaltır) |
| `BELLEK_WEBHOOK_COALESCE_MS` | Art arda gelen “güncellendi” olaylarının tek webhook'a birleştirilme süresi (varsayılan 6 sn) |

## Onay bağlantısını paylaşmak

Onay bağlantıları Bellek'in kendi sunucusundan açılır. Varsayılan kurulumda Bellek yalnızca bu bilgisayarı dinler; bağlantı da yalnızca bu bilgisayarda çalışır. Başkasına göndermek için iki yol var:

- **Aynı ağdaki biri:** Bellek'i `HOST=0.0.0.0 npm start` ile başlatın ve bağlantıdaki `127.0.0.1` yerine bilgisayarınızın ağ adresini yazın.
- **İnternetteki biri:** Bellek'i bir tünelle (Cloudflare Tunnel, Tailscale Funnel, ngrok) dışarı açın ve bağlantının başındaki adresi tünel adresiyle değiştirin. Önce takım sahibi hesabını bu bilgisayardan oluşturmuş olun. Tünelden yalnızca onay sayfası ve takvim aboneliği açılır; stüdyonun geri kalanı bu bilgisayara kapalı kalır.

Stüdyoyu hesaplar korur; onay sayfası bilerek hesapsızdır, çünkü müşterinizin hesabı yoktur. Bağlantıdaki uzun anahtar yalnızca o tek gönderiyi ve görsellerini açar, tahmin edilemez ve **Bağlantıyı kapat** ile anında geçersiz olur.

## Bilinen sınırlar

- Bellek gönderileri yayınlamaz; neyin ne zaman çıkacağını tutar. Platformlara doğrudan yayın, her platformda sizin adınıza onaylanmış bir geliştirici uygulaması gerektirir.
- Kişiye özel model eğitimi (LoRA) yoktur; kişi tutarlılığı referans fotoğraflarla sağlanır.
- Bütçe tutarları tahmindir: Bellek üzerinden yapılan çağrılar, birim fiyatlarla çarpılır. Kesin fatura sağlayıcının panelindedir.
- Video önizleme kareleri için `ffmpeg` kuruluysa kullanılır; yoksa videolar önizlemesiz listelenir. HEIC fotoğraflar macOS'ta yüklenirken JPEG'e çevrilir.
- Sağlayıcıların içerik kuralları geçerlidir; gerçek kişilerin görüntülerini yalnızca izinleriyle kullanın.

## Geliştirme

```bash
npm run typecheck                  # arayüz ve sunucu için tip denetimi
npm test                           # birim ve uçtan uca testler (geçici veriyle, deneme sağlayıcısıyla)
npm run guncellemeler              # shared/changelog.ts'ten GUNCELLEMELER.md'yi yeniden üretir
BELLEK_MOCK=1 BELLEK_DATA_DIR=/tmp/bellek-deneme npm run dev   # anahtarsız, ayrı veriyle deneme
```

`npm test` her koşuda boş bir port ve geçici bir veri klasöründe kendi deneme sunucusunu açar; gerçek hafızaya dokunmaz. Yeni bir değişiklik yaptığınızda `shared/changelog.ts` dosyasına bir madde ekleyip `npm run guncellemeler` çalıştırın; test, iki dosyanın uyumlu olduğunu denetler.

- `server/` — Express sunucusu, SQLite (`node:sqlite`), üretim kuyruğu, sağlayıcı bağdaştırıcıları (`server/providers/`), sohbet yönetmeni (`server/ai/`).
- `src/` — React arayüzü.
- `shared/` — iki tarafın ortak tipleri.
