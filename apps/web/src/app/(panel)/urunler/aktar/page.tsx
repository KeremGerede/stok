import {
  IMPORT_APPEND_MAX_ROWS,
  IMPORT_FILE_BYTES_LIMIT,
  IMPORT_ROW_LIMIT,
  type LastInventoryFile,
  actorCan,
  getLastInventoryFile,
} from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { formatDateTime } from '@/lib/format'
import { currentActor } from '@/server/session'
import {
  appendInventoryRowsAction,
  beginInventoryAction,
  cancelInventoryAction,
  discardInventoryPreviewAction,
  inventoryReportAction,
  previewInventoryAction,
  processInventoryChunkAction,
  startInventoryAction,
} from '../../stok/envanter/actions'
import {
  appendImportRowsAction,
  beginImportAction,
  cancelImportAction,
  discardImportPreviewAction,
  importReportAction,
  previewImportAction,
  processImportChunkAction,
  startImportAction,
} from './actions'
import { type TransferKind, TransferScreen } from './transfer-screen'

/**
 * ============================================================================
 * PRD-26 Dilim 3 — DOSYADAN AKTAR (T23, T171, T219'un ekranları birleşti)
 *
 * İki işlem türü tek ekranda: Mal Kabul (ürün aktarımı temelinde) ve Envanteri
 * Güncelle (envanter aktarımı temelinde). Motorlar ayrı kaldı (iki aktarım türü,
 * aynı kayıt ve sihirbaz); birleşen yalnız ekran. `/stok/envanter` buraya
 * `?tur=envanter` ile yönleniyor.
 *
 * Yetki: menüden gizlemek yetki kontrolü değil; asıl kontrol core'da
 * (`import-runs.ts`, her eylemde). Burada yalnız kullanıcının yapamayacağı tür
 * gösterilmiyor; hiçbirini yapamayan stok tablosuna dönüyor.
 *
 * Sınırlar core'daki sabitlerden: ekranda yazan sayı ile reddedilen sayı ayrı
 * yazılsaydı biri unutulurdu.
 * ============================================================================
 */
export default async function TransferPage({ searchParams }: { searchParams: Promise<{ tur?: string }> }) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')
  const allowed: Record<TransferKind, boolean> = {
    'mal-kabul': actorCan(actor, 'product:create') && actorCan(actor, 'barcode:create'),
    envanter: actorCan(actor, 'count:approve'),
  }
  if (!allowed['mal-kabul'] && !allowed.envanter) redirect('/stok')

  const { tur } = await searchParams
  const initialKind: TransferKind | null = tur === 'mal-kabul' || tur === 'envanter' ? tur : null
  const lastFile = allowed.envanter ? await getLastInventoryFile(actor, { db: appDb() }) : null
  const limits = (
    <li>
      En fazla {IMPORT_ROW_LIMIT.toLocaleString('tr-TR')} satır ve{' '}
      {(IMPORT_FILE_BYTES_LIMIT / (1024 * 1024)).toLocaleString('tr-TR')} MB. İşlem parça parça ilerler; bitene
      kadar bu sekmeyi açık tutun. Yarıda kalırsa işlenen satırlar kalır, kalanlar işlenmez.
    </li>
  )
  const prices = (
    <li>
      <span className="font-medium">Alış Fiyatı</span> ve <span className="font-medium">Satış Fiyatı</span>{' '}
      sütunları mevcut ürünlerde <span className="font-medium">yalnız siz seçerseniz</span> güncellenir; önizlemede
      eski ve yeni fiyat görünür, ayrıca onay istenir. Yeni ürünler dosyadaki geçerli fiyatla açılır. Boş fiyat
      hücresi fiyatı değiştirmez; 0 fiyatı sıfıra indirir.
    </li>
  )

  return (
    <>
      {/* Tek başlık (S6): v2'de `h2` ve `h1` aynı metni alt alta yazıyordu. */}
      <div className="mb-4 flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-semibold">Dosyadan aktar</h1>
        <Link href="/stok" className="text-sm text-ink-2 underline">
          Stok tablosuna dön
        </Link>
      </div>
      <p className="mb-6 text-sm text-ink-2">
        Excel (.xlsx) veya CSV dosyası yükleyin. Dosya <span className="font-medium">önce okunur ve size gösterilir</span>
        {'; '}siz onaylamadan hiçbir ürün, depo, fiyat ya da stok kaydedilmez. Dosyada olmayan ürünlere ve sütunlara
        dokunulmaz; boş hücre mevcut değeri korur.
      </p>

      <TransferScreen
        allowed={allowed}
        initialKind={initialKind}
        receiptInfo={
          <section className="rounded-card border border-line bg-surface p-5 text-sm text-ink-2 shadow-card">
            <KeyRule>
              Mal Kabul, dosyadaki <span className="font-semibold">Gelen Miktar</span>&apos;ı mevcut stoğa{' '}
              <span className="font-semibold">EKLER</span>; stok dosyadaki miktara eşitlenmez.
            </KeyRule>
            <FileRules>
              <ul className="list-inside list-disc space-y-1">
                <li>
                  <span className="font-medium">Stok Kodu</span> zorunlu. Stok kodu sistemde varsa ürün{' '}
                  <span className="font-medium">güncellenir</span>, yoksa açılır; yeni ürün için{' '}
                  <span className="font-medium">Ürün Adı</span> gerekli. Barkod isteğe bağlı; barkodsuz ürün stok koduyla
                  tanınır. Malzeme Açıklaması ürün adına otomatik yazılmaz; ad bu sütundaysa eşleştirmede Ürün Adı seçin.
                </li>
                <li>
                  <span className="font-medium">Gelen Miktar</span> (ya da Kabul Miktarı, Giriş Miktarı) mevcut stoğa{' '}
                  <span className="font-medium">eklenir</span>. &quot;Miktar&quot;, &quot;Stok&quot;, &quot;Adet&quot; ve
                  Açılış Stoğu sütunları okunmaz. Depo Ambar sütunundan; dosyadaki yeni depolar onayda açılır. Ambar
                  boşsa: depo yoksa toplam stoğa, tek depo varsa o depoya; birden fazla depo varsa stok değişmez.
                </li>
                {prices}
                <li>
                  Fiyatlar Türkçe biçimde yazılabilir: 1.234,56. Binlik noktasını kuruşla birlikte yazın:
                  &quot;1.234&quot; hem 1234 hem 1,234 okunabildiği için hatalı sayılır.
                </li>
                {limits}
              </ul>
            </FileRules>
            <a href="/api/rapor/sablon" className="mt-3 inline-block underline">
              Örnek şablonu indir
            </a>
          </section>
        }
        inventoryInfo={
          <>
            <section className="rounded-card border border-line bg-surface p-5 text-sm text-ink-2 shadow-card">
              <KeyRule>
                Envanteri Güncelle, stoğu dosyadaki miktara <span className="font-semibold">EŞİTLER</span>: dosyadaki
                miktar, o deponun <span className="font-semibold">yeni toplam stoğudur</span>; mevcut stoğa eklenmez.
              </KeyRule>
              <FileRules>
                <ul className="list-inside list-disc space-y-1">
                  <li>
                    <span className="font-medium">Malzeme Kodu</span> zorunlu. Sistemde olmayan kod için ayrıca{' '}
                    <span className="font-medium">Ürün Adı</span> ve <span className="font-medium">Birim</span>{' '}
                    (Adet/AD, Kilogram/KG, Metre/MT, Litre/LT) gerekli; yeni ürün barkodsuz açılır. Malzeme
                    Açıklaması ürün adına otomatik yazılmaz; ad bu sütundaysa eşleştirmede Ürün Adı seçin.
                  </li>
                  <li>
                    <span className="font-medium">Envanter Miktarı</span> boşsa stok değişmez. Depo{' '}
                    <span className="font-medium">Ambar</span> sütunundan; dosyadaki yeni depolar onayda açılır. Ambar
                    boşsa: depo yoksa toplam stok, tek depo varsa o depo; birden fazla depo varsa stok değişmez.
                  </li>
                  {prices}
                  <li>Ortalama Değer ve Envanter Tutarı sütunları fiyat sayılmaz, okunmaz.</li>
                  {limits}
                </ul>
              </FileRules>
            </section>
            <LastFile file={lastFile} />
          </>
        }
        receiptActions={{
          start: startImportAction,
          append: appendImportRowsAction,
          preview: previewImportAction,
          begin: beginImportAction,
          chunk: processImportChunkAction,
          cancel: cancelImportAction,
          discard: discardImportPreviewAction,
          report: importReportAction,
        }}
        inventoryActions={{
          start: startInventoryAction,
          append: appendInventoryRowsAction,
          preview: previewInventoryAction,
          begin: beginInventoryAction,
          chunk: processInventoryChunkAction,
          cancel: cancelInventoryAction,
          discard: discardInventoryPreviewAction,
          report: inventoryReportAction,
        }}
        fileBytesLimit={IMPORT_FILE_BYTES_LIMIT}
        appendMaxRows={IMPORT_APPEND_MAX_ROWS}
      />
    </>
  )
}

