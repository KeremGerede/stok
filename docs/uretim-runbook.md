# Üretim runbook'u — Vercel + Supabase

Bu dosya deneme yanılmayla bulunacak şeyleri yazıyor. Yanlış rolle **bir
kez** bağlanmak tenant izolasyonunu kapatıyor ve kimse fark etmiyor; o
yüzden sıra ve gerekçeler burada.

Kaynak (tarihsel): `docs/archive/PLAN-2026-09.md` Bölüm 9 (dağıtım) ve "T42
ÜRETİME HAZIRLIK DENETİMİ". Bu dosyadaki "PLAN" göndermeleri o arşivi gösterir.

> **Üretime çıkmadan önce:** `TODOS.md` → T42'nin önkoşulları kapanmalı. Bu
> runbook'ta henüz yazılı olmayan bilinen eksikler:
> - Supabase'te `anon`/`authenticated` fonksiyon yetkileri ve pooler kullanıcı adı biçimi (T124)
> - Saat dilimi (T122)
> - Komutlar POSIX `VAR=… komut` söz dizimiyle yazılı; PowerShell'de
>   `$env:VAR="…"; pnpm …` (T143)

**İki yol var.** Aşağıdaki "L" bölümü kendi sunucumuzda Docker Compose (AWS
Lightsail staging, T144 / `OPS-12`; S1). §0–§7 Vercel + Supabase yolu. Barındırma
kararı `OPS-01` hâlâ Open; L bölümü yalnız **sentetik veriyle staging** için
doğrulandı, gerçek müşteri verisi için değil (önkoşullar T42, T129).

---

## L. Lightsail + Docker Compose (staging)

Dosyalar: `Dockerfile` (hedefler `runtime` ve `tools`), `compose.production.yml`,
`db/production/005-app-role.sh`, `.env.production.example`. Sunucuda dizin
`/opt/citech/stok`; Caddy/HTTPS ayrı iş (S4).

### L.0 Nasıl çalışıyor

| Servis | Ne | Ağ | Dışarı port |
|---|---|---|---|
| `db` | PostgreSQL 17.11 (alpine), volume `stok-prod_pgdata` | `internal` (internete çıkışı yok) | yok |
| `web` | `next start`, `node` kullanıcısı, yalnız üretim bağımlılıkları | `internal` + `citech-proxy` (takma ad `stok-web`) | yok; Caddy `stok-web:3000`'e gider |
| `tools` | migration, `db:init`, `tenant:create`; `up` ile başlamaz (profil) | `internal` | yok |

