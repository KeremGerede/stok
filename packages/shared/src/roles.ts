/**
 * Roller ve yetki matrisi. TEK KAYNAK.
 *
 * PLAN.md Bölüm 4'teki tablo burada koda dönüşüyor. Dokümanda kalsaydı
 * T47 testi neyi doğrulayacağını bilemezdi ve matris zamanla koddan
 * ayrı düşerdi.
 *
 * KRİTİK: bu matris SUNUCUDA zorlanır. Arayüzde butonu gizlemek yetki
 * kontrolü değildir; kullanıcı API'ye doğrudan istek atabilir.
 * (PLAN.md tehdit S6, S7)
 *
 * Rol kodları da sebep kodları gibi İngilizce (D-2.4): API cevaplarına
 * ve ileride entegrasyonlara gidiyorlar.
 */

export const ROLES = {
  ADMIN: { tr: 'Yönetici' },
  STAFF: { tr: 'Çalışan' },
} as const

export type Role = keyof typeof ROLES
export const ROLE_VALUES = Object.keys(ROLES) as Role[]

export function roleLabel(role: Role): string {
  return ROLES[role].tr
}

/**
 * Ekranda gösterilen rol adı. Yetkili çalışan bir rol değil (C mimarisi) ama
 * kişi kendini ve yönetici onu bu adla tanır; "Çalışan" yazmak, açılan
 * ekranları açıklamadan bırakırdı. Bayrak yalnız STAFF'ta anlamlı.
 */
export function roleLabelFor(role: Role, authorizedStaff: boolean): string {
  return role === 'STAFF' && authorizedStaff ? 'Yetkili çalışan' : roleLabel(role)
}

/**
 * Yetkiler. İsimlendirme: `<kaynak>:<eylem>`.
 * Yeni bir yetki eklendiğinde PERMISSIONS'a eklenmesi ZORUNLU, çünkü
 * matris `satisfies` ile tam kapsama zorlanıyor: eksik bırakırsan
 * typecheck patlar.
 */
export const PERMISSIONS = [
  'product:create',
  'product:update',
  'product:setThreshold',
  'product:archive',
  'product:read',
  'barcode:create',
  'movement:create',
  'movement:allowNegative',
  'movement:read:all',
  'movement:read:own',
  'stock:read',
  'price:read',
  'export:excel',
  'user:manage',
  'count:start',
  'count:approve',
  'supplier:read',
  'supplier:manage',
  // T257, ADR-010: işletmenin bütün stok verisini siler (geri alınamaz). Yalnız yönetici.
  'data:reset',
  // T226: depo açma, yeniden adlandırma, arşivleme. Yalnız yönetici.
  'depot:manage',
  // T127: hatalı stok hareketini ters hareketle geri alma. Yalnız yönetici.
  'movement:reverse',
  // T245: ürün değişiklik geçmişini okuma. Yalnız yönetici.
  'product:readHistory',
] as const

export type Permission = (typeof PERMISSIONS)[number]

type PermissionSet = Readonly<Record<Permission, boolean>>

const ADMIN_PERMISSIONS: PermissionSet = {
  'product:create': true,
  'product:update': true,
  'product:setThreshold': true,
  'product:archive': true,
  'product:read': true,
  'barcode:create': true,
  'movement:create': true,
  'movement:allowNegative': true,
  'movement:read:all': true,
  'movement:read:own': true,
  'stock:read': true,
  'price:read': true,
  'export:excel': true,
  'user:manage': true,
  'count:start': true,
  'count:approve': true,
  'supplier:read': true,
  'supplier:manage': true,
  'data:reset': true,
  'depot:manage': true,
  'movement:reverse': true,
  'product:readHistory': true,
}

