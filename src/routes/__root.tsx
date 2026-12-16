import type { ReactNode } from 'react'
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import css from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Signet' },
      {
        name: 'description',
        content: 'Save your signature, stamp, name and date once, drag them onto a PDF and download the signed copy.',
      },
    ],
    links: [
      { rel: 'stylesheet', href: css },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400;7..72,600;7..72,700&display=swap',
      },
    ],
  }),
  shellComponent: Shell,
  component: Outlet,
})

function Shell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <header className="bg-brand text-on">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-baseline gap-x-[22px] gap-y-1.5 px-4 pt-[18px] pb-4">
            <h1 className="text-[clamp(32px,5vw,44px)] leading-[1.05] font-bold">Signet</h1>
            <p className="opacity-90">Your signature, saved once and placed on any contract.</p>
            <ol className="flex basis-full flex-wrap gap-x-[18px] gap-y-1 text-sm opacity-85">
              <li><b>1</b> Save your signature, stamp and name</li>
              <li><b>2</b> Drag them onto the page</li>
              <li><b>3</b> Download the signed PDF</li>
            </ol>
          </div>
        </header>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
