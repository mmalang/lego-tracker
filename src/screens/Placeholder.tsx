export function Placeholder({ title, step, children }: { title: string; step: string; children?: React.ReactNode }) {
  return (
    <section>
      <h1 className="mb-4 text-2xl font-bold">{title}</h1>
      <div className="card text-zinc-500">
        <p>Coming in {step}.</p>
        {children}
      </div>
    </section>
  )
}
