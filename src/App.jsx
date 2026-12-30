import { useState } from 'react'

export default function App() {
  const [pseudo, setPseudo] = useState('')
  const [showNext, setShowNext] = useState(false)

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#101114] px-5 py-5 text-white sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full border border-amber-300/10" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full border border-amber-300/10" />
      <div aria-hidden="true" className="pointer-events-none absolute -left-36 bottom-10 h-72 w-72 rounded-full bg-amber-400/[0.04] blur-3xl" />

      <div className="relative mx-auto flex min-h-[calc(100svh-2.5rem)] w-full max-w-md flex-col">
        <header className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="grid h-8 w-8 place-items-center rounded-lg border border-amber-300/30 bg-amber-300/10 text-sm font-black text-amber-300">D.</div>
            <span className="text-[11px] font-bold uppercase tracking-[0.24em] text-white/70">Jeu de soirée</span>
          </div>
          <span className="rounded-full border border-white/10 px-3 py-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/35">Version test</span>
        </header>

        <section className="flex flex-1 flex-col justify-center py-10">
          <div className="mb-7 flex items-center gap-3">
            <span className="h-px w-8 bg-amber-300/70" />
            <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-amber-300">Saurez-vous le démasquer ?</p>
          </div>

          <h1 className="text-[clamp(3.5rem,15vw,5.3rem)] font-black leading-[0.82] tracking-[-0.075em]">
            LE<br />DIRECTEUR<span className="text-amber-300">.</span>
          </h1>
          <p className="mt-7 max-w-[19rem] text-[15px] leading-7 text-white/55">
            Un joueur dirige la partie en secret. Les autres doivent suivre le jeu… et découvrir qui tire les ficelles.
          </p>

          <div className="mt-8 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-3">
              <p className="text-xl font-black text-amber-300">5–8</p>
              <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-white/40">Joueurs</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-3">
              <p className="text-xl font-black text-amber-300">1</p>
              <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-white/40">Directeur</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-3">
              <p className="text-xl font-black text-amber-300">?</p>
              <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-white/40">Mystère</p>
            </div>
          </div>

          <div className="mt-9">
            <label htmlFor="pseudo" className="mb-2.5 block text-[10px] font-bold uppercase tracking-[0.2em] text-white/45">Choisis ton pseudo</label>
            <input
              id="pseudo"
              value={pseudo}
              onChange={(event) => setPseudo(event.target.value)}
              placeholder="Comment on t'appelle ?"
              maxLength={18}
              autoComplete="nickname"
              className="w-full rounded-xl border border-white/12 bg-[#1a1b20] px-4 py-[17px] text-base text-white outline-none transition placeholder:text-white/25 focus:border-amber-300/70 focus:ring-2 focus:ring-amber-300/10"
            />
            <button
              onClick={() => setShowNext(true)}
              disabled={!pseudo.trim()}
              className="mt-3 flex w-full items-center justify-center gap-3 rounded-xl bg-amber-300 px-5 py-[17px] text-[11px] font-black uppercase tracking-[0.16em] text-[#17130a] shadow-[0_8px_30px_rgba(251,191,36,0.12)] transition hover:bg-amber-200 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-30"
            >
              Entrer dans le jeu
              <span aria-hidden="true" className="text-base">↗</span>
            </button>
            <p className="mt-3 text-center text-[10px] leading-5 text-white/30">Prépare ton meilleur poker face.</p>
          </div>
        </section>

        <footer className="flex items-center justify-between border-t border-white/10 pt-4 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/30">
          <span>Le bluff est un art.</span>
          <span>Le Directeur · v0.2</span>
        </footer>
      </div>

      {showNext && (
        <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="fixed inset-0 z-10 grid place-items-center bg-black/75 p-5 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#1a1b20] p-6 shadow-2xl">
            <div className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-amber-300/10 text-lg text-amber-300">✦</div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">On y est presque</p>
            <h2 id="welcome-title" className="mt-2 text-2xl font-black tracking-tight">Bienvenue, {pseudo.trim()}.</h2>
            <p className="mt-3 text-sm leading-6 text-white/55">
              L’écran d’accueil est prêt. La création de salon et les parties en direct sont encore en cours de construction.
            </p>
            <button onClick={() => setShowNext(false)} className="mt-6 w-full rounded-xl border border-white/15 px-4 py-3 text-[11px] font-bold uppercase tracking-[0.16em] transition hover:bg-white/[0.06]">Retour à l’accueil</button>
          </div>
        </div>
      )}
    </main>
  )
}
