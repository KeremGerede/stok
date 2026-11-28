'use client'

import type { ImportRunPreview, InventoryRunPreview } from '@stok/core'
import { type ReactNode, useState } from 'react'
import { type InventoryBegin, InventoryWizard } from '../../stok/envanter/inventory-wizard'
import { type ImportActions, ImportWizard, type ProductBegin } from './wizard'

/**
 * ============================================================================
 * PRD-26 Dilim 3 — DOSYADAN AKTAR: İKİ İŞLEM TÜRÜ, TEK EKRAN
 *
 * VARSAYILAN TÜR YOK. İki tür stoğu zıt anlamla değiştiriyor: Mal Kabul dosyadaki
 * miktarı mevcut stoğa EKLİYOR, Envanteri Güncelle stoğu dosyadaki miktara
 * EŞİTLİYOR. Önceden seçili bir tür, yanlış dosyayla stoğu ikiye katlamanın ya da
 * sayımı silmenin tek tıklık yolu olurdu; kullanıcı türü bilerek seçiyor. Yalnız
 * bağlantı türü açıkça taşıyorsa (`?tur=`, ör. eski `/stok/envanter` adresi)
 * seçili geliyor: o da kullanıcının seçimi.
 *
 * DOSYA YÜKLENİNCE TÜR KİLİTLİ. Aktarım kaydı türüyle açılıyor (`import_runs.kind`);
 * tür sonradan değişseydi önizleme ve onay başka türün eylemleriyle yapılırdı.
 * Başka bir tür için sayfa yeniden açılıyor.
 *
 * Yetki yine core'da: Mal Kabul `product:create` + `barcode:create`, Envanteri
 * Güncelle `count:approve`. Burada yalnız kullanıcının yapamayacağı tür gösterilmiyor.
 * ============================================================================
 */

export type TransferKind = 'mal-kabul' | 'envanter'

const KINDS: { value: TransferKind; label: string; hint: string }[] = [
  {
    value: 'mal-kabul',
    label: 'Mal Kabul',
    hint: 'Ürünleri ekler ya da günceller; Gelen Miktar mevcut stoğa EKLENİR.',
  },
  {
    value: 'envanter',
    label: 'Envanteri Güncelle',
    hint: 'Stoğu dosyadaki miktara EŞİTLER (sayım); ürün bilgilerini de günceller.',
  },
]

export function TransferScreen({
  allowed,
  initialKind,
  receiptInfo,
  inventoryInfo,
  receiptActions,
  inventoryActions,
  fileBytesLimit,
  appendMaxRows,
}: {
  allowed: Record<TransferKind, boolean>
  initialKind: TransferKind | null
  receiptInfo: ReactNode
  inventoryInfo: ReactNode
  receiptActions: ImportActions<ImportRunPreview, ProductBegin>
  inventoryActions: ImportActions<InventoryRunPreview, InventoryBegin>
  fileBytesLimit: number
  appendMaxRows: number
}) {
  const [kind, setKind] = useState<TransferKind | null>(initialKind && allowed[initialKind] ? initialKind : null)
  const [locked, setLocked] = useState(false)
  const lock = () => setLocked(true)

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3 rounded-card border border-line bg-surface p-5 shadow-card">
        <legend className="px-1 font-semibold">İşlem türü</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.filter((k) => allowed[k.value]).map((k) => (
            <label
              key={k.value}
              className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-control border p-3 ${kind === k.value ? 'border-accent bg-surface-2' : 'border-line-control'} ${locked ? 'cursor-not-allowed opacity-70' : ''}`}
            >
              <input
                type="radio"
                name="tur"
                value={k.value}
                checked={kind === k.value}
                disabled={locked}
                onChange={() => setKind(k.value)}
                className="mt-1 h-5 w-5 shrink-0 accent-accent"
              />
              <span>
                <span className="block text-base font-medium">{k.label}</span>
                <span className="block text-sm text-ink-2">{k.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {locked ? (
          <p className="text-sm text-ink-2">
            Dosya yüklendi; işlem türü değiştirilemez. Başka bir tür için{' '}
            <a href="/urunler/aktar" className="underline">
              ekranı yeniden açın
            </a>
            .
          </p>
        ) : kind === null ? (
          <p role="status" className="text-sm text-ink-2">
            Dosya seçmeden önce işlem türünü seçin.
          </p>
        ) : null}
      </fieldset>

      {kind === 'mal-kabul' ? (
        <>
          {receiptInfo}
          <ImportWizard
            actions={receiptActions}
            fileBytesLimit={fileBytesLimit}
            appendMaxRows={appendMaxRows}
            onLock={lock}
          />
        </>
      ) : kind === 'envanter' ? (
        <>
          {inventoryInfo}
          <InventoryWizard
            actions={inventoryActions}
            fileBytesLimit={fileBytesLimit}
            appendMaxRows={appendMaxRows}
            onLock={lock}
          />
        </>
      ) : null}
    </div>
  )
}