/**
 * Türün stoğa etkisi (S6, kullanıcı kararı 2026-12-16): HER ZAMAN açık ve
 * belirgin. İki tür stoğu zıt anlamla değiştiriyor (EKLER / EŞİTLER); bu cümle
 * katlanan kuralların arasında kalsaydı yanlış türle stok ikiye katlanabilir ya
 * da sayım silinebilirdi.
 */
function KeyRule({ children }: { children: React.ReactNode }) {
  return <p className="rounded-control border-l-4 border-accent bg-surface-2 p-3 text-base text-ink">{children}</p>
}

/**
 * Ayrıntılı dosya kuralları (S6): yerel `<details>`; klavye ve ekran okuyucu
 * desteği tarayıcıdan, JavaScript gerekmiyor. Metin değişmedi, yalnız katlandı.
 * Uyarılar burada DEĞİL: dosyaya özel uyarılar önizlemede her zaman açık.
 */
function FileRules({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer py-2 font-medium text-ink">
        <span aria-hidden className="mr-1">
          ⓘ
        </span>
        Dosya kuralları: zorunlu sütunlar, depo, fiyat ve sınırlar
      </summary>
      <div className="pt-1">{children}</div>
    </details>
  )
}

/** Son envanter dosyası (T219, K3): yarım kalan aktarım "tamamlandı" görünmüyor. */
function LastFile({ file }: { file: LastInventoryFile | null }) {
  if (!file) {
    return <p className="text-sm text-ink-2">Henüz bir envanter dosyası uygulanmadı.</p>
  }
  const status =
    file.status === 'DONE'
      ? 'tamamlandı'
      : file.status === 'CANCELLED'
        ? 'iptal edildi; bazı satırlar işlenmemiş olabilir'
        : 'tamamlanmadı: yarıda kalmış ya da hâlâ işleniyor'
  return (
    <section
      aria-label="Son uygulanan envanter dosyası"
      className={`rounded-control border p-3 text-sm ${file.status === 'DONE' ? 'border-line bg-surface' : 'border-warn bg-warn-soft text-warn-soft-ink'}`}
    >
      Son uygulanan envanter dosyası: <span className="font-medium">{file.fileName}</span>,{' '}
      {formatDateTime(file.startedAt)} ({status})
    </section>
  )
}
