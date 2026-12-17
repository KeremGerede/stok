import { actorCan, archiveDepot, createDepot, listManagedDepots, renameDepot, restoreDepot } from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Alert, Notice, SubmitButton, TextField } from '@/components/field'
import { formatDate } from '@/lib/format'
import { type FormParams, errorQuery, messageFrom, text } from '@/server/form'
import { currentActor } from '@/server/session'

/**
 * ============================================================================
 * T226 — DEPOLAR
 *
 * Depo bugüne kadar yalnız dosyadaki Ambar hücresinden açılıyordu; yanlış
 * yazılmış bir hücre kalıcı bir depo bırakıyordu. Bu ekran depoyu elle açar,
 * yeniden adlandırır, arşivler ve yeniden etkinleştirir.
 *
 * SİLME YOK, ARŞİV VAR. Geçmiş hareketler depoya bağlı; silinseydi "bu mal
 * hangi depoya girmişti" sorusu cevapsız kalırdı.
 *
 * KURALLAR SUNUCUDA (`depot-management.ts`, yazma kapısı `movements.ts`):
 * stoklu depo ve son aktif depo arşivlenemez, ad arşivliler dahil tekildir.
 * Buradaki kapalı düğmeler görgü kuralı; sayfa açıldıktan sonra durum
 * değişmişse sunucu reddeder ve nedeni yazar.
 *
 * TOPLAM STOK YOK, ÜRÜN ÇEŞİDİ VAR. Depodaki ürünler farklı birimlerde (adet,
 * kilogram, metre); tek bir toplam anlamsız bir sayı olurdu.
 * ============================================================================
 */

interface DepotParams extends FormParams {
  eklendi?: string
  guncellendi?: string
  arsivlendi?: string
  etkin?: string
}

const BUTTON =
  'h-11 rounded-control border border-line-control bg-surface px-4 text-sm hover:bg-surface-2 disabled:opacity-40'

type Owner = NonNullable<Awaited<ReturnType<typeof currentActor>>>

/**
 * Bir depo eylemini çalıştırır; sonuç adres çubuğunda taşınıyor (JavaScript'siz
 * de çalışır). Modül düzeyinde: sayfanın içinde tanımlansaydı sunucu eylemleri
 * onu kapanışta taşımak zorunda kalırdı ve işlev serileştirilemez.
 */
async function run(done: string, work: (owner: Owner) => Promise<unknown>): Promise<never> {
  const owner = await currentActor()
  if (!owner) redirect('/giris')
  // Yönlendirme `try` DIŞINDA: `redirect()` akış kontrolü için fırlatıyor,
  // içeride kalsaydı başarı kendi catch'ine düşerdi.
  let target: string
  try {
    await work(owner)
    target = `/depolar?${done}=1`
  } catch (err) {
    target = `/depolar?${errorQuery(err)}`
  }
  redirect(target)
}