- **Roller:** `web` yalnız `stok_app` parolasını görür (`DATABASE_URL`). Sahip
  rolünün (`postgres`) parolası yalnız `tools`'a gider (`MIGRATION_DATABASE_URL`).
  Migration açılışta OTOMATİK KOŞMAZ: her açılışta RLS'i atlayan rolün parolası
  uygulamada olurdu, aynı anda açılan iki konteyner aynı migration'ı iki kez
  denerdi (§2'deki gerekçe).
- **`stok_app` parolası:** veri dizini boşken `005-app-role.sh` rolü
  `.env.production`'daki parolayla yaratır; ardından `01-roles.sql` yalnız
  yetkileri uygular (§1'in konteyner hali). Kurulum betiği yarıda kalırsa
  volume yarım kalır: o yeni ve boş volume'ü silip baştan kurmak gerekir.
- **Kapalı olanlar:** telefon tarayıcısı compose'da sabit `false` (T167,
  `ARC-14`); cron zamanlayıcısı kurulmadı (T112, L.4).
- **Saat dilimi:** konteynerler UTC. Ekran saatleri ve gün sınırları UTC'ye
  göre (T122, `DAT-16` Open); S1 doğrulamasında stok listesindeki saat UTC göründü.
- **Konteyner içi `trust`:** postgres imajı konteynerin İÇİNDEN (`127.0.0.1`,
  soket) parolasız girişe izin veriyor; ağdan gelen bağlantı `scram-sha-256`
  ister. `docker exec` yetkisi olan zaten sunucuda root'tur.

### L.1 Kaynak sınırları (4 GB / 2 vCPU, Dosya Sistemi ve Caddy ile ortak)

| Servis | Sınır | Gerekçe |
|---|---|---|
| `web` | `mem_limit: 1g`, `cpus: 1.5`, V8 yığını 640 MB | Ölçülen (S1, yerel konteyner): boşta 108 MiB, 400 `/giris` isteğinden sonra 126 MiB. Referans: 20.000 satırlık devirli aktarımda ölçüm sürecinin tepe belleği 417 MiB (T171, 2026-10-23; konteyner değil, core doğrudan). Yığın sınırı konteyner sınırının altında: aşılırsa açık "heap out of memory" hatası verir; konteyner sınırı aşılırsa çekirdek süreci iz bırakmadan öldürür |
| `db` | `mem_limit: 768m`, `cpus: 1.0` | Ölçülen: boşta 45 MiB. Varsayılan `shared_buffers` 128 MB ve en çok 10 uygulama bağlantısı (`DB_POOL_MAX` varsayılanı); ayar değiştirilmedi |
| `tools` | `mem_limit: 1g` | Yalnız bakım sırasında kısa süre çalışır |
| Loglar (üçü de) | `json-file`, `max-size: 10m`, `max-file: 3` | Docker'ın varsayılanı sınırsız büyür; servis başına en çok ~30 MB. Dosya Sistemi ve Caddy de aynı değerleri kullanıyor (S4.0). Eski kayıtlar dönünce silinir: uzun saklama gerekiyorsa logları ayrıca dışarı al |

Bütçe (tahmin, sunucuda ölçülmedi): Stok 1,75 GiB + Dosya Sistemi (S2) ~1,25 GiB +
Caddy ~0,1 GiB + işletim sistemi ~0,6 GiB ≈ 3,7 GiB. Sunucuda **2 GB swap** açılması
önerilir. 20.000 satırlık aktarımın konteyner sınırları içindeki belleği ve CPU
süresi ölçülmedi: ilk staging'de `docker stats` ile izlenir.

### L.2 İlk kurulum

Önkoşullar: Docker Engine + Compose v2, `git`, `openssl`; DNS ve Caddy (S4) bu
adımlar için gerekmiyor.

```bash
# 1) Ortak proxy ağı (sunucuda bir kez; Caddy de buna bağlanacak)
docker network create citech-proxy

# 2) Kaynak: dağıtılacak commit'i açıkça seç
git clone https://github.com/KeremGerede/stok.git /opt/citech/stok
cd /opt/citech/stok
git checkout <commit>

# 3) Gizli değerler
cp .env.production.example .env.production
chmod 600 .env.production
#    POSTGRES_PASSWORD ve STOK_APP_DB_PASSWORD: openssl rand -hex 32
#    AUTH_SECRET: openssl rand -base64 32 · APP_URL: https://<alan-adi>

# 4) Kısaltma (aşağıdaki bütün komutlar bununla)
alias stokc='docker compose -f compose.production.yml --env-file .env.production'

# 5) İmajlar
stokc --profile tools build

# 6) Veritabanı (boş volume'de rol ve eklentiler kendiliğinden kurulur)
stokc up -d db
stokc ps db                     # "healthy" olmalı

# 7) Migration (sahip rolüyle, tek seferlik konteynerde)
stokc run --rm tools pnpm --filter @stok/db run migrate

# 8) Rolü doğrula: üçü de f
stokc exec db psql -U postgres -d stok -Atc \
  "select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname='stok_app'"

# 9) Uygulama
stokc up -d web
stokc ps web                    # "healthy" olmalı (sağlık ucu veritabanına dokunur)

# 10) İlk işletme ve yönetici: ETKİLEŞİMLİ terminal gerekir (-it)
stokc run --rm -it tools pnpm --filter @stok/db run tenant:create
```

- **`tenant:create` ancak `-it` ile çalışır.** Girdi boru ile verilirse
  (`printf … |`) readline kapanıp `ERR_USE_AFTER_CLOSE` ile düşüyor (S1'de ölçüldü).
  Hedef `db:5432/stok (UZAK)` olarak görünür; bu beklenen davranış.
- **Sunucuda derleme yerine** (bellek dar ya da ağ kısıtlıysa): imajları başka
  makinede `linux/amd64` için derleyip taşı. `build` adımı atlanır; compose imaj
  varsa onu kullanır.

```bash
docker save stok-web:<etiket> stok-tools:<etiket> | gzip > stok-<etiket>.tar.gz
# sunucuda:
gunzip -c stok-<etiket>.tar.gz | docker load    # .env.production'da STOK_IMAGE_TAG=<etiket>
```

### L.3 Sürüm güncellemesi

- **Kaynak:** yalnız `main`'deki, üç CI işi yeşil bir commit (`OPS-13`): `development` → PR →
  `main` → CI → Lightsail. `<yeni-commit>` bu commit'tir.
- **Geri dönüş imajı:** yeni derleme mevcut etiketi ezecekse (ör. `local`) önce mevcut imajı
  ayrı etiketle: `docker tag stok-web:<mevcut> stok-web:rollback-<tarih>`.
- **Migration:** `git diff <eski>..<yeni> -- packages/db/migrations` boşsa migrate adımı ve
  `tools` derlemesi atlanabilir.
- **0016 (depo transferi, T223) geri dönüş sınırı:** migration yalnız ekleme yapıyor ve eski web
  imajı yeni şemayla açılıyor. Ama ilk transfer satırı (`TRANSFER_IN`/`TRANSFER_OUT`) yazıldıktan
  sonra 0016 öncesi web imajı panelde, hareketler ekranında ve hareket Excel'inde hata veriyor
  (izole ölçüm 2026-11-05: "Bu ekran yüklenemedi", Excel HTTP 500). Bu noktadan sonra web'i geri
  almak yerine ileri düzeltme yapılır. Migration geri alınmaz, transfer satırları silinmez (INV-2).
- **0017 (ürün fiyat geçmişi, T224):** yeni tablo ekliyor; mevcut tablolara yalnız iki tekil indeks
  (`products_tenant_id_uq`, `users_tenant_id_uq`) ekliyor, satırlara dokunmuyor, eski fiyatlar için
  satır üretmiyor. İndeks oluşturma kısa bir yazma kilidi alır; tablolar küçük. Eski web imajı tabloyu kullanmıyor; geri dönüşte
  o süredeki fiyat değişiklikleri geçmişe girmez. Eski imajın 0017 şemasıyla açıldığı ayrıca
  ölçülmedi (beklenen: açılır, çünkü kod yeni tabloya hiç dokunmuyor). Geçmiş satırları silinmez.
- **0018 (Excel'den fiyat aktarımı):** `import_runs`'a iki `DEFAULT false NOT NULL` bayrak ve iki
  NULL sütun, `product_price_changes`'e NULL `import_run_id`, kiracılı FK, kısmi indeks ve iki
  CHECK ekler. Satırlara dokunmaz; mevcut aktarımlar fiyat güncellemesiz sayılır. Canlıda
  uygulandı (2026-11-29); 2026-12-17 ön kontrolünde migration kaydının hash'i Git'teki LF kaynağıyla
  eşleşti.
- **0019 (tüm verileri temizleme, T257, ADR-010):** küme düzeyinde NOLOGIN `stok_reset` rolünü açar
  (`CREATE ROLE`: migration'ı çalıştıran rol superuser ya da CREATEROLE olmalı; Docker ve Lightsail'de
  `postgres`), `tenant_resets` tablosunu ekler, defter tetikleyicisine tek DELETE istisnası ve
  `tenant_reset_data` fonksiyonunu ekler. Mevcut satırlara dokunmaz. Eski web imajı fonksiyonu
  çağırmaz; geri dönüşte yalnız ekran kaybolur. **Canlıda temizlik geri alınamaz:** yedekten yalnız
  bütün veritabanı geri yüklenir, tek işletmenin verisi geri getirilemez; canlıda kullanmadan önce
  güncel yedek alınmalı.
- **0020 (depo arşivi):** `depots`'a NULL `archived_at` ekler; bütün depolar etkin kalır. Geri dönüş
  sınırı (ölçüldü, aşağıda): eski web imajı arşivi bilmez; arşivlenmiş depoyu hareket formunda
  seçtirir ve o depoya yazar. Defter bozulmaz, ama arşiv kuralı geri dönüş süresince uygulanmaz.
- **0021 (hareketi geri alma):** `movements_reason_ck`'yı `REVERSAL_IN`/`REVERSAL_OUT` ile yeniden
  kurar; tekil `movements_reverses_uq`, `movements_reversal_ck` ve `movements_reversal_guard`
  tetikleyicisini ekler. Satırlara dokunmaz. **Ön koşul:** `select count(*) from stock_movements
  where reverses_id is not null` 0 olmalı; değilse migration hata verir ve tek transaction olduğu
  için 0020–0025'in hiçbiri uygulanmaz. CHECK ve indeks tabloyu tarar ve kısa yazma kilidi alır.
  **Geri dönüş sınırı (ölçüldü):** ilk ters hareket yazıldıktan sonra 0021 öncesi web imajı panelde
  ve Geçmiş'te "Bu ekran yüklenemedi" gösterir, hareket Excel'i HTTP 500 döner (eski
  `reasonLabel` yeni sebebi tanımıyor). Bu noktadan sonra web geri alınmaz, ileri düzeltilir; ters
  hareketler silinmez (INV-2).
- **0022 (ürün değişiklik geçmişi):** boş `product_changes` tablosunu (RLS + FORCE, `stok_app`'te
  UPDATE/DELETE yok) ekler ve `tenant_reset_data`'yı bu tabloyu da temizleyecek biçimde yeniden
  tanımlar. Fonksiyondaki silme ifadeleri migration sırasında çalışmaz. Geri dönüşte eski imaj
  tabloyu kullanmaz; o süredeki ürün değişiklikleri geçmişe girmez.
- **0023 (transfer geri alma):** `guard_movement_reversal`'ı yeniden tanımlar ve ertelenmiş
  `movements_transfer_reversal_pair` tetikleyicisini ekler. Satır okumaz, yazmaz. Geri dönüş
  sınırı 0021 ile aynıdır (transfer geri alma da `REVERSAL_*` satırı yazar).
- **0024 (yetkili çalışan, T292, `SEC-17`):** `users`'a `authorized_staff boolean NOT NULL DEFAULT
  false` ve `users_authorized_staff_ck` kısıtını ekler. Sabit varsayılanlı sütun tabloyu yeniden
  yazmaz; her kullanıcı `false` ile başlar, hiçbir yetki değişmez. Geri dönüş: eski web imajı sütunu
  bilmez ve yetkili çalışanı düz çalışan sayar (yetki daralır, genişlemez); veri bozulmaz.
- **0025 (panel düzeni, `DAT-40`):** `users`'a NULL ve varsayılansız `dashboard_layout jsonb` ve
  `users_dashboard_layout_ck` kısıtını (NULL ya da en çok 2000 karakterlik nesne) ekler. Satırlara
  dokunmaz; herkes varsayılan panelle başlar. Geri dönüş: eski web imajı sütunu okumaz, panel
  varsayılan düzende açılır, kayıtlı düzenler yerinde kalır. Yerel denetim (S9, 2026-12-17): test
  veritabanının `pg_dump -Fc` dökümü boş bir veritabanına geri yüklendi; kısıt, RLS bayrakları,
  satır sayıları ve düzenler aynı geldi. Bu bir test veritabanı denetimidir; canlı geri yükleme
  tatbikatının (T129) yerini tutmaz.
- **Canlı (Lightsail, `OPS-14`), 2026-12-17:** 0020–0025 `51793e2` ile aşağıdaki sırayla
  uygulandı (kullanıcı raporu): ilk döküm web çalışırken alındı ve izole geri yükleme ile
  doğrulandı; yazma durduruldu; son döküm alındı ve yalnız SHA-256 ve `pg_restore --list` ile
  doğrulandı (geri yüklenmedi); migration 2,978 sn,
  26 kayıt, RLS 18/18, sayılar önce ve sonra aynı. Kayıt: `CURRENT_STATE.md` "Deploy".
- **Geri dönüş ölçümü (Aşama 0, 2026-12-17, yalnız yerel izole test veritabanı):** `94e0f3d`
  web'i 0019 şemasında, 0020–0025 uygulandıktan sonra ve yeni özelliklerin yazdığı veriyle
  sınandı; `16bffde` (development) ile 0020–0025 uygulandı.
  - Migration: 20 → 26 kayıt, 3,6 sn; kayıt sayıları, satır özetleri ve defter–projeksiyon
    tutarlılığı önce ve sonra aynı.
  - Eski web, yeni şemada ve yeni özellik verisi yokken: bütün ekranlar, hareket Excel'i, giriş
    hareketi ve çalışan girişi çalıştı. **Bu durumda web geri alınabilir.**
  - Ters hareket, transfer geri alma, depo arşivi, yetkili çalışan, panel düzeni ve ürün
    değişikliği yazıldıktan sonra: 0020, 0021 ve 0023 sınırları yukarıdaki gibi ölçüldü; 0022, 0024 ve
    0025 verisi eski ekranları bozmadı.
  - İleri dönüş: yeni web aynı veriyle (eski imajın arşivli depoya yazdığı hareket dahil) bütün
    ekranlarda çalıştı.
  - Migration öncesi `pg_dump -Fc` boş bir veritabanına geri yüklendi: migration kaydı, sayılar,
    satır özetleri ve RLS bayrakları 0019 durumuyla aynı; eski web (`stok_app`) çalıştı.
  - Sonuç: duman testinde hareket geri alma, transfer geri alma ve depo arşivleme yapılmaz. Duman
    testi geçene kadar kullanıcılar bu üç işlemi kullanmamalı. Web'i geri almadan önce aşağıdaki
    "Web'i geri alma kriterleri" uygulanır. Bu bir test veritabanı ölçümüdür; canlı geri yükleme
    tatbikatının (T129) yerini tutmaz.

Sıra 2026-12-17 Lightsail dağıtımında böyle uygulandı. Lightsail'de Docker `sudo` ister:
`alias stokc='sudo docker compose -f compose.production.yml --env-file .env.production'`.
`<eski>` çalışan etiket, `<yeni>` kısa commit.

```bash
cd /opt/citech/stok
# 1) Geri dönüş etiketi: çalışan imajlar yerinde kalır
sudo docker tag stok-web:<eski>   stok-web:rollback-<tarih>-<eski>
sudo docker tag stok-tools:<eski> stok-tools:rollback-<tarih>-<eski>
# 2) Kaynak
git fetch origin && git checkout --detach <yeni-commit>
# 3) Derleme: etiket yalnız bu komuta verilir, .env.production değişmez. Araya giren bir
#    `up` yeni web'i migration'sız eski şemayla açamaz.
sudo env STOK_IMAGE_TAG=<yeni> docker compose -f compose.production.yml --env-file .env.production --profile tools build web tools
# 4) Yazma durur, sonra yedek (S6 zamanlanmış yedeği kurulana kadar elle; dizin repo dışında,
#    /opt/citech/backups, 700 root:root). Döküm SHA-256 ve `pg_restore --list` ile doğrulanır.
stokc stop web
sudo sh -c "docker compose -f /opt/citech/stok/compose.production.yml --env-file /opt/citech/stok/.env.production exec -T db pg_dump -U postgres -d stok -Fc > /opt/citech/backups/stok-$(date -u +%Y%m%d-%H%M%SZ)-pre-<migration>.dump"
# 5) Migration: etiket verilmezse eski tools imajı çalışır ve yeni migration'ları içermez
sudo env STOK_IMAGE_TAG=<yeni> docker compose -f compose.production.yml --env-file .env.production --profile tools run --rm tools pnpm --filter @stok/db run migrate
# 6) Etiketi kalıcı yap (önce dosyanın yedeği), yalnız web'i aç
sudo sed -i.bak-<tarih>-<eski> 's/^STOK_IMAGE_TAG=.*/STOK_IMAGE_TAG=<yeni>/' .env.production
stokc up -d --no-deps web
```

- §2'deki geriye uyumluluk kuralı geçerli: migration'lar yalnız ekleme yapar; eski
  `web` imajı yeni şemayla çalışabilmeli. İstisna: yeni özelliğin yazdığı ilk satırdan sonra eski
  imaj bozulabilir (0016, 0020, 0021/0023). Bu yüzden web aşağıdaki kriterlerle geri alınır.
- **Web'i geri alma kriterleri (0020–0025 sonrası `94e0f3d` ya da daha eski imaja dönüş):**
  Sorgular salt okunur oturumla, `STOK_IMAGE_TAG` değiştirilmeden hemen önce çalışır. İki koşul
  zorunludur:
  - **Yazma trafiği önce durur.** Sorgu ile imaj değişimi arasında yazılan bir ters hareket ya da
    depo arşivi kriteri geçersiz kılar. Bu kurulumda veritabanına yazan tek servis `web`
    (web arayüzü, `/api` uçları ve `/api/cron` aynı süreçte; ayrı mobil API yok, `/api/v1`
    altında yalnız sağlık ucu var; cron kurulmadı, T112). Bu yüzden önce
    `stokc stop web` çalışır; kriterler bundan sonra okunur. Web, yeni ya da eski imajla
    `stokc up -d web` ile açılır.
  - **Sorgu bütün işletmeleri görür.** `stok_app` RLS'e tabidir: kiracı bağlamı olmadan 0 satır
    görür ve K1/K2 yanlış biçimde 0 çıkar. Sorgular sahip rolüyle (`postgres`, RLS'i atlar) çalışır.
    Önce K0 doğrulanır.

  ```bash
  stokc stop web
  RO="stokc exec -T -e PGOPTIONS=-cdefault_transaction_read_only=on db psql -X -U postgres -d stok -v ON_ERROR_STOP=1"
  # K0 — oturum: postgres, rolsuper ya da rolbypassrls 't', read_only 'on' olmalı
  $RO -Atc "select current_user, rolsuper, rolbypassrls, current_setting('default_transaction_read_only') from pg_roles where rolname = current_user"
  # K0 — bütün işletmeler görünüyor: hareket satırı ve hareketi olan işletme sayısı 0'dan büyük olmalı
  $RO -Atc "select count(*), count(distinct tenant_id) from stock_movements"
  # K1 — ters hareket (0021/0023): 0 olmalı
  $RO -Atc "select count(*) from stock_movements where reason in ('REVERSAL_IN','REVERSAL_OUT')"
  # K2 — arşivlenmiş depo (0020): 0 olmalı
  $RO -Atc "select count(*) from depots where archived_at is not null"
  ```

  - **K1 = 0 ve K2 = 0:** web geri alınabilir (Aşama 0'da ölçülen durum).
  - **K1 > 0:** web geri alınmaz. Eski imajda panel ve Geçmiş "Bu ekran yüklenemedi" gösterir,
    hareket Excel'i HTTP 500 döner. Çözüm ileri düzeltmedir. Ters hareketler silinmez (INV-2).
  - **K2 > 0:** web varsayılan olarak geri alınmaz. Eski imaj arşivlenmiş depoyu hareket formunda
    seçtirir ve o depoya yazar; defter bozulmaz, ama "arşivli depoda stok yok" kuralı bozulabilir.
    Geri dönüş yine gerekirse bu ayrı bir karar ister: kullanıcılara arşivli depoların adları
    bildirilir ve yeni sürüme dönünce K3 çalışır.
  - **K3 — yeni sürüme dönünce (K2 > 0 iken geri dönüldüyse):** 0 satır olmalı.

    ```bash
    $RO -Atc "select d.tenant_id, d.name, count(m.id), sum(m.delta) from depots d join stock_movements m on m.depot_id = d.id and m.created_at > d.archived_at where d.archived_at is not null group by 1, 2"
    ```

    Satır çıkarsa o depolar arşivliyken hareket almıştır. Kayıtlar silinmez. Önerilen düzeltme:
    yeni sürümde depoyu arşivden geri al (`restoreDepot`), stoğu transferle taşı, sonra yeniden
    arşivle. Bu düzeltme yolu Aşama 0'da ölçülmedi. Sorgular Aşama 0 test veritabanında salt
    okunur sınandı: K0 `postgres|t|t|on`, 2 işletme; K1 = 3, K2 = 1, K3 = 1 satır (eski imajın
    arşivli depoya yazdığı hareket). Aynı veritabanında `stok_app` rolüyle K1 = 0 ve K2 = 0 çıktı:
    yanlış rolle çalışan kriter geri dönüşü yanlışlıkla güvenli gösterir.
- **Web'i geri alma:** web durdurulmuş ve K0–K2 uygunsa `.env.production`'da `STOK_IMAGE_TAG`'ı
  önceki etikete çevir (6. adımdaki `.bak-<tarih>-<eski>` kopyası: `sudo cp -p`), `stokc up -d --no-deps web`. Kriter uygun değilse yeni imajla `stokc up -d web`
  açılır ve sorun ileri düzeltilir. Şema geri alınmaz (§7).
- `db/init` değişirse (nadir): `stokc run --rm tools pnpm --filter @stok/db run init`
  (idempotent).
- **Elle alınan döküm, geri yüklenmeden doğrulanmış yedek sayılmaz.** 2026-12-17'nin ilk dökümü
  (`…-162217Z-…`) ağsız, tek kullanımlık PostgreSQL 17.11 konteynerine geri yüklendi; sayılar, RLS
  ve son migration hash'i aynı geldi (kullanıcı raporu). Web durduktan sonra alınan son döküm
  (`…-164942Z-…-son`) yalnız SHA-256 ve `pg_restore --list` ile doğrulandı; geri yüklenmedi. Her dağıtımda yeniden yapılır. Harici izleme ve zamanlanmış
  yedeğin kalanı T129'da açık.

### L.4 Henüz yok (sonraki işler)

- Caddy ve HTTPS (S4): yapılandırma bu repoda değil, ortak `citech-infra` dizininde
  (`proxy/`, sunucuda `/opt/citech/proxy`; kurulum, doğrulama ve geri alma onun
  README'sinde). S4.1'de yerelde hazırlandı ve doğrulandı; sunucuya kurulmadı. Stok
  açısından sözleşme:
  - Caddy `citech-proxy` ağı üzerinden `stok-web:3000`'e gider. Servis adı `web`
    kullanılmaz: ortak ağda başka projenin `web` servisi olursa `web` başka konteynere
    çözülür (S4.1'de ölçüldü: Caddy'den `web` Dosya'ya çözüldü).
  - Dışarıdan yalnız Caddy'nin 80/443'ü. `web`'in portu hiçbir zaman yayınlanmaz.
  - X-Forwarded-For: Caddy'de `trusted_proxies` yok; Caddy sahte başlığı gerçek bağlantı
    adresiyle eziyor, giriş sayacı (`giris/page.tsx`) gerçek adresi görüyor. S4.1'de
    ölçüldü: sahte `203.0.113.77` ile hatalı girişte `auth_attempts` LOGIN_IP gerçek
    adresi gösterdi; `trusted_proxies` eklenince sahte adresi gösterdi (koruma kaldırılınca
    kırmızı). Sunucuda yeniden doğrulanmalı: dış istemcinin gerçek IP'si görünmeli.
  - Gövde: Caddy 8 MiB, uygulamanın Server Action sınırı 4 MiB (`MAX_UPLOAD_BYTES`).
  - Caddy arkasında gerçek tarayıcıyla giriş, ürün ve alış/satış çalıştı; protokol `h2`,
    çerezler `Secure` (`APP_URL=https://stok.citech.com.tr`).
- Cron (T112): saatlik `POST /api/cron`, `CRON_SECRET` ile (§5'teki `curl` örneği),
  Caddy kurulduktan sonra host crontab'ından.
- Zamanlanmış ve sunucu dışına kopyalanan yedek ve geri yükleme tatbikatı (S6, T129).
- Harici uptime izleme (T129).

---

## 0. Önce bilinmesi gerekenler

| Şey | Değer | Neden |
|---|---|---|
| Node | `.nvmrc` → 22 | CI de 22; geliştirme makinesi 24'te olabilir |
| Paket yöneticisi | pnpm 11 (`packageManager` alanı) | corepack otomatik seçer |
| Vercel Root Directory | `apps/web` | Next uygulaması orada, `vercel.json` da |
| Cron planı | **Vercel Pro gerekiyor** | Hobby günde bir cron veriyor; bkz. Bölüm 5 |

---

## 1. Supabase: `stok_app` rolü (İLK ADIM, migration'dan ÖNCE)

`db/init/01-roles.sql` yalnızca yerel Docker konteynerinin ilk açılışında
ve test veritabanı kurulurken çalışıyor. **Supabase'de otomatik koşan
hiçbir şey yok.**

Neden önemli: uygulama `postgres` rolüyle bağlanırsa o rol tabloların
SAHİBİ olur ve kendi tablolarında RLS'i atlar. Tek kiracıyla test ederken
bu asla fark edilmez; ikinci müşteri geldiğinde A müşterisi B'nin verisini
görür (D5, `docs/ADR/002`).

**Sıra önemli.** `01-roles.sql` rolü `IF NOT EXISTS` ile koruyor ve yerel
geliştirme şifresiyle (`stok_app_dev`) yaratıyor. Rolü önce KENDİN güçlü
bir şifreyle yarat ki script onu atlasın ve yalnızca yetkileri uygulasın:

```sql
-- Supabase SQL Editor'de, postgres rolüyle:
CREATE ROLE stok_app LOGIN PASSWORD '<openssl rand -base64 24 çıktısı>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
```

Sonra yetkileri uygula (uzak veritabanına karşı, sahip bağlantısıyla):

```bash
MIGRATION_DATABASE_URL="postgresql://postgres:...@...supabase.co:5432/postgres" \
  pnpm --filter @stok/db run init
```

Bu komut `00-extensions.sql` ve `01-roles.sql` dosyalarını uyguluyor;
üçü de idempotent, tekrar koşturmak güvenli.

**Doğrula** — rol gerçekten kısıtlı mı:

```sql
SELECT rolsuper, rolbypassrls, rolcreatedb FROM pg_roles WHERE rolname = 'stok_app';
-- üçü de false olmalı
```

---

## 2. Migration

**Vercel build adımında ÇALIŞTIRMA.** İki sebep: build'in veritabanına
erişimi olmayabilir, ve eşzamanlı iki build aynı migration'ı iki kez
dener.

Kendi makinenden, web deploy'undan **önce**:

```bash
MIGRATION_DATABASE_URL="postgresql://postgres:...@...supabase.co:5432/postgres" \
  pnpm --filter @stok/db run migrate
```

Bağlantı **5432** (doğrudan), 6543 değil: pooler transaction modunda DDL
sorunlu.

PLAN Bölüm 9'daki sıra: **1.** DB migration (sadece additive) → **2.** web
deploy → **3.** mobil sürüm.

### Geriye uyumluluk kuralı

Deploy anında eski ve yeni kod **aynı anda** çalışıyor. Kolon silme, tip
değiştirme ve `NOT NULL` ekleme ayrı sürümde ve iki aşamada.

Bu bir tercih değil zorunluluk: drizzle-kit `down` migration üretmiyor,
yani şema geri alınamıyor (Bölüm 6).

> `0009_price_ledger.sql` bu kuralı çiğniyor (`RENAME COLUMN`). İlk
> deploy'da zararsız — boş veritabanına hepsi birden koşuyor — ama kuralın
> çiğnenebildiğini gösteriyor ve bunu yakalayan otomatik bir kontrol yok.

### İlk işletme ve yöneticisi (T162)

Migration'daki aynı `MIGRATION_DATABASE_URL` tanımlıyken, kendi makinenden:

```bash
pnpm tenant:create
```

Yazmadan önce hedefi (`host:port/veritabanı`, YEREL/UZAK) ve mevcut işletme
sayısını gösterir; **hedefi kontrol et**, "evet" yazılmadan hiçbir şey yazılmaz.
Parola üretilir ve yalnız bir kez gösterilir; yöneticiye güvenli bir yoldan ilet,
ilk girişten sonra Ayarlar → Parola'dan değiştirsin. Başka işletmede kayıtlı bir
e-posta reddedilir (geçici kural, `SEC-14`).

`pnpm seed` / `pnpm demo --seed` uzak hedefte hiçbir bayrakla çalışmaz (T125);
üretime örnek veri yüklemenin yolu yok, olmamalı.

---

## 3. Vercel ortam değişkenleri

| Değişken | Zorunlu | Not |
|---|---|---|
| `DATABASE_URL` | evet | `stok_app` rolü, **port 6543** (transaction pooler) |
| `AUTH_SECRET` | evet | en az 32 karakter; üretme komutu `.env.example`'da. `.env.example` ve CI'daki örnek değerlerle açılmaz (T133) |
| `APP_URL` | evet | `https://` ile; çerez `Secure` bayrağı buradan türüyor |
| `CRON_SECRET` | evet | en az 32 karakter; adı TAM böyle olmalı (Bölüm 5) |
| `SMTP_URL` | rapor için | yoksa tur çalışır, e-posta gönderim anında hata verir |
| `REPORT_FROM_EMAIL` | rapor için | |
| `DB_POOL_MAX` | önerilir | `1`–`3`. Varsayılan 10 ve her fonksiyon örneği kendi havuzunu açıyor |
| `DB_IDLE_TIMEOUT` | önerilir | saniye, örn. `20`. Varsayılan 0 = hiç kapatma |
| `MIGRATION_DATABASE_URL` | **HAYIR** | **Vercel'e KOYMA.** O rol RLS'i atlıyor; runtime'da bulunması, uygulama kodunun yanlışlıkla sahip rolüne bağlanabilmesi demek |

`DATABASE_URL` neden 6543: pgbouncer transaction modu. Sürücü zaten
`prepare: false` ile açılıyor (PLAN D-1.4).

Eksik `DATABASE_URL` ya da eksik / örnek `AUTH_SECRET` ile deploy **açılışta** patlıyor
ve ne eksik olduğunu Vercel loglarına yazıyor (T116). Sessizce ilk giriş
denemesine ertelenmiyor.

---

## 4. Vercel proje ayarları

- **Root Directory:** `apps/web`
- **Framework Preset:** Next.js
- Build ve install komutlarına dokunma: pnpm workspace'i Vercel kendi
  algılıyor.
- `apps/web/vercel.json` cron girdisini ve `maxDuration`'ı taşıyor; panodan
  ayrıca cron tanımlama.

---

## 5. Cron (T112)

`vercel.json` `/api/cron` yolunu **saatlik** çağırıyor.

- **Vercel GET atıyor** ve metot seçilemiyor; uç bu yüzden hem `GET` hem
  `POST` kabul ediyor (T115).
- **`CRON_SECRET` adı tam böyle olmalı:** Vercel bu adda bir değişken
  varsa isteğe `Authorization: Bearer <değer>` başlığını **kendisi**
  ekliyor. Uçtaki doğrulama olduğu gibi çalışıyor.
- **Saatlik, çünkü** `HEALTH_ALARM` dedupe anahtarı saat içeriyor. Günlük
  bir zamanlayıcıda alarm sınıfı ölü doğar: sabah bakılır, gün içinde bir
  daha bakılmaz.
- **Hobby planı yetmiyor** (günde bir cron). Seçenekler: Vercel Pro, ya da
  Vercel Cron'u kullanmayıp harici bir zamanlayıcı:

```bash
# systemd timer ya da crontab, saat başı:
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" \
  https://<alan-adi>/api/cron
```

Elle tetiklerken `POST` kullan: tur yan etkili ve doğru metot o.

---

## 6. Deploy sonrası ilk 5 dakika

PLAN Bölüm 9'daki liste, çalıştırılabilir hali:

1. **Sağlık** — `curl -i https://<alan-adi>/api/v1/health` → `200` ve
   `{"status":"ok"}`. `503` gelirse uygulama ayakta ama veritabanına
   ulaşamıyor: önce `DATABASE_URL`, sonra Supabase bağlantı sınırı.
2. **Bir test hareketi** — panelden giriş yap, `/hareket` ekranından bir
   giriş yaz, `/hareketler`de defterde gör, `/stok`ta projeksiyonun
   değiştiğini doğrula. Üçü birden olmalı: yalnızca defter yazıldıysa
   trigger çalışmıyor demektir.
3. **Excel export** — `/raporlar`dan indir, aç, **Türkçe karakterlere bak**
   (ş, ğ, İ, ı). Bozulma burada görünür (G2).
4. **Mobil okutma** — *henüz yapılamıyor*, mobil yazılmadı (Faz 5).
5. **Hata oranı** — Vercel panelinde fonksiyon hata grafiği düz mü.

Ek: `CRON_SECRET` kuruluysa bir sonraki saat başını bekleyip
`/saglik` kartında kuyruğun işlendiğini gör. Gün sonu raporunun
gelmemesi hiçbir yerde alarm üretmiyor (G4), tek kontrol bu.

---

## 7. Geri alma

### Web — çalışıyor

Vercel panelinde önceki deployment → **Promote to Production**. Saniyeler
içinde, ek bir hazırlık gerekmiyor.

### Veritabanı — YOK

drizzle-kit `down` migration üretmiyor. Şemayı geri almanın desteklenen
bir yolu yok.

Pratik sonucu: **migration'lar ileri uyumlu olmak zorunda.** Web'i geri
alınca şema ileride kalıyor ve eski kodun onunla çalışabilmesi gerekiyor.
Additive kuralı (Bölüm 2) bunu garanti eden tek şey.

Gerçekten geri alınması gereken bir şema değişikliği olursa: **ileri
giden** yeni bir migration yaz (eklediğini geri ekleyen), aşağı inen
değil.

### Yedek

Supabase otomatik yedek alıyor; plan seviyesine göre saklama süresi
değişiyor. **Geri yükleme tatbikatı yapılmadı** — ilk gerçek müşteriden
önce bir kez denenmeli, yoksa yedeğin çalıştığı yalnızca varsayım.
