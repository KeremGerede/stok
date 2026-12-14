# ADR-011: Yetkili çalışan: rol değil, istek başına okunan bayrak ve sabit izin grubu

- **Tarih:** 2026-12-14
- **Durum:** Kabul edildi
- **İlgili:** DECISIONS SEC-17, SEC-18 · TODOS T292 (geliştirme), T285 (kuyruk işi), T284 (rol
  gecikmesi), T291 · `docs/SECURITY_MODEL.md` S6, S7 · migration 0024 · ADR-002 (RLS)

## Bağlam

İki rol vardı: ADMIN (her şey) ve STAFF (hareket, okuma, sayım başlatma, kritik eşik). İşletmeler
ürün açan, fiyat gören, tedarikçi ve depo yöneten, sayım onaylayan ama kullanıcı ve veri yönetmeyen
bir ara kişi istiyor. Bu kişiyi ADMIN yapmak kullanıcı yönetimini, veri temizlemeyi ve son yönetici
korumasını açıyordu.

Kısıtlar:
- Yetki kaldırıldığında bir sonraki istekte etkili olmalı. Erişim belirteci 15 dk ve yalnız imzadan
  doğrulanıyor (S5); rol değişikliği bu yüzden 15 dk gecikiyor (T284).
- Kod tabanında rolü doğrudan okuyan yollar var: `users_role_ck`, son yönetici sorgusu
  (`role = 'ADMIN'`), veri temizleme kapısı (`tenant-reset.ts`), `cron_tenants()`, belirteç.
- Gelecekte eklenecek izinler (ör. işletme güvenlik ayarları) ara kişiye kendiliğinden açılmamalı.

## Karar

- **Rol STAFF kalır.** `users.authorized_staff boolean NOT NULL DEFAULT false` sütunu ek izinleri
  seçer. CHECK `users_authorized_staff_ck`: `role = 'STAFF' OR authorized_staff = false`.
- **Sabit izin grubu:** `AUTHORIZED_STAFF_PERMISSIONS` (`packages/shared/src/roles.ts`) her izni açıkça
  true ya da false yazan tam kayıt (`PermissionSet`). Yeni izin eklenince typecheck bu grupta da karar
  ister; varsayılan açılma yok. İçerik U1–U6 kararlarıdır (DECISIONS SEC-17).
- **Tek karar noktası:** `canWith(role, authorizedStaff, permission)`; `requirePermission`,
  `actorCan` ve `canSeePrices` aktörün tamamını alır. Bayrak ADMIN'de yok sayılır.
- **Bayrak belirteçte yok.** Her istekte veritabanından okunur: `readUserAuthorization` (`withTenant`,
  FORCE RLS altında; başka kiracının kullanıcısı `null`). Web `resolveSession` içinde istek başına bir
  kez `withCurrentAuthorization` çağırır; yalnız STAFF için okur. Okuma başarısızsa bayrak false olur
  ve hata loglanır.
- **Bayrak yalnız aktif STAFF satırında açılır.** Yöneticiye yükseltmede servis bayrağı false yazar.
- **Kuyruk işi (T285) aynı okumayı kullanır:** iş çalışırken isteyenin güncel rolü, aktifliği ve
  bayrağı okunur; iş kaydındaki rol yok sayılır, ADMIN varsayılanı kaldırıldı.

## Elenen yollar

- **Üçüncü rol (`AUTHORIZED_STAFF`).** `users_role_ck`, rol listesi, son yönetici sorgusu, veri
  temizleme kapısı, `cron_tenants()`, belirteç ve her `role === 'STAFF'` dalı yeniden düşünülmek
  zorundaydı. Rol belirteçte taşındığı için yetki kaldırma 15 dk gecikirdi (T284). Unutulan bir dal
  ara kişiyi sessizce çalışan ya da yönetici gibi işlerdi.
- **Kullanıcı başına düzenlenebilir izin tablosu.** Her işletmede farklı izin kombinasyonu üretir;
  test matrisi ve destek yükü büyür. Kullanıcı sabit bir grup istedi. Gerektiğinde bu karar yerine
  yeni bir ADR ile geçilir.
- **Bayrağı belirtece yazmak.** İstek başına sorguyu kaldırırdı ama kaldırılan yetki belirteç ömrü
  kadar (15 dk) geçerli kalırdı.
- **Okuma hatasında bayrağı true saymak ya da isteği 500 ile durdurmak.** İlki doğrulanamayan yetkiyi
  açar; ikincisi her sayfayı çökertir. Seçilen yol yetkiyi daraltır.

## Sonuçlar

- STAFF için istek başına bir birincil anahtar okuması (`resolveSession` `cache()`'li). ADMIN için
  sorgu yok.
- Yetki kaldırma bir sonraki istekte etkili. Rol değişikliği ve pasifleştirme T284'teki 15 dk
  gecikmeyle kalır; bayrak aktif olmayan ya da artık STAFF olmayan satırda zaten açılmaz.
- Yetkili çalışan ADMIN sayılmaz: son yönetici koruması, veri temizleme ve cron yalnız `role = 'ADMIN'`
  satırına bakar.
- U5 ile görev ayrılığı kaybı kabul edildi: yetkili çalışan başkasının hareketini geri alabilir ve
  sayım onaylayabilir. İz defterde kalır (`user_id`, append-only).
- Geri dönüş sınırı: migration 0024'ten önceki web sürümü sütunu bilmez ve yetkili çalışanı düz
  çalışan sayar (yetki daralır). Veri bozulmaz.
- Paylaşılan FORBIDDEN metni yöneticiye yönlendirir; hangi iznin eksik olduğu söylenmez.

## Nasıl doğrulanıyor

- `packages/core/src/authorized-staff.test.ts` (gerçek PostgreSQL): U1–U6 açık listesi; CHECK reddi;
  bayrağın verilmesi ve kaldırılması bir sonraki okumada etkili; pasif kullanıcı ve başka kiracı;
  istemci bayrağının yok sayılması; yönetici yükseltmesinde sıfırlama; son yönetici; U3, U4, U5;
  veri temizleme reddi; T285 işleyicisi (isteyen yok, bulunamıyor, başka kiracı, pasif, yetkisi
  kalkmış, fiyat sütunları).
- `apps/web/src/server/authorized-staff-session.test.ts`, `apps/web/src/components/nav-items.test.ts`,
  `apps/web/e2e/yetkili-calisan.spec.ts` (6 senaryo: ekleme, menü, ürün ve fiyat, 375 px Menü, form
  açıkken yetki kaldırma, yeniden verme).
- `dogrula` (2026-12-14): istek başına okuma, okuma hatasında false dönüşü ve menü süzgeci dahil
  korumalar kaldırılınca testler kırmızı (13/13); dosyalar geri kondu.