export default async function DepotsPage({ searchParams }: { searchParams: Promise<DepotParams> }) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')
  if (!actorCan(actor, 'depot:manage')) redirect('/panel')

  const params = await searchParams
  const message = messageFrom(params)
  const depots = await listManagedDepots(actor, { db: appDb() })
  const active = depots.filter((d) => d.archivedAt === null)
  const archived = depots.filter((d) => d.archivedAt !== null)

  async function addDepot(form: FormData) {
    'use server'
    await run('eklendi', (owner) => createDepot(owner, { name: text(form, 'ad') }, { db: appDb() }))
  }

  async function rename(form: FormData) {
    'use server'
    await run('guncellendi', (owner) =>
      renameDepot(owner, text(form, 'depotId'), { name: text(form, 'ad') }, { db: appDb() }),
    )
  }

  async function archive(form: FormData) {
    'use server'
    await run('arsivlendi', (owner) => archiveDepot(owner, text(form, 'depotId'), { db: appDb() }))
  }

  async function restore(form: FormData) {
    'use server'
    await run('etkin', (owner) => restoreDepot(owner, text(form, 'depotId'), { db: appDb() }))
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-semibold">Depolar</h1>
        <Link href="/stok" className="text-sm text-ink-2 underline">
          Stok tablosuna dön
        </Link>
      </div>

      <div className="mb-4 space-y-3">
        {message ? <Alert>{message}</Alert> : null}
        {params.eklendi ? <Notice>Depo açıldı.</Notice> : null}
        {params.guncellendi ? <Notice>Depo adı değiştirildi.</Notice> : null}
        {params.arsivlendi ? <Notice>Depo arşivlendi. Geçmiş hareketleri yerinde duruyor.</Notice> : null}
        {params.etkin ? <Notice>Depo yeniden etkinleştirildi.</Notice> : null}
      </div>

      <section aria-label="Aktif depolar" className="mb-6 rounded-card border border-line bg-surface shadow-card">
        <h2 className="border-b border-line px-4 py-3 font-semibold">Aktif depolar ({active.length})</h2>
        {active.length === 0 ? (
          <p className="px-4 py-4 text-sm text-ink-2">
            Henüz depo yok. Bu işletmede stok tek bir toplam olarak tutuluyor.
          </p>
        ) : (
          <ul>
            {active.map((depot) => {
              const blocked =
                depot.stockedProducts > 0
                  ? 'Stoğu olan depo arşivlenemez. Önce stoğu başka bir depoya aktarın ya da sayımla sıfırlayın.'
                  : active.length === 1
                    ? 'Son aktif depo arşivlenemez.'
                    : null
              return (
                <li key={depot.id} data-depot={depot.name} className="border-t border-line px-4 py-3 first:border-t-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-medium">{depot.name}</span>
                    <span className="text-sm text-ink-2">
                      {depot.stockedProducts === 0
                        ? 'Stoklu ürün yok'
                        : `${depot.stockedProducts.toLocaleString('tr-TR')} ürün çeşidinde stok var`}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <form action={rename} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="depotId" value={depot.id} />
                      <label className="text-sm">
                        <span className="block text-ink-2">Yeni ad</span>
                        <input
                          name="ad"
                          type="text"
                          required
                          maxLength={100}
                          defaultValue={depot.name}
                          aria-label={`${depot.name} deposunun yeni adı`}
                          className="mt-1 h-11 w-56 max-w-full rounded-control border border-line-control bg-surface px-2"
                        />
                      </label>
                      <button type="submit" className={BUTTON}>
                        Yeniden adlandır
                      </button>
                    </form>

                    {blocked ? (
                      <p className="basis-full text-sm text-ink-2">{blocked}</p>
                    ) : (
                      // Onay JavaScript'siz: düğme ancak açıklama açılınca görünüyor.
                      <details className="basis-full sm:basis-auto">
                        <summary className={`${BUTTON} inline-flex cursor-pointer items-center`}>Arşivle</summary>
                        <form action={archive} className="mt-2 space-y-2 rounded-control border border-line p-3 text-sm">
                          <input type="hidden" name="depotId" value={depot.id} />
                          <p>
                            <span className="font-medium">{depot.name}</span> arşivlenecek. Depo seçim listelerinden
                            kalkar ve bu depoya yeni stok hareketi yazılamaz. Geçmiş hareketler silinmez; depoyu
                            istediğiniz zaman yeniden etkinleştirebilirsiniz.
                          </p>
                          <button
                            type="submit"
                            className="h-11 rounded-control border border-crit bg-surface px-4 text-sm text-crit hover:bg-crit-soft"
                          >
                            Evet, arşivle
                          </button>
                        </form>
                      </details>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <form action={addDepot} className="mb-6 max-w-2xl space-y-5 rounded-card border border-line bg-surface p-5 shadow-card">
        <h2 className="font-semibold">Yeni depo</h2>
        <TextField
          name="ad"
          label="Depo adı"
          required
          hint="En fazla 100 karakter. Aynı ad, büyük/küçük harf ya da boşluk farkıyla ikinci kez kullanılamaz."
        />
        {depots.length === 0 ? (
          <p className="rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
            İlk depoyu açtığınızda stok hareketleri depoya yazılmaya başlar. Mevcut stok hiçbir depoya atanmamış
            sayılır ve ürünlerde &quot;Depoya atama bekliyor&quot; uyarısı görünür; her ürünün stoğunu ürün
            sayfasından depoya atarsınız.
          </p>
        ) : null}
        <SubmitButton>Depoyu aç</SubmitButton>
      </form>

      {archived.length > 0 ? (
        <section aria-label="Arşivlenen depolar" className="rounded-card border border-line bg-surface shadow-card">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Arşivlenen depolar ({archived.length})</h2>
          <ul>
            {archived.map((depot) => (
              <li
                key={depot.id}
                data-depot={depot.name}
                className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 first:border-t-0"
              >
                <span className="font-medium text-ink-2">{depot.name}</span>
                <span className="text-sm text-ink-2">Arşivlendi: {formatDate(depot.archivedAt!)}</span>
                <form action={restore} className="ml-auto">
                  <input type="hidden" name="depotId" value={depot.id} />
                  <button type="submit" className={BUTTON}>
                    Yeniden etkinleştir
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}
