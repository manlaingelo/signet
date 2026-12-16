import type { ReactNode } from 'react'
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import css from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Signet · Гарын үсэг, тамга тавих' },
      {
        name: 'description',
        content: 'Гарын үсэг, тамга, нэр, огноогоо нэг удаа хадгалаад PDF, Word, зурган баримт дээр тавьж, гарын үсэгтэй PDF татаж аваарай.',
      },
    ],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  shellComponent: Shell,
  component: Outlet,
})

function Shell({ children }: { children: ReactNode }) {
  return (
    <html lang="mn">
      <head>
        <HeadContent />
      </head>
      <body>
        <header className="flex h-[52px] items-baseline gap-4 border-b border-line px-5 pt-3.5">
          <span className="font-serif text-[21px] leading-none font-bold tracking-[-0.01em]">Signet</span>
          <span className="truncate text-[13px] text-mut">Гарын үсэг, тамгаа нэг удаа хадгалаад, дурын гэрээн дээр тавина.</span>
        </header>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
