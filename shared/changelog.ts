// Uygulamanın içindeki "Yenilikler" ekranının kaynağı. En yeni sürüm en üstte durur;
// her yeni değişiklik buraya ve GUNCELLEMELER.md dosyasına birlikte yazılır.

export type ChangeKind = 'new' | 'improved' | 'fixed';

export interface ChangeItem {
  kind: ChangeKind;
  title: string;
  /** Kısa açıklama: ne değişti, nerede bulunur. */
  body: string;
  /** Uygulama içinde ilgili yere götüren yol (ör. "/ayarlar/entegrasyonlar"). */
  link?: string;
}

export interface ChangeEntry {
  /** Değişmeyen kimlik; okunmamış rozeti bununla karşılaştırılır. */
  id: string;
  date: string;
  title: string;
  summary?: string;
  items: ChangeItem[];
}

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = {
  new: 'Yeni',
  improved: 'İyileştirme',
  fixed: 'Düzeltme',
};

export const CHANGELOG: ChangeEntry[] = [
  {
    id: '2026-12-29-bugun-ekrani',
    date: '2026-12-29',
    title: 'Bugün ekranı',
    summary: 'Günün bütün işleri tek ekranda; Bellek’i günün ilk açışınızda karşınıza bu ekran çıkar.',
    items: [
      {
        kind: 'new',
        title: 'Bugün',
        body: 'Bugün paylaşılacaklar, tarihi geçenler, yeni müşteri istekleri, yanıt ya da düzeltme bekleyen müşteriler, onay bekleyenler, aylık paketi eksik markalar ve yarının gönderileri bir arada. Metni kopyalayıp paylaşın, “Yayınlandı”ya basın; biten iş listeden düşer. Takımda “Bana atananlar”a süzebilirsiniz. Kısayolu: G, sonra B.',
        link: '/bugun',
      },
      {
        kind: 'fixed',
        title: 'Yedekten geri yüklerken hata',
        body: 'Geri yükleme sürerken açılan sayfalar kısa süre hata verebiliyordu; artık veritabanı kesintisiz değişiyor.',
        link: '/ayarlar/veri',
      },
    ],
  },
  {
    id: '2026-12-27-planlama-ve-musteri-istekleri',
    date: '2026-12-27',
    title: 'Özel günler, en iyi saatler, aylık paket ve müşteri istekleri',
    summary: 'Ayı planlamak, müşteriye söz verilen gönderi sayısını tutturmak ve müşteriden istek almak kolaylaştı.',
    items: [
      {
        kind: 'new',
        title: 'Takvimde özel günler',
        body: 'Bayramlar, anma günleri, Anneler ve Babalar Günü, Black Friday gibi günler takvimde yazar. “Yapay zekâyla planla” aralıktaki özel günleri de bilir ve yalnızca markaya uyanları kullanır; istemezseniz kapatın. “Gelecek ay” düğmesi tarihleri ve markanın paketindeki sayıyı doldurur. Dinî günler hesapla bulunur, bir gün oynayabilir (≈).',
        link: '/takvim',
      },
      {
        kind: 'new',
        title: 'En iyi paylaşım zamanları',
        body: 'Markanın ölçülmüş gönderilerinden hangi gün ve saatte daha çok etkileşim aldığı çıkarılır. Gönderide tarih alanının üstünde öneri olarak görünür, tıklayınca tarih ayarlanır; Sonuçlar’da marka seçince de listelenir. En az 8 ölçülmüş gönderi gerekir.',
        link: '/sonuclar',
      },
      {
        kind: 'new',
        title: 'Aylık müşteri paketi',
        body: 'Marka sayfasındaki “Gönderiler” bölümüne ayda kaç gönderi anlaştığınızı yazın. Yayınlanan, planlı ve eksik sayısı orada ve takvimin üstünde görünür; haftanın özeti eksik kalan markaları söyler.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'new',
        title: 'Instagram sonuçları kendiliğinden güncellenir',
        body: 'Son 60 günde yayınlanan Instagram gönderilerinin beğeni ve yorum sayıları, Bellek açıkken günde bir güncellenir; Sonuçlar’daki “Instagram’dan güncelle” ile hemen de yapılır. Bellek’te hazırladığınız gönderi, metni Instagram’dakiyle aynıysa kendiliğinden eşleşir. Erişim, kaydetme ve paylaşım sayılarını yine elle girersiniz. Instagram bağlantısı gerekir.',
        link: '/sonuclar',
      },
      {
        kind: 'new',
        title: 'Müşteri portalından istek',
        body: 'Müşteriniz portaldaki “Yeni istek” ile ne istediğini ve hangi güne istediğini yazar. İstek size bildirim olarak gelir ve İçerik’e fikir olarak düşer; siz planladıkça müşteri durumunu portalda görür.',
        link: '/icerik',
      },
    ],
  },
  {
    id: '2026-12-25-rakip-ve-drive-yedegi',
    date: '2026-12-25',
    title: 'Rakip takibi ve Drive’a otomatik yedek',
    summary: 'Rakiplerin Instagram’da ne paylaştığını ve neyin tuttuğunu görün; verileriniz her gün Drive’ınıza yedeklensin.',
    items: [
      {
        kind: 'new',
        title: 'Rakip takibi',
        body: 'Hafıza’da bir markayı açın, “Rakipler” bölümüne en fazla 5 Instagram hesabı ekleyin. Bellek açıkken hesaplar günde bir okunur: takipçi sayısı ve değişimi, paylaşım sıklığı, gönderi başına etkileşim ve son 30 günün gönderileri (en çok tutan ya da en yeni). Pazartesi gelen haftanın özeti rakiplerin kaç gönderi paylaştığını ve hangisinin en çok tuttuğunu da söyler. Instagram bağlantısı gerekir; kişisel hesaplar okunamaz.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'new',
        title: 'Google Drive’a otomatik yedek',
        body: 'Ayarlar › Veri ve yedekleme’de açın: Bellek açıkken günde bir kez veritabanı ve yeni medya Drive’daki “Bellek Yedek” klasörüne yüklenir, son 30 veritabanı kopyası saklanır. “Drive’dan geri yükle” ile, yeni bir bilgisayarda bile, istediğiniz güne dönebilirsiniz. API anahtarları yüklenmez. Yedek alınamazsa bildirim gelir.',
        link: '/ayarlar/veri',
      },
      {
        kind: 'improved',
        title: 'Drive kurulum adımları',
        body: 'Google Cloud’daki uygulama “Test” durumunda kalırsa Google bağlantıyı 7 günde bir düşürür. Adımlara uygulamayı yayınlama eklendi; Drive’ı daha önce bağladıysanız bunu bir kez yapıp yeniden bağlanın.',
        link: '/ayarlar/entegrasyonlar',
      },
      {
        kind: 'fixed',
        title: 'ZIP’ten geri yüklemede müzikler',
        body: 'Dışa aktarılan arşivdeki montaj müzikleri içe aktarırken atlanıyordu; artık onlar da geri geliyor.',
      },
    ],
  },
  {
    id: '2026-12-16-baglantilar',
    date: '2026-12-16',
    title: 'Google Drive ve Instagram bağlantıları',
    summary: 'Kütüphaneden Drive’a gönderin; markanın Instagram hesabını Hafıza’ya aktarıp markayı tanıtın.',
    items: [
      {
        kind: 'new',
        title: 'Instagram’dan tanı',
        body: 'Hafıza’da bir markayı açın, “Kimlik ve ses”teki “Instagram’dan tanı”ya basın ve hesabı yazın (@marka ya da profil bağlantısı). Son 12, 24 ya da 50 gönderi okunur: biyografi tanıtıma, web sitesi ve profil fotoğrafı (logo olarak) markaya, gönderilerin görselleri “Örnek” olarak eklenir. İsterseniz gönderiler İçerik’e beğeni ve yorum sayılarıyla “yayınlandı” olarak girer; Sonuçlar ve aylık rapor dolar, yeniden aktarınca çoğalmaz, sayılar güncellenir. Yapay zekâ da biyografi, açıklamalar ve görsellerden sektörü, hedef kitleyi, renkleri ve görsel üslubu çıkarır, ses tonu için öneriler sunar. Yalnızca boş alanlar doldurulur.',
      },
      {
        kind: 'new',
        title: 'Instagram bağlantısı',
        body: 'Ayarlar › Entegrasyonlar › Instagram: ajansınızın Instagram işletme hesabının Meta anahtarını bir kez girin; herkese açık her işletme ve içerik üreticisi hesabı okunabilir. Kurulum adımları kartın “Nasıl bağlanır?” kısmında. Uygulama kimliği ve gizli anahtarı da verirseniz bağlantının süresi dolmaz.',
        link: '/ayarlar/entegrasyonlar',
      },
      {
        kind: 'new',
        title: 'Drive’a gönder',
        body: 'Ayarlar › Entegrasyonlar’da Google Drive’ı bağlayın; sonra Kütüphane’de görsel ve videoları seçip “Drive’a gönder”. “Acme Kahve / Aralık” gibi bir yol yazarsanız iç içe klasörler açılır. Bellek yalnızca kendi açtığı klasörleri ve gönderdiği dosyaları görür; Drive’ınızın geri kalanına erişemez.',
        link: '/kutuphane',
      },
    ],
  },
  {
    id: '2026-12-16-gunluk-kullanim',
    date: '2026-12-16',
    title: 'Günlük kullanım için yeni özellikler',
    summary: 'Bellek’i ajans işinde her gün kullanmak için eklenenler. Hepsi bu bilgisayarda çalışır; e-postayla gönderme ve telefona bildirim gibi her zaman açık bir sunucu isteyen parçalar, Bellek bir sunucuya taşındığında açılacak şekilde hazırlandı.',
    items: [
      {
        kind: 'new',
        title: 'Başka dile çevir',
        body: 'Gönderi düzenleyicisinde “⋯” › “Başka dile çevir…”. İngilizce, Almanca, Fransızca, İspanyolca, İtalyanca, Arapça, Rusça, Felemenkçe ya da Türkçe seçin. Metin, etiketler, başlık ve varsa görsel üstü başlıklarla kaydırmalı kareler çevrilir; markanın tonu, emojiler, adlar ve fiyatlar korunur. Çeviri aynı medya, marka ve kampanyayla yeni bir taslak olarak açılır (her dil ayrı gönderi) ya da isterseniz bu gönderinin yerine yazılır; o zaman eski metin sürüm geçmişinde kalır, “Geri al” ile de dönebilirsiniz.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Ekip onayı (müşteriden önce)',
        body: 'Gönderi düzenleyicisinde müşteri onayının üstünde yeni “Ekip onayı” bölümü. “Onaya gönder” ile gönderiyi (isterseniz bir notla) takımdan onaylama yetkisi olanlara yollarsınız; onlara bildirim gider. Onaylayan “Onayla” der ya da “Düzeltme iste” ile neyin değişmesi gerektiğini yazar; karar size bildirim olarak döner. Onaylandıktan sonra müşterinin göreceği metin ya da medya değişirse onay yeniden beklemeye düşer (onaylayanın kendi düzeltmesi bozmaz). İçerik listesinde onay durumu görünür, onaylayanlar için “Onayımı bekleyen” süzgeci ve seçili gönderileri toplu “Onayla” var. Ayarlar › Genel › İş akışı’ndaki “Müşteriden önce ekip onayı” açıksa müşteri onay bağlantısı ancak ekip onayından sonra açılır. Yeni yetki: “İçerik onaylayabilir”; Yönetici rolündekilere kendiliğinden verildi.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Marka sesini geçmiş gönderilerden öğren',
        body: 'Hafıza’da bir markayı açın, marka kitindeki “Geçmiş gönderilerden öğren”e basın. Instagram’ın “Bilgilerini indir” dosyasını (posts_1.json), LinkedIn’in Shares.csv’sini ya da metin sütunu olan herhangi bir tabloyu seçin, gönderileri yapıştırın ya da Bellek’te yayınlanmış gönderileri katın. Bellek ses tonunu, “her zaman” ve “asla” kurallarını, emoji alışkanlığını, ortalama uzunluğu ve sık kullanılan etiketleri çıkarır. Hiçbir şey kendiliğinden değişmez: önerilerden seçtikleriniz uygulanır; kurallar ve etiketler var olanlara eklenir, notlar hafızaya yazılır. Instagram dosyalarındaki bozuk Türkçe karakterler kendiliğinden düzeltilir.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'new',
        title: 'Aylık müşteri raporu',
        body: 'Bir markanın sayfasında “Müşteriyle paylaş” › “Aylık rapor” (ya da Sonuçlar’da marka seçiliyken): o ay yayınlanan gönderiler, toplam erişim ve etkileşim, geçen aya göre değişim, en iyi üç gönderi görselleriyle, platformlara göre döküm, müşteri onayları ve gelecek ayın planı tek, beyaz, yazdırılabilir bir sayfada. Ay seçilebilir; “Yazdır ya da PDF kaydet” ile müşterinize gönderirsiniz. Değerlendirmenizi “Notlar”a yazın, rapora basılır. Ayın ilk günü, geçen ay yayın yapmış markaların raporlarının hazır olduğu bildirilir. Rapor otomatik e-postayla gitmiyor; bu, Bellek bir sunucuya taşındığında açılacak.',
        link: '/sonuclar',
      },
      {
        kind: 'new',
        title: 'Uygulama olarak yükle, telefondan fotoğraf çek',
        body: 'Bellek artık kendi simgesiyle, kendi penceresinde açılan bir uygulama olarak yüklenebilir: Chrome ya da Edge’de adres çubuğundaki yükle simgesi ya da Ayarlar › Genel › “Uygulama olarak yükle”; Safari’de Paylaş › “Dock’a Ekle”. Uygulama simgesine sağ tıklayınca İçerik, Takvim ve Kütüphane’ye kısayollar çıkar. Telefonda Kütüphane’nin sağ altındaki kamera düğmesi doğrudan kamerayı açar; çektiğiniz fotoğraf ya da video kütüphaneye yüklenir. Telefonda ana ekrana ekleme ve uygulama kapalıyken bildirim, Bellek HTTPS’li bir adreste çalıştığında açılır; altyapısı hazır.',
      },
      {
        kind: 'new',
        title: 'Müşteri portalı',
        body: 'Bir markanın sayfasında “Müşteriyle paylaş” › “Müşteri portalı…”: müşterinize bir kez gönderdiğiniz kalıcı bağlantı. Müşteri hesap açmadan o markanın planlı ve yayınlanmış gönderilerini aylara göre görür; “Onay bekleyen”, “Planlananlar” ve “Yayınlananlar” arasında geçer, gönderileri onaylar ya da düzeltme ister ve her gönderinin altında sizinle yazışır. Kararlar gönderinin müşteri onayına, yazışma düzenleyicideki “Müşteriyle yazışma” kutusuna düşer; yanıtınızı müşteri portalda görür. Taslaklar, fikirler, başka markalar ve ekibin iç yorumları hiç görünmez; ekip onayı açıksa yayınlanmamış gönderiler ancak ekip onayından sonra görünür. İsterseniz portala şifre koyun; bağlantıyı yenileyip eskisini geçersiz kılabilir ya da portalı kapatabilirsiniz. Müşteriniz Bellek’e bu bilgisayardan değil, ağdan ya da bir sunucudan erişebildiğinde kullanılır.',
      },
      {
        kind: 'new',
        title: 'Kısa video: şablon, açılış yazısı, müzik, konuşmadan altyazı',
        body: 'Kütüphane’de birkaç görsel ya da video seçip “Montaj”: artık bir şablon seçebilirsiniz. “Hızlı kesme” Reels ve TikTok için (görseller 1,5 saniye, videolar en çok 4 saniye), “Hikâye” görselleri dörder saniye yavaşça yakınlaştırarak gösterir, “Sade” eskisi gibi. “Açılış yazısı” ilk üç saniyede büyük harflerle videonun üstünde durur. “Fon müziği” ile takımın müzik kitaplığından bir parça seçin ya da MP3, M4A, WAV yükleyin; müzik sona kadar sürer, seslendirmenin altında kısılır, sonda yavaşça biter. Altyazı artık seslendirme olmadan da eklenebilir: videodaki konuşma OpenAI ile yazıya dökülür ve konuşmanın zamanına göre ekrana gelir.',
        link: '/kutuphane',
      },
      {
        kind: 'new',
        title: 'Bağlantıdan ekle: Google Drive ve Dropbox',
        body: 'Kütüphane › ⋯ › “Bağlantıdan ekle…”: Drive’da “Bağlantıya sahip olan herkes” ile paylaşılmış bir dosyanın, Dropbox’taki bir dosyanın ya da bütün bir klasörün bağlantısını yapıştırın; görseller ve videolar indirilip kütüphaneye eklenir. Tek seferde on bağlantıya kadar. Canva tasarımları için PNG ya da MP4 olarak indirip yükleyin.',
        link: '/kutuphane',
      },
      {
        kind: 'fixed',
        title: 'Pencerelerde imleç doğru alanda başlar',
        body: 'Bir pencere açıldığında (ekip daveti, yeni koleksiyon, şablon adı ve benzerleri) imleç artık doğrudan yazılacak alanda duruyor; önceden Kapat düğmesine gidiyordu.',
      },
    ],
  },
  {
    id: '2026-12-01-gece',
    date: '2026-12-01',
    title: 'Gece çalışması: düzeltmeler ve yeni özellikler',
    summary: 'Siz uyurken sistemi baştan sona gözden geçirip bulduğum sorunları düzelttim, ardından ekibin işini kolaylaştıracak yeni özellikler ekledim. Her değişiklik otomatik testlerle ve ayrı bir deneme sunucusunda sınandı; yedi bağımsız kod incelemesinin bulguları da düzeltildi. Nereden başlamalı: İçerik’te bir gönderi açıp “Diğer” menüsündeki “Sürüm geçmişi”ne, medyanın altındaki alt metin alanına ve etiketlerin yanındaki “Setler”e bakın; kenar çubuğundaki zil bildirimleri toplar, Kütüphane’nin “…” menüsü yinelenen ve kullanılmayan dosyaları bulur, bir hafıza kaydını “Diğer” menüsünden dışa aktarıp başka bir Bellek’te Hafıza sayfasındaki “İçe aktar” ile açabilirsiniz. Güncellemeden sonraki ilk açılışta veritabanı kendiliğinden yükseltilir ve öncesi yedeklenir.',
    items: [
      {
        kind: 'new',
        title: 'Yenilikler ekranı',
        body: 'Bu sayfa. Bellek her güncellendiğinde neyin değiştiği burada yazar; okunmamış bir güncelleme varsa kenar çubuğundaki “Yenilikler” bağlantısında nokta görünür. Üstteki düğmelerle yalnızca yenileri, iyileştirmeleri ya da düzeltmeleri görebilirsiniz; “Bir bakışta” listesi yeni özelliklerin başlıklarını toplar, uzun açıklamalar “Devamını oku” ile açılır.',
      },
      {
        kind: 'new',
        title: 'Entegrasyonlar (webhook)',
        body: 'Ayarlar → Entegrasyonlar. Gönderi, onay, üretim, kütüphane ve hafıza olaylarını Zapier, Make, n8n ya da kendi sunucunuza iletin. Her webhook için “Sına” düğmesi, açma/kapama, son hata ve gönderim geçmişi var; gizli anahtar verirseniz istekler HMAC-SHA256 ile imzalanır.',
        link: '/ayarlar/entegrasyonlar',
      },
      {
        kind: 'new',
        title: 'Bildirim merkezi',
        body: 'Kenar çubuğundaki zil. Müşteri onay bağlantısından karar verdiğinde, “Planlandı” durumundaki bir gönderinin yayın zamanı geldiğinde, uzun süren bir video bittiğinde ya da başarısız olduğunda, bütçenin %80’i ve tamamı harcandığında ve davet ettiğiniz üye takıma katıldığında haber verir. Her bildirim ilgili sayfaya götürür; isterseniz sekme arka plandayken masaüstü bildirimi de çıkar.',
      },
      {
        kind: 'new',
        title: 'Bildirim tercihleri',
        body: 'Ayarlar → Hesabım → Bildirimler. Her üye hangi olaylarda haber alacağını kendisi seçer: müşteri kararları, onay hatırlatmaları, yayın zamanı, size atanan gönderiler, yorumlar, biten ya da yarıda kalan üretimler, haftalık özet, bütçe uyarıları ve takıma katılanlar ayrı ayrı açılıp kapatılır. Listede yalnızca yetkinize göre size gelebilecek türler görünür. Güvenlik uyarıları ve yeni bir cihazdan giriş bildirimi kapatılamaz. Zil açıkken sağ üstteki ayar simgesi doğrudan buraya getirir.',
        link: '/ayarlar/hesap#bildirimler',
      },
      {
        kind: 'new',
        title: 'Yayın öncesi denetim',
        body: 'Gönderi editöründe önizlemenin altındaki liste, paylaşmadan önce neyin eksik olduğunu söyler. Platformun reddedeceği durumlar “engel” sayılır: metin ve etiketler birlikte karakter sınırını aşıyor, Instagram’da 30’dan fazla etiket var, Instagram, TikTok ya da YouTube gönderisinde görsel yok, TikTok ya da Shorts için video yok, müşteri düzeltme istedi. Görselin oranı seçilen biçime uymuyorsa, alt metin eksikse, tarih verilmediyse ya da geçtiyse ve müşteri onayı bekleniyorsa “uyarı” çıkar. Her maddeye tıklayınca ilgili alana gidilir; engel varsa üst çubukta kırmızı bir rozet görünür. İçerik listesinde engelli taslak ve planlanmış gönderiler kırmızı simgeyle işaretlenir, “Yayına hazır değil” düğmesi yalnızca onları gösterir. Yayın zamanı bildirimi de gönderi hazır değilse nedenini yazar; post.due webhook’u `ready` ve `problems` alanlarını taşır. Metin sayacı artık etiketleri de sayar, çünkü platformlar ikisini tek metin olarak alır.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Ana sayfa ve giriş sayfası',
        body: 'Oturum kapalıyken Bellek artık bir ana sayfayla açılıyor: Bellek’in ne yaptığı, bir markanın içeriğinin tanıtmaktan yayına kadar izlediği yol ve verilerin nerede durduğu. Koyu bir masada duran kontakt baskıda kareler karanlıktan belirir, turuncu kalem birini daire içine alır ve üstüne bir büyüteç gelir; fareyi başka bir karenin üstüne getirince büyüteç oraya kayar. Kareler sizin dosyalarınız değildir, sayfanın kendisi üretir: giriş yapmamış birine kütüphanenizden hiçbir şey gösterilmez. Takımın adı da artık yalnızca giriş yapınca görünür. “Giriş yap” ayrı bir sayfaya götürür: bu cihazda giriş yapılmış hesaplar listede durur, birine tıklayıp yalnızca şifrenizi yazarsınız; başka bir hesapla girebilir ya da bir hesabı listeden kaldırabilirsiniz (şifre hiçbir zaman saklanmaz). Davet bağlantınızı aynı sayfada yapıştırıp takıma katılırsınız. Bellek’in çalıştığı bilgisayardan açıldığında “Yeni takım kur” aynı bilgisayarda, verileri ayrı duran ikinci bir takımı nasıl açacağınızı gösterir; iki takımın oturumları birbirini kapatmaz. Oturumunuz bir sayfadayken düşerse giriş yapınca o sayfaya dönersiniz.',
      },
      {
        kind: 'new',
        title: 'Şifremi unuttum',
        body: 'Takımın sahibi şifresini unutursa Bellek’in kurulu olduğu bilgisayarda terminalde `npm run sifre-sifirla` komutunu çalıştırır; başka bir hesap için sonuna e-posta adresi yazılır. Komut geçici bir şifre üretir ve hesabın açık oturumlarını kapatır. Bu şifreyle girince Bellek hemen yalnızca sizin bileceğiniz yeni bir şifre ister; geçici şifre bir daha işe yaramaz. Üyelerin şifresini yine Ayarlar › Takım’dan sıfırlayabilirsiniz.',
      },
      {
        kind: 'new',
        title: 'Yayın zamanı gelince otomatik paylaşıma hazır',
        body: 'Tarihi gelen her “Planlandı” gönderi bir kez duyurulur ve “Yayın zamanı geldi” webhook’u gönderinin metni, etiketleri ve görselleriyle birlikte gider. Zapier, Make ya da n8n ile bağlayıp Instagram, LinkedIn ve diğer platformlara otomatik paylaşabilirsiniz. Tarihi değiştirirseniz yeniden duyurulur; bir günden eski kaçırılmış tarihler sessizce geçilir.',
        link: '/ayarlar/entegrasyonlar',
      },
      {
        kind: 'new',
        title: 'İstem kütüphanesi',
        body: 'Sık yazdığınız istemleri bir kez kaydedin, sonra stüdyoda yazma alanının yanındaki kitap simgesinden tek tıkla ekleyin. İstem bir kipe (Görsel, Video, Gönderi…) bağlanabilir; @anmalar korunur. Takımın ortak kütüphanesidir: Hafıza → İstemler sekmesinden arar, düzenler, silersiniz; en çok kullanılanlar üste çıkar.',
        link: '/hafiza?sekme=prompts',
      },
      {
        kind: 'new',
        title: 'Boyut paketi',
        body: 'Bir görseli açın ve “Boyut paketi”ne basın: Instagram gönderi ve hikâye, X, LinkedIn, Facebook, Pinterest, YouTube kapak, web afişi, A4… seçtiğiniz her ölçüde bir kopya çıkar. Üç sığdırma yolu var: akıllı kırpma (en dikkat çeken bölge korunur), bulanık zemin (görselin tamamı görünür, boşluğu kendi bulanık kopyası doldurur) ve marka renginde düz zemin. Yapay zekâ kullanılmaz, ücretsizdir; kopyalar özgünün türevi olarak kütüphaneye eklenir.',
        link: '/kutuphane',
      },
      {
        kind: 'new',
        title: 'Marka uyum denetimi',
        body: 'Gönderi editörünün sağındaki “Marka uyumu” kutusu. Yazarken anında: markanın emoji tercihi, “Asla” alanında tırnak içinde yazdığınız yasaklı sözler, imza etiketleri, metne gömülü etiketler, Instagram’da kesilen uzun ilk satır ve tıklanmayan bağlantılar. “Denetle” ile de metin modeli markanın sesine, değerlerine ve takımın kurallarına göre 100 üzerinden puan verir, sorunları alıntılarıyla gösterir ve düzeltilmiş bir metin önerir; tek tıkla uygulanır, geri alınabilir.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Takvime aktar',
        body: 'Takvim sayfasındaki “Takvime aktar” menüsü. Tarihli gönderileri .ics dosyası olarak indirebilir ya da bir abonelik bağlantısı açıp Apple Takvim, Google Takvim veya Outlook’a ekleyebilirsiniz; takvim saatte bir kendiliğinden güncellenir ve planlanan her gönderiden 15 dakika önce hatırlatır. Bağlantıyı istediğiniz an yenileyebilir ya da kapatabilirsiniz.',
        link: '/takvim',
      },
      {
        kind: 'new',
        title: 'Gönderilerde ekip yorumları',
        body: 'Her gönderinin altında takım içi yorumlar. “Anın” ile bir takım arkadaşınızı seçerseniz ona bildirim gider; gönderiyi daha önce yorumlamış olanlar da yeni yorumdan haberdar olur. Yalnızca görüntüleme yetkisi olan üyeler de yorum yazabilir; müşteri onay sayfasında yorumlar görünmez. İçerik listesinde yorum sayısı gösterilir.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Gönderi metninin sürüm geçmişi',
        body: 'Gönderi düzenleyicisinde “Diğer” › “Sürüm geçmişi…” başlık, metin, etiketler, görsel tarifi ve notların son 20 hâlini gösterir: kimin ne zaman değiştirdiği, yapay zekânın mı yazdığı, o sürümde hangi kelimelerin eklenip çıkarıldığı. “Şimdiki metinle farkı” bir sürüme dönünce neyin değişeceğini gösterir; “Bu sürüme dön” hepsini tek tıkla geri getirir, yanlışlıkla dönerseniz bildirimdeki “Geri al” ile vazgeçersiniz. Aynı kişinin aynı sekmede on dakika içinde yazdıkları tek sürümde birleşir; “Güçlendir”, “Kısalt” gibi yapay zekâ yeniden yazımları ve marka denetiminden uygulanan öneriler her zaman ayrı sürüm olur, böylece yapay zekâdan önceki metin hiç kaybolmaz. Yalnızca görüntüleyebilen üyeler geçmişi görür ama geri dönemez. Kalıcı silinen gönderinin sürümleri ve yorumları da silinir.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Kütüphane koleksiyonları',
        body: 'Görselleri “Bahar kampanyası”, “Ürün çekimleri” gibi koleksiyonlarda toplayın. Kütüphanede birkaç dosya seçip “Koleksiyona ekle” deyin ya da oradan yeni bir koleksiyon açın; üstteki süzgeçle yalnızca o koleksiyonu görün. Bir dosya birden fazla koleksiyonda olabilir; koleksiyonu silmek dosyalara dokunmaz.',
        link: '/kutuphane',
      },
      {
        kind: 'new',
        title: 'Gönderiyi çoğalt ve başka platforma uyarla',
        body: 'Gönderi editörünün “⋯” menüsünde. “Çoğalt” aynı gönderinin taslak bir kopyasını açar. “Başka platforma uyarla” medyayı, görsel istemini, markayı ve kampanyayı taşır; platformu ve biçimi siz seçersiniz, isterseniz metin ve etiketler o platformun uzunluğuna, ritmine ve etiket alışkanlığına göre yeniden yazılır. Instagram’daki bir gönderiden saniyeler içinde LinkedIn ya da X sürümü çıkar.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Marka kılavuzu',
        body: 'Hafıza’da bir markayı açıp “Müşteriyle paylaş” › “Marka kılavuzu”nu seçin: logo, tanıtım cümlesi, hedef kitle ve değerler, renkler (HEX ve RGB kodlarıyla), yazı tipleri, ses tonu, her zaman ve asla kuralları, imza etiketleri, sosyal hesaplar ve örnek görseller tek ve düzenli bir sayfada toplanır. “Yazdır ya da PDF kaydet” ile ajansa, tasarımcıya ya da yeni ekip arkadaşına gönderebilirsiniz.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'improved',
        title: 'Sonuçlar panosundan CSV',
        body: 'Sonuçlar sayfasındaki “İndir”, seçili süre ve markadaki sonucu girilmiş gönderileri tek tabloda verir: tarih, platform, marka, başlık, erişim, beğeni, yorum, kaydetme, paylaşım, tıklama, etkileşim ve etkileşim oranı. “Excel için (Türkçe)” noktalı virgüllü dosya verir; Türkçe Excel onu çift tıklayınca sütunlara ayırır. Diğer seçenek Google E-Tablolar ve benzerleri içindir. Aynı “Excel için indir (Türkçe)” seçeneği İçerik sayfasındaki tablo menüsünde de var.',
        link: '/sonuclar',
      },
      {
        kind: 'fixed',
        title: 'CSV dosyalarında formül koruması',
        body: '“=”, “+”, “-” ya da “@” ile başlayan bir gönderi başlığı veya metni, dışa aktarılan CSV Excel’de açılınca formül olarak çalışabiliyordu. Bu hücrelerin başına artık bir kesme işareti (\') konuyor; Bellek’e geri aktarırken kendiliğinden kaldırılıyor. İçinde virgül ya da noktalı virgül geçen hücreler de her zaman tırnağa alınıyor; Türkçe Excel dosyayı noktalı virgülle bölse bile bir hücrenin ortası yeni bir hücre (ve formül) olmuyor.',
      },
      {
        kind: 'new',
        title: 'Onay hatırlatması',
        body: 'Müşteri bir onay bağlantısına 3 gün içinde yanıt vermezse içerik hazırlayanlara bir kez bildirim gelir (“Müşteri 3 gündür yanıt vermedi: …”); tıklayınca gönderiye gidersiniz, bağlantıyı oradan yeniden kopyalayıp hatırlatabilirsiniz. Kampanya bağlantısındaki gönderiler tek bildirimde toplanır. Karar verilen, yayınlanan ya da silinen gönderiler hatırlatılmaz; iki haftadan eski, unutulmuş bağlantılar da güncellemeden sonra bildirim yağmuruna dönüşmez.',
        link: '/icerik',
      },
      {
        kind: 'improved',
        title: 'Komut paletinde istemler, şablonlar ve etiket setleri',
        body: '⌘K (Windows’ta Ctrl+K) ile açılan aramada artık kayıtlı istemler, gönderi şablonları ve etiket setleri de çıkıyor. İstemi seçince stüdyoda yeni sohbetin yazma alanına eklenir (kipiyle birlikte), şablonu seçince ondan yeni bir gönderi açılır, etiket setini seçince etiketler panoya kopyalanır. Ayrıca “kopyala” düğmeleri tarayıcının pano izni vermediği durumlarda da çalışıyor; yine de kopyalanamazsa ne olduğu söyleniyor.',
      },
      {
        kind: 'new',
        title: 'Takvimde boş günler',
        body: 'Takvim, bugünden itibaren 14 gün içinde hiç gönderi planlanmamış günleri kesik çizgili bir “Boş gün” düğmesiyle işaretler; tıklayınca o güne tarihli yeni bir gönderi açılır. Başlıktaki rozet kaç günün boş olduğunu söyler (“Önümüzdeki 14 günde 3 gün boş”). Henüz hiçbir gönderiye tarih verilmemişse işaret çıkmaz.',
        link: '/takvim',
      },
      {
        kind: 'new',
        title: 'Kullanılmayan dosyaları temizle',
        body: 'Kütüphane › “…” › “Kullanılmayanları bul”: hiçbir gönderide (çöpteki gönderiler dahil), hafıza kaydında, tasarımda ya da koleksiyonda olmayan ve favori de olmayan dosyaları en büyükten küçüğe listeler, toplam boyutu söyler. Süreyi seçin (1 haftadan 1 yıla), istemediklerinizin işaretini kaldırın, “çöpe taşı” deyin; çöp kutusundan ya da bildirimdeki “Geri al” ile geri gelir. Yalnızca bir sohbette görünen dosyalar varsayılan olarak listelenmez; isterseniz onları da gösterir ve sohbette boş kalacaklarını söyler. Yalnızca dosya silebilen üyeler görür.',
        link: '/kutuphane',
      },
      {
        kind: 'new',
        title: 'Etiket setleri',
        body: 'Gönderi düzenleyicisinde etiket alanının yanındaki “Setler”: sık kullandığınız etiket gruplarını (“Hafta sonu”, “Lansman”) tek tıkla ekler. Seçili markanın imza etiketleri ve o markaya ait setler en üstte, genel setler altta durur; zaten ekli olanlar “Ekli” görünür, aynı etiket iki kez eklenmez. “Şimdiki etiketleri set olarak kaydet” ile yeni set açılır; isterseniz yalnızca o markanın gönderilerinde öne çıkar. Setler takımın ortak malıdır; kaydeden ve takım sahibi silebilir. Markanın setleri hafıza kaydını dışa aktarırken marka kitiyle birlikte gider.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Görsellere alt metin',
        body: 'Gönderi düzenleyicisinde, medyanın altında her görsel için bir “Alt metin” alanı var: ekran okuyucu kullananlar görseli bu kısa açıklamayla tanır; Instagram, X, LinkedIn ve Facebook paylaşırken ayrı bir “alternatif metin” alanı sunar, oraya yapıştırırsınız. “Öner” yapay zekâya görseli gönderinin metniyle birlikte okutup bir açıklama yazdırır, “Eksikleri öner” hepsini birden yapar; sonra elle düzeltebilirsiniz. Kontrol listesi alt metni eksik görselleri sayar, İçerik sayfasındaki “Alt metni eksik” düğmesi de bu gönderileri tek listede toplar; alt metinler müşteri onay sayfasında, CSV dışa aktarmada ve hafıza kaydı taşırken de gider.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Aynı gönderiyi iki kişi düzenlerken uyarı',
        body: 'Gönderi açıkken bir takım arkadaşınız (ya da siz başka bir sekmeden) metni değiştirirse editör artık bunu anında görür. Sizin dokunmadığınız alanlar sessizce güncellenir ve “Ayşe bu gönderinin başlığını güncelledi” gibi kısa bir bildirim çıkar. Siz de aynı alana yazıyorsanız kayıt durur ve üstte bir uyarı çıkar: “Onun yazdığını göster” ile onun metnini okuyup “Benimkini kaydet” ya da “Onunkini al” diye seçersiniz. Kendinizinkini kaydederseniz onun metni sürüm geçmişinde durur. Önceden son kaydeden, öbürünün yazdığını fark ettirmeden siliyordu.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Hafıza kaydını başka bir Bellek’e taşı',
        body: 'Bir kişi, marka, ürün, stil ya da mekân sayfasında “Diğer” › “Dışa aktar (.zip)” kaydı tek dosya olarak indirir: tanım, marka kiti (renkler, yazı tipleri, ses tonu, kurallar, etiketler), görseller rolleri ve notlarıyla, kapak ve hafıza notları. Başka bir Bellek’te Hafıza sayfasındaki “İçe aktar” ile açın. İçe aktarma her zaman yeni bir kayıt açar, var olanı değiştirmez; aynı adlı kayıt varsa adın sonuna sayı eklenir. Kütüphanede zaten olan görseller ikinci kez eklenmez. Ajansla müşteri arasında marka kitini taşımak ya da bir kişiyi yeni projeye götürmek için.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'new',
        title: 'Klavye kısayolları',
        body: '“?” tuşu bütün kısayolları gösterir. G ve ardından bir harfle sayfalar arasında geçin: G S Stüdyo, G H Hafıza, G K Kütüphane, G İ İçerik, G T Takvim, G D Tasarım, G A Ayarlar. N yeni bir sohbet açar ve yazma alanına odaklanır. Kısayollar yazı yazarken ya da bir pencere açıkken devreye girmez.',
      },
      {
        kind: 'new',
        title: 'Tablo ile içe ve dışa aktarma',
        body: 'İçerik sayfasının “⋯” menüsünde. “Tablo olarak indir” bütün gönderileri; metin, etiket, tarih, marka, onay durumu ve yayın sonuçlarıyla birlikte Excel’in doğru açtığı bir CSV’ye döker. “Tablodan içe aktar” Excel ya da Google E-Tablolar’da hazırlanmış bir planı toplu olarak gönderiye çevirir: sütun adları Türkçe ya da İngilizce olabilir, noktalı virgüllü Türkçe Excel dosyaları da okunur. Önce önizleme ve satır satır hata listesi gösterilir; bir satır bile hatalıysa hiçbir şey eklenmez. Örnek tablo da indirilebilir.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Haftalık özet',
        body: 'Her pazartesi sabah 09:00’dan sonra içerik hazırlayan herkese tek bir bildirim: bu hafta planlanan gönderiler ve hiç gönderi planlanmamış günler (“Salı ve Perşembe için henüz gönderi planlanmadı”), müşteri onayı bekleyenler, düzeltme istenenler ve tarihi geçtiği hâlde “Yayınlandı” işaretlenmemiş olanlar. Bilgisayar pazartesi kapalıysa özet ilk açılışta gelir.',
      },
      {
        kind: 'new',
        title: 'Toplu gönderi işlemleri',
        body: 'İçerik listesinde gönderilerin yanındaki kutularla birden fazla gönderi seçin (ya da “Tümünü seç”). Alttan çıkan çubukla hepsinin durumunu değiştirin, markaya bağlayın, tarihlerini birkaç gün ileri ya da geri kaydırın veya çöp kutusuna taşıyın. Tablodan içe aktardığınız bir planı düzenlemenin en hızlı yolu.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Benzer ve yinelenen görseller',
        body: 'Her görselin küçük bir “parmak izi” çıkarılır; yeniden boyutlanmış, yeniden kaydedilmiş ya da iki kez yüklenmiş kopyalar böylece tanınır. Bir görseli açınca yanda “Benzer görseller” görünür; Kütüphane’nin “⋯” menüsündeki “Yinelenenleri bul” bütün kopyaları gruplar, her grubun en eskisini korur, diğerlerini tek tıkla çöp kutusuna taşımanızı sağlar. Bu bilgisayarda çalışır, ücretsizdir; eski görsellerin izleri ilk açılışta arka planda çıkarılır.',
        link: '/kutuphane',
      },
      {
        kind: 'new',
        title: 'Gönderi şablonları',
        body: '“Haftanın ürünü”, “Cuma müşteri yorumu” gibi tekrar eden biçimler için: gönderiyi açıp “⋯ → Şablon olarak kaydet” deyin. Metin, etiketler, görsel istemi, marka, biçim ve kaydırmalı kareler şablona girer; görseller ve tarih girmez. İçerik sayfasındaki “Şablondan” ile tek tıkla yeni taslak açılır; en çok kullanılanlar üstte durur. Değişecek yerleri metinde [köşeli parantez] içinde bırakabilirsiniz.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Veri güvenliği uyarıları',
        body: 'Yedekleme sessizce bozulmasın diye: yedek alınamazsa, ayna klasöre (harici disk, iCloud Drive, Dropbox) yazılamazsa ya da açılıştaki denetim veritabanında bozukluk bulursa, veriyi yönetebilen herkese bildirim gider. Aynı sorun her yedekte yeniden duyurulmaz; sorun giderilince “yeniden çalışıyor” bildirimi gelir.',
        link: '/ayarlar/veri',
      },
      {
        kind: 'new',
        title: 'Yeni cihazdan giriş uyarısı',
        body: 'Hesabınıza daha önce görülmemiş bir tarayıcı ya da cihazdan (ör. “Safari · iOS”) giriş yapıldığında size bildirim gelir; saat ve adres de yazar. Tanımadığınız bir girişse Hesabım → Oturumlar’dan o oturumu kapatıp şifrenizi değiştirebilirsiniz. Bildirim yalnızca hesabın sahibine gider.',
        link: '/ayarlar/hesap',
      },
      {
        kind: 'new',
        title: 'Kampanya onay bağlantısı',
        body: 'İçerik sayfasında bir kampanyayı açın ve “Onay bağlantısı”na basın: müşteriniz tek bağlantıdan kampanyanın bütün gönderilerini hesap açmadan görür, adını bir kez yazar ve her gönderiyi ayrı ayrı onaylar ya da düzeltme ister. Kararlar ekibe bildirim olarak düşer; kampanya şeridinde ve her gönderide kaç tanesinin onaylandığı görünür. Bağlantıyı kapattığınızda müşteri hiçbir gönderiyi açamaz; verilmiş kararlar ekipte kalır. Sonradan kampanyaya eklenen gönderiler “Yeni gönderileri ekle” ile bağlantıya katılır.',
        link: '/icerik',
      },
      {
        kind: 'new',
        title: 'Sohbeti dışa aktar',
        body: 'Stüdyoda bir sohbetin “⋯” menüsünden: “Markdown” tek bir dosya verir (görseller Bellek’e bağlantı); “görsellerle ZIP” sohbetin metnini, ürettiği görselleri ve videoları, gönderileri ve eklenen dosyaları tek pakette toplar, Bellek olmadan da her yerde açılır. Sohbeti görebilen herkes dışa aktarabilir.',
      },
      {
        kind: 'new',
        title: 'Gönderi sorumlusu',
        body: 'Her gönderiye bir sorumlu atanabilir (gönderi editöründe “Sorumlu”, ya da içerik listesinde birkaç gönderi seçip “Sorumlu”). Atanan üyeye bildirim gider; toplu atamada tek bir bildirimde toplanır, kendine atayan bildirim almaz. İçerik listesinde sorumlunun resmi görünür ve “Bana atananlar” süzgeciyle kendi işlerinizi görürsünüz.',
        link: '/icerik?sorumlu=ben',
      },
      {
        kind: 'new',
        title: 'Sonuçlar panosu',
        body: 'Kenar çubuğunda yeni “Sonuçlar” sayfası (G R). Yayınlanan gönderilere girdiğiniz erişim, beğeni, yorum, kaydetme ve paylaşım sayıları özetlenir: toplam erişim ve etkileşim, etkileşim oranı, haftalık erişim grafiği, platformlara göre karşılaştırma ve en çok etkileşim alan beş gönderi. Tarih aralığına ve markaya göre süzülür; “Ders çıkar” neyin işe yaradığını hafızaya önerir. Sonucu girilmemiş yayınlar da hatırlatılır.',
        link: '/sonuclar',
      },
      {
        kind: 'improved',
        title: 'Marka sayfasında gönderiler',
        body: 'Hafıza’da bir markayı açınca artık o markanın gönderileri de görünür: kaç tanesi fikir, taslak, planlı ya da yayında; sıradaki planlı gönderi, onay bekleyenler ve düzeltme istenenler, son düzenlenen beş gönderi. “Tümünü gör” İçerik sayfasını o markaya süzülmüş açar.',
        link: '/hafiza?sekme=brand',
      },
      {
        kind: 'improved',
        title: 'Webhook olayları tamamlandı',
        body: 'Üretim tamamlandığında ve başarısız olduğunda artık webhook gidiyor; üretilen dosyalar da “Dosya eklendi” olayına düşüyor. Otomatik kaydedilen düzenlemeler saniyede birkaç güncelleme üretirdi; artık düzenleme durduktan sonra tek bir “güncellendi” olayı gider.',
      },
      {
        kind: 'fixed',
        title: 'Başkasının üretimini durdurma ve yeniden deneme',
        body: 'Üretim yetkisi olan her üye, başkasının işini iptal edip yeniden başlatabiliyordu. Artık yalnızca işi başlatan, takım sahibi ve (gönderi görsellerinde) içerik hazırlayabilenler yapabiliyor.',
      },
      {
        kind: 'fixed',
        title: 'Yeniden denemede bütçe sınırı',
        body: 'Başarısız bir üretimi “Yeniden dene” ile başlatmak aylık sınırı atlayabiliyordu ve harcama ilk başlatana yazılıyordu. Artık sınır denetleniyor ve harcama yeniden deneyen üyeye yazılıyor. Yerel ve ücretsiz işler (2× büyütme, yerel sesli montaj) sınırdan etkilenmiyor.',
      },
      {
        kind: 'fixed',
        title: 'Yetkiye göre arayüz',
        body: 'Yalnızca görüntüleme yetkisi olan üyeler “Yeni gönderi”, “Kampanya paketi”, yükleme, “Kişi ekle”, favori ve düzenleme düğmelerini görüp tıklayınca hata alıyordu. Artık yetkisi olmayan düğmeler gösterilmiyor; gönderi, hafıza kaydı ve tasarım ekranları salt okunur açılıyor.',
      },
      {
        kind: 'fixed',
        title: 'Silme hatasında yanlış bildirim',
        body: 'Silme başarısız olsa bile “çöp kutusuna taşındı” yazıp sayfadan çıkılıyordu. Artık yalnızca gerçekten silinince bildirim ve “Geri al” çıkıyor; geri alma başarısız olursa da söyleniyor.',
      },
      {
        kind: 'fixed',
        title: 'Tasarım editöründe son değişiklik',
        body: 'Düzenledikten hemen sonra sayfadan çıkınca son değişiklik kaydedilmeyebiliyordu. Artık çıkarken ve sekme kapanırken bekleyen kayıt gönderiliyor.',
      },
      {
        kind: 'fixed',
        title: 'Onay bağlantısı tünel arkasında çalışmıyordu',
        body: 'Bellek yalnızca bu bilgisayara açıkken onay bağlantısını Cloudflare Tunnel ya da ngrok gibi bir tünelle paylaşmak, güvenlik denetimine takılıp “Bu adres üzerinden erişime izin verilmiyor” hatası veriyordu. Artık onay sayfası ve takvim aboneliği tünel adresiyle açılıyor; oturum isteyen bütün sayfalar eskisi gibi yalnızca bu bilgisayardan açılıyor.',
      },
      {
        kind: 'fixed',
        title: 'Yedekten dönüş ve erişim',
        body: 'Eski bir yedeğe dönmek, sonradan iptal ettiğiniz takvim abonelik bağlantısını ya da kaldırdığınız bir webhook’u geri getirebiliyordu. Artık bunlar da hesaplar gibi şimdiki hâlleriyle korunuyor.',
      },
      {
        kind: 'fixed',
        title: 'Yedinci incelemeden düzeltmeler',
        body: 'Kampanyadan onaylanmış bir gönderiye ayrı bir onay bağlantısı açıp kapatmak artık müşterinin kampanyadaki kararını silmiyor; “kapat” yalnızca ekibin o an gördüğü bağlantıyı kapatıyor. Onay hatırlatması ekibin gördüğü karara bakıyor: başka bir bağlantıdan onaylanmış gönderi için eski bağlantı yüzünden hatırlatma gelmiyor; bir kampanya için tek bildirim gidiyor ve bekleyen gönderilerin hepsini sayıyor. CSV’de kesme işaretiyle (\') başlayan metinler gidiş-dönüşte aynen kalıyor; gönderi CSV’sine ekip notları da çıkıyor. “Alt metni eksik” süzgeci açıkken kampanya başlığı yine kampanyanın bütün gönderilerini sayıyor.',
      },
      {
        kind: 'fixed',
        title: 'Altıncı incelemeden düzeltmeler',
        body: '“Kopyala” düğmeleri, tarayıcı panoya doğrudan yazmaya izin vermediğinde (ör. Bellek’e aynı ağdaki başka bir bilgisayardan girildiğinde) açık bir pencerenin içinde de doğru kopyalıyor; önceki yedek yol pencere açıkken boş kopyalayıp “kopyalandı” diyebiliyordu — en önemlisi yeni üyenin tek seferlik şifresinde. Açık bir menü varken başka bir yere tıklamak sayfayı menünün düğmesine kaydırmıyor ve tıklama yerine ulaşıyor. Seçenek gruplarında ok tuşu artık ışık kutusunda sonraki görsele geçmiyor ya da tasarımda seçili katmanı kaydırmıyor. Bir penceredeki açılır menüde Esc yalnızca menüyü kapatıyor. Komut paletinden seçilen istem yazma alanındaki taslağı silmiyor, sonuna ekleniyor; şablon araması alan adlarına takılmıyor. Davet edilen üye, hesabı günler önce açılmış olsa da ilk girişinde “güncellendi” bildirimi görmüyor.',
      },
      {
        kind: 'fixed',
        title: 'Klavyeyle kullanım',
        body: '“Diğer” gibi açılır menüler klavyeyle açılınca odak artık menünün içine geçiyor; ok tuşları, Home ve End ile öğeler arasında gezilir, Esc ya da Tab menüyü kapatıp düğmeye döner. Önceden menü sayfanın sonuna yerleştiği için klavyeyle menü öğelerine (Çoğalt, Sürüm geçmişi, Çöp kutusuna taşı…) ulaşılamıyordu. Bir pencere kapanınca odak onu açan düğmeye dönüyor, sayfanın başına düşmüyor. “Bu sürümde ne değişti / Şimdiki metinle farkı” gibi seçenek grupları ok tuşlarıyla değişiyor. Ekran okuyucular sürüm farkında eklenen ve çıkarılan yerleri söylüyor, alt metin alanı karakter sayacını okuyor, açılan “Setler” penceresinin bir adı var.',
      },
      {
        kind: 'fixed',
        title: 'Yeni kurulan takımda gereksiz bildirimler',
        body: 'Bellek’i ilk kez kuran birine “Bellek güncellendi” bildirimi çıkmıyor (önceki sürümü hiç görmediler) ve takım kurulduğu hafta otomatik haftalık özet gitmiyor; ilk özet bir sonraki pazartesi geliyor. Var olan hesaplar güncellemeyi her zamanki gibi görür.',
      },
      {
        kind: 'fixed',
        title: 'Beşinci incelemeden düzeltmeler',
        body: 'Kullanılmayan dosyalar: liste açıkken favoriye aldığınız, bir gönderiye ya da hafızaya eklediğiniz dosya artık çöpe gitmiyor; her dosya taşınmadan hemen önce yeniden denetleniyor, atlananlar bildirimde söyleniyor ve liste kendiliğinden tazeleniyor. Kullanılan bir kırpma ya da büyütmenin aslı, bitmemiş ya da yeniden denenebilecek işlerin kaynak görselleri de korunuyor; “Yinelenenleri bul” da aynı ölçüyü kullanıyor (koleksiyondaki, tasarım katmanındaki ya da sohbetteki kopyayı önermiyor). Çöp kutusunda olmayan bir marka, eski bir listeden gelen “kalıcı sil” isteğiyle görsellerini ve notlarını kaybetmiyor. “Eksikleri öner” arada elle yazılmış alt metni ezmiyor; kaydedilemeyen alt metin silinmiyor. Etiket seti eklerken büyük/küçük harf farkıyla tekrar oluşmuyor, 30 etiket sınırı aşılırsa eklenemeyenler söyleniyor. Çöpteki markanın setleri genel listede görünmüyor, markadan başka türe çevrilen kaydın setleri genele dönüyor.',
      },
      {
        kind: 'fixed',
        title: 'Açılır menüler kenar çubuğunun arkasında kalmıyor',
        body: 'Geniş ekranda sola doğru taşan açılır menüler (seçiciler, “Setler” gibi) kenar çubuğunun arkasında kalıp yarım görünüyordu. Kenar çubuğu artık yalnızca dar ekranda, çekmece olarak açılırken içeriğin üstüne çıkıyor.',
      },
      {
        kind: 'fixed',
        title: 'Dördüncü incelemeden düzeltmeler',
        body: 'Hafıza kaydı içe aktarma: aşırı sıkıştırılmış (ZIP bombası) ya da çok büyük dosyalar diski doldurmadan reddediliyor, yalnızca kayıtta adı geçen dosyalar açılıyor ve yarıda kalan bir içe aktarma arkasında kayıt ya da dosya bırakmıyor; içe aktarmak artık dosya yükleme yetkisi de istiyor. Eşzamanlı düzenleme: notlar ve görsel tarifi de sürüm geçmişine girdiği için çakışmada hiçbir metin kaybolmuyor; kendi kaydınızın yankısı ya da üst üste iki kayıt yanlış uyarı vermiyor; bağlantı koptuktan sonra açık gönderi yeniden okunuyor; yapay zekâ yazımı o alandaki çakışmayı kapatıyor; kaydedilemeyen yazı bir sonraki kayıtta yeniden deneniyor; başka birinin sekme kimliğini taklit ederek uyarıyı atlatmak mümkün değil; bir gönderiden ötekine geçerken bekleyen işler karışmıyor. İndirme yarıda hata verirse artık asılı kalmıyor.',
      },
      {
        kind: 'fixed',
        title: 'Üçüncü incelemeden düzeltmeler',
        body: 'Görselli ZIP indirmesi yarıda kesilirse sunucuda takılı kalmıyor (tüm veriyi dışa aktarma için de geçerli). Kapatılan ya da takımdan çıkarılan üyenin üzerindeki gönderiler sorumlusuz kalıyor, görünmez bir sorumluda takılmıyor. Atama bildirimine tıklayınca “Bana atananlar” süzgeci, İçerik sayfası zaten açıkken de uygulanıyor. Tek gönderilik onay sayfası yine sayfa başlığıyla açılıyor (ekran okuyucular için).',
      },
      {
        kind: 'fixed',
        title: 'İkinci incelemeden düzeltmeler',
        body: 'Büyük bir kütüphanede, benzerlik izleri arka planda çıkarılırken yedeğe dönülürse sunucu çökebiliyordu; artık iş güvenle duruyor ve dönüşten sonra yeniden başlıyor, tek bir arka plan hatası da sunucuyu düşürmüyor. “Yinelenenleri bul” bir gönderide, tasarımda ya da hafızada kullanılan dosyayı silinmek üzere önermiyor, videoları görsellerle karıştırmıyor ve yalnızca gerçekten birbirine yakın kopyaları grupluyor. Toplu işlemler seçimi sessizce kesmiyor, artık görünmeyen gönderileri seçimde tutmuyor, tarihleri yaz saati geçişinde de aynı saatte bırakıyor ve planlı gönderiler geçmişe düşecekse otomatik paylaşım tetiklenmeden önce soruyor. Yedek uyarısı aynı sorun sürerken yinelenmiyor; “Şablon olarak kaydet” son düzenlemeleri de alıyor; Sonuçlar panosu eski sonuçları gözden kaçırmıyor; “Ders çıkar” yalnızca sonucu hafızaya kaydedebilenlere görünüyor; yeni cihaz uyarısı yükseltmeden önceki oturumları da biliyor.',
      },
      {
        kind: 'improved',
        title: 'Bağımsız kod incelemesinden düzeltmeler',
        body: 'Tabloya aktarılan saatler artık yerel saat (önceden UTC yazılıyordu ve geri içe aktarınca kayıyordu); Türkçe Excel’in Windows-1254 kodlamalı CSV dosyaları doğru okunuyor. “Güncellendi” webhook’u asla “silindi”den sonra gelmiyor, kapanırken bekleyenler gönderiliyor. Marka denetimi “Acme’nin” gibi kesme işaretlerini tırnak sanmıyor. Webhook düzenlerken gizli anahtar kazara silinmiyor. Bütçe sınırı ay içinde değişirse yeni eşikler yeniden duyuruluyor. Aynı onay kararı tekrar gönderilince ekip yeniden rahatsız edilmiyor. Kendi sohbetinizdeki işin “Yeniden dene” düğmesi, işi başkası denemiş olsa da görünüyor.',
      },
      {
        kind: 'improved',
        title: 'Yükseltme provası yapıldı',
        body: 'Bu güncelleme veritabanınızı tek seferde on dört sürüm ileri taşıyor (4 → 18). Önceki sürümün koduyla hesaplar, marka, görseller, sohbetler, planlı ve onaydaki gönderiler, kampanya, tasarım ve webhook içeren bir deneme verisi kurup yükselttim: 30 ayrı ekranın verisi alan alan karşılaştırıldı, hiçbir şey kaybolmadı ya da değişmedi, eski şifreler ve oturumlar geçerli kaldı, eski onay bağlantıları çalışmaya devam etti; yükseltmeden önce yazılmış gönderi metinleri sürüm geçmişinde “İlk hâli” olarak görünüyor. Yükseltmeden hemen önce otomatik bir yedek alınıyor (Ayarlar › Veri ve yedekleme’de, adında “surum4” geçen dosya). O yedeğe dönerseniz yeniden yükseltilir; önceki sürüme dönmeniz gerekirse de eski kod yükseltilmiş veritabanını sorunsuz açıyor.',
      },
      {
        kind: 'improved',
        title: 'Otomatik testler',
        body: '“npm test” komutu eklendi: hesaplar, yetkiler, sohbetten üretim, iş denetimi, bütçe, bildirimler ve webhook’lar her değişiklikten sonra geçici bir deneme sunucusunda sınanıyor.',
      },
    ],
  },
];

export const LATEST_CHANGE_ID = CHANGELOG[0]?.id ?? '';
