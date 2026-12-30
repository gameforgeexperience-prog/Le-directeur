import { useState } from 'react'

export default function App() {
  const [pseudo, setPseudo] = useState('')
  const [showNext, setShowNext] = useState(false)

  return (
    <main className="min-h-screen bg-[#111] px-5 py-8 text-white">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-md flex-col">
        <header className="flex items-center justify-between border-b border-white/10 pb-4">
          <span className="text-xs font-semibold uppercase tracking-[0.28em] text-white/50">Jeu de soirée</span>
          <span className="rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-widest text-white/50">Prototype</span>
        </header>

        <section className="flex flex-1 flex-col justify-center py-12">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-amber-400">Le jeu commence ici</p>
          <h1 className="text-5xl font-black leading-[0.95] tracking-tight sm:text-6xl">
            LE<br />DIRECTEUR<span className="text-amber-400">.</span>
          </h1>
          <p className="mt-5 max-w-xs text-sm leading-6 text-white/55">
            Un joueur tire les ficelles. Les autres essaient de le démasquer.
          </p>

          <div className="mt-10">
            <label htmlFor="pseudo" className="mb-2 block text-xs font-semibold uppercase tracking-widest text-white/50">Ton pseudo</label>
            <input
              id="pseudo"
              value={pseudo}
              onChange={(event) => setPseudo(event.target.value)}
              placeholder="Ex. Max"
              maxLength={18}
              className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-4 text-base outline-none transition focus:border-amber-400"
            />
            <button
              onClick={() => setShowNext(true)}
              disabled={!pseudo.trim()}
              className="mt-3 w-full rounded-xl bg-amber-400 px-5 py-4 text-sm font-black uppercase tracking-widest text-black transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-30"
            >
              Créer ou rejoindre une partie
            </button>
          </div>
        </section>

        <footer className="flex items-center justify-between border-t border-white/10 pt-4 text-[10px] uppercase tracking-widest text-white/30">
          <span>5 à 8 joueurs</span>
          <span>Fondations v0.1</span>
        </footer>
      </div>

      {showNext && (
        <div className="fixed inset-0 grid place-items-center bg-black/80 p-5">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#1b1b1b] p-6">
            <p className="text-xs uppercase tracking-widest text-amber-400">Étape suivante</p>
            <h2 className="mt-2 text-2xl font-bold">Bienvenue, {pseudo.trim()}.</h2>
            <p className="mt-3 text-sm leading-6 text-white/60">
              Le salon multijoueur et la synchronisation Supabase seront branchés dans la prochaine étape.
            </p>
            <button onClick={() => setShowNext(false)} className="mt-6 w-full rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold">Retour</button>
          </div>
        </div>
      )}
    </main>
  )
}