const STAFF_PERMISSIONS: PermissionSet = {
  // Çalışan depoda ne yapıyorsa onu yapabilir: okutur, arar, görür.
  'movement:create': true,
  'product:read': true,
  'stock:read': true,
  'movement:read:own': true,
  'count:start': true,
  // Kritik eşiği rafın başındaki kişi biliyor (T244, PRD-25). Yalnız eşik:
  // `setProductThreshold` tek kolonu yazar, stok defterine ve fiyata
  // dokunmaz; yanlış eşik en fazla bir uyarıyı erken ya da geç yakar.
  // `product:update` verilseydi ad, birim ve fiyat da açılırdı.
  'product:setThreshold': true,

  // Yapamadıkları ve NEDEN yapamadıkları:
  'product:create': false, // yeni ürün tanımı admin işi, yanlış tanım stoğu bozar
  'product:update': false,
  'product:archive': false, // hareketi olan ürünü kaldırmak denetim izini bozar
  'barcode:create': false, // yanlış barkod eşlemesi sessiz stok hatası üretir
  'movement:allowNegative': false, // negatif stok bilinçli bir yönetim kararı
  'movement:read:all': false, // başkasının hareketini görmesi gerekmiyor
  'price:read': false, // alış fiyatı ve maliyet ticari bilgi
  'export:excel': false, // toplu veri dışarı çıkarma admin işi
  'user:manage': false,
  'count:approve': false, // sayımı yapan onaylayamaz, ayrı göz gerekir
  // Tedarikçi fiyatı alış fiyatı niteliğinde (INV-10, PRD-14). Çalışana
  // fiyatı gizlenmiş bir okuma da verilmedi: tedarikçi ekranı fiyatsız
  // anlamsız, alan alan gizlemek ise ikinci bir redaksiyon katmanı ve ikinci
  // bir sızıntı yolu olurdu.
  'supplier:read': false,
  'supplier:manage': false,
  'data:reset': false, // işletmenin bütün stok verisini geri alınamaz biçimde siler
  // Arşivlenen depo herkesin hareket formundan kalkar; yanlış depoyu arşivleyen
  // çalışan bütün ekibin mal kabulünü durdururdu.
  'depot:manage': false,
  // Geri alma başkasının kaydını da etkisizleştirir; kendi hatasını gizlemek
  // isteyen çalışan satışı geri alıp kasa açığı raporundan çıkarabilirdi.
  'movement:reverse': false,
  // Geçmiş kimin neyi ne zaman değiştirdiğini gösterir (kullanıcı kararı K1):
  // çalışan başka çalışanların ve yöneticinin işlemlerini izleyemesin.
  'product:readHistory': false,
}

/**
 * YETKİLİ ÇALIŞAN (C mimarisi; U1–U6 kullanıcı kararı 2026-12-14).
 *
 * Üçüncü bir ROL DEĞİL: rol STAFF kalır, `users.authorized_staff` bayrağı bu
 * sabit grubu seçer. Rol eklenseydi son yönetici koruması, `users_role_ck`,
 * belirteç ve her `role === 'STAFF'` dalı yeniden düşünülmek zorunda kalırdı.
 *
 * Her izin AÇIKÇA yazılı (`PermissionSet` tam kayıt): PERMISSIONS'a eklenen
 * yeni bir izin burada da karar ister, yoksa typecheck patlar. Gelecekteki
 * işletme güvenlik ayarları bu yolla varsayılan olarak kapalı kalır;
 * `roles.test.ts` açık listeyi ayrıca sabitliyor.
 *
 * Yetkili çalışan ADMIN SAYILMAZ: son yönetici koruması ve cron yalnız
 * `role = 'ADMIN'` satırına bakıyor.
 */
const AUTHORIZED_STAFF_PERMISSIONS: PermissionSet = {
  // Çalışanın bütün yetkileri (aynı gerekçelerle).
  'movement:create': true,
  'product:read': true,
  'stock:read': true,
  'movement:read:own': true,
  'count:start': true,
  'product:setThreshold': true,

  // Ek operasyon yetkileri.
  'product:create': true,
  'product:update': true,
  'product:archive': true,
  'barcode:create': true,
  'price:read': true,
  'export:excel': true,
  // U3: hareket geçmişi ve kullanıcı filtresi (ad, rol, aktiflik). Kullanıcı
  // yönetimi ayrı izin (`user:manage`) ve kapalı.
  'movement:read:all': true,
  // U5: görev ayrılığı kaybı kabul edildi. Geri alma ve sayım satırları
  // yapan kullanıcıyla yazılıyor; defter append-only, iz kalıyor.
  'movement:reverse': true,
  // U2: sayım düzeltmesi, Envanteri Güncelle, transfer ve depoya atama.
  'count:approve': true,
  'supplier:read': true,
  'supplier:manage': true,
  'depot:manage': true,
  // U1: ürün değişiklik geçmişi (DAT-35 K1'in yetkili çalışan için yerine geçer).
  'product:readHistory': true,
  // U4: negatif stok bilinçli bir yönetim kararı olarak kalıyor.
  'movement:allowNegative': false,
  // Kesin yasak: kullanıcı/yetki yönetimi (Sistem Sağlığı ve arka plan işleri
  // de bu izne bağlı, U6) ve geri alınamaz veri temizleme.
  'user:manage': false,
  'data:reset': false,
}

export const ROLE_PERMISSIONS = {
  ADMIN: ADMIN_PERMISSIONS,
  STAFF: STAFF_PERMISSIONS,
} as const satisfies Record<Role, PermissionSet>

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role][permission]
}

/**
 * Rol + yetkili çalışan bayrağıyla karar. Bayrak yalnız STAFF'ta anlamlı;
 * ADMIN'de yok sayılır (DB CHECK zaten ikisini birlikte izin vermiyor).
 * `authorizedStaff` yalnız sunucunun veritabanından okuduğu değerdir.
 */
export function canWith(role: Role, authorizedStaff: boolean, permission: Permission): boolean {
  if (role === 'STAFF' && authorizedStaff) return AUTHORIZED_STAFF_PERMISSIONS[permission]
  return can(role, permission)
}

