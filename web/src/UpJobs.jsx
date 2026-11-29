// O aviso das ampliações em segundo plano (upjobs.js), no canto inferior direito para não tapar o trabalho: uma só
// ampliação é uma pastilha com a percentagem; várias (ex.: «Ampliar todas as usadas» do lote) ficam numa gaveta
// fechada com o resumo (feitas/total e o progresso), que se abre para ver carta a carta. Um erro abre a gaveta.
import { useEffect, useState } from 'react'
import { useUpJobs } from './upjobs.js'
import { tx } from './i18n.js'

const Job = ({ j }) => (
  <div className={j.err ? 'bad' : j.done ? 'ok' : ''} title={j.label}>
    {j.err ? `⚠ ${j.label}: ${j.err}` : j.done ? `✓ ${tx('Arte ampliada: {c}', { c: j.label })}`
      : <>⤢ {j.label} ×{j.scale} <b>{j.ep ? `${Math.round(j.f * 100)}%` : '…'}</b><i style={{ width: `${Math.round(j.f * 100)}%` }} /></>}
  </div>
)

export default function UpscaleJobs() {
  const jobs = useUpJobs(), [open, setOpen] = useState(false)
  const errs = jobs.filter(j => j.err).length
  useEffect(() => { if (errs) setOpen(true) }, [errs])
  if (!jobs.length) return null
  if (jobs.length === 1) return <div className="upjobs" role="status" aria-live="polite"><Job j={jobs[0]} /></div>
  const done = jobs.filter(j => j.done).length, pct = Math.round(((done + jobs.filter(j => !j.done && !j.err).reduce((s, j) => s + (j.f || 0), 0)) / jobs.length) * 100)
  return (
    <div className={`upjobs drawer ${open ? 'open' : ''}`} role="status" aria-live="polite">
      {open && <div className="upj-list">{jobs.map(j => <Job key={j.key} j={j} />)}</div>}
      <button type="button" className="upj-sum" onClick={() => setOpen(o => !o)} aria-expanded={open} title={open ? tx('Fechar a lista') : tx('Ver carta a carta')}>
        ⤢ {tx('Ampliações')} <b>{done}/{jobs.length}</b> · {pct}%{errs ? ` · ⚠ ${errs}` : ''} <span className="upj-chev">{open ? '▾' : '▴'}</span>
        <i style={{ width: `${pct}%` }} />
      </button>
    </div>
  )
}
