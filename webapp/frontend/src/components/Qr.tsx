import qrcode from 'qrcode-generator'

/** Black on white with the 4-module quiet zone the standard asks for. */
export default function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`
  return (
    <svg viewBox={`0 0 ${n + 8} ${n + 8}`} shapeRendering="crispEdges" aria-hidden="true">
      <rect width={n + 8} height={n + 8} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  )
}