/**
 * Yetkilerin yönetici diliyle adı (K2, S7). `Record<Permission, …>`: yeni bir
 * izin eklenip burada adı yazılmazsa derleme durur; onay penceresindeki liste
 * izin kümesinden türediği için, elle yazılmış bir metin gibi eskiyemez.
 */
export const PERMISSION_LABELS: Readonly<Record<Permission, string>> = {
  'product:create': 'Yeni ürün tanımlama ve dosyadan ürün aktarma',
  'product:update': 'Ürün bilgilerini düzenleme',
  'product:setThreshold': 'Kritik stok eşiğini ayarlama',
  'product:archive': 'Ürünü arşivleme',
  'product:read': 'Ürünleri görme',
  'barcode:create': 'Ürüne barkod ekleme',
  'movement:create': 'Stok girişi ve çıkışı kaydetme',
  'movement:allowNegative': 'Stoğu eksiye düşüren çıkış yapma',
  'movement:read:all': 'Bütün kullanıcıların hareketlerini görme',
  'movement:read:own': 'Kendi hareketlerini görme',
  'stock:read': 'Stok miktarlarını görme',
  'price:read': 'Alış ve satış fiyatlarını görme',
  'export:excel': "Excel'e aktarma",
  'user:manage': 'Kullanıcı yönetimi ve Sistem Sağlığı',
  'count:start': 'Sayım başlatma',
  'count:approve': 'Sayım düzeltmesi, Envanteri Güncelle, depo transferi ve depoya atama',
  'supplier:read': 'Tedarikçileri görme',
  'supplier:manage': 'Tedarikçileri yönetme',
  'data:reset': 'Veri temizleme',
  'depot:manage': 'Depo açma, adlandırma ve arşivleme',
  'movement:reverse': 'Hareketi geri alma',
  'product:readHistory': 'Ürün değişiklik geçmişini görme',
}

/**
 * Yetkili çalışan bayrağının çalışana EKLEDİĞİ yetkiler ve yönetici olmadan
 * kapalı kalanlar (K13 onay penceresi). İki liste de izin kümelerinden türer.
 */
export function authorizedStaffGrants(): { added: string[]; withheld: string[] } {
  return {
    added: PERMISSIONS.filter((p) => AUTHORIZED_STAFF_PERMISSIONS[p] && !STAFF_PERMISSIONS[p]).map(
      (p) => PERMISSION_LABELS[p],
    ),
    withheld: PERMISSIONS.filter((p) => !AUTHORIZED_STAFF_PERMISSIONS[p]).map((p) => PERMISSION_LABELS[p]),
  }
}

/** Yetkili çalışanın sahip olduğu tüm yetkiler. Testler için. */
export function authorizedStaffPermissions(): Permission[] {
  return PERMISSIONS.filter((p) => AUTHORIZED_STAFF_PERMISSIONS[p])
}

/** Bir rolün sahip olduğu tüm yetkiler. Testler ve hata ayıklama için. */
export function permissionsOf(role: Role): Permission[] {
  return PERMISSIONS.filter((p) => ROLE_PERMISSIONS[role][p])
}

export function rolesCheckConstraint(column = 'role'): string {
  return `${column} IN (${ROLE_VALUES.map((r) => `'${r}'`).join(', ')})`
}

/**
 * ============================================================================
 * KABA KUVVET SAYACI KAPSAMLARI (T51)
 *
 * `auth_attempts` tablosu tek bir sayaç deposu; hangi şeyin sayıldığını
 * bu kapsam belirler. Tek depo olması bilinçli: T32'deki PIN kilitlemesi
 * ikinci bir tablo ve ikinci bir mantık kurmasın.
 *
 * Değerler DB CHECK constraint'iyle senkron tutuluyor (schema-sync testi).
 * Yazım hatası (`login_email` gibi) sayacı sessizce devre dışı bırakırdı:
 * yeni bir kapsam adı = her zaman sıfırdan başlayan bir sayaç = koruma yok.
 * ============================================================================
 */
export const AUTH_ATTEMPT_SCOPES = {
  /** Hesap bazlı: aynı e-postaya parola denemesi. */
  LOGIN_EMAIL: { tr: 'Giriş (e-posta)' },
  /** Kaynak bazlı: tek bir adresten çok sayıda hesaba deneme. */
  LOGIN_IP: { tr: 'Giriş (adres)' },
  /** T32: paylaşılan telefonda PIN denemesi. */
  PIN: { tr: 'PIN' },
} as const

export type AuthAttemptScope = keyof typeof AUTH_ATTEMPT_SCOPES

export const AUTH_ATTEMPT_SCOPE_VALUES = Object.keys(
  AUTH_ATTEMPT_SCOPES,
) as AuthAttemptScope[]

export function authScopesCheckConstraint(column = 'scope'): string {
  return `${column} IN (${AUTH_ATTEMPT_SCOPE_VALUES.map((s) => `'${s}'`).join(', ')})`
}
