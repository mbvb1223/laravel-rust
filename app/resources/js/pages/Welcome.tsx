import { Link } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';

import laravel from '../../images/laravel.svg';
import sky from '../../images/sky.webp';

interface Props {
    laravelVersion: string;
}

const docs = 'https://laravel.com/rust/docs';

const routes = [
    { href: '/hello/Khiên', note: 'Hello page' },
    { href: '/posts', note: 'list posts' },
    { href: '/posts/create', note: 'new post (login required)' },
    { href: '/login', note: 'log in' },
];

export default function Welcome({ laravelVersion }: Props) {
    return (
        <>
            <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-white text-[#706f6c]">
                <Terrain />

                <main className="relative space-y-6 rounded-lg bg-white/80 px-8 py-6 text-[#1b1b18] shadow-sm">
                    <h1 className="text-2xl font-medium">Hello, Khiên</h1>
                    <ul className="space-y-2 text-sm">
                        {routes.map(({ href, note }) => (
                            <li key={href}>
                                <Link href={href} className="font-mono underline">
                                    {href}
                                </Link>
                                <span className="text-[#706f6c]"> — {note}</span>
                            </li>
                        ))}
                        <li>
                            {/* Not an Inertia page, so a full page load. */}
                            <a href="/up" className="font-mono underline">
                                /up
                            </a>
                            <span className="text-[#706f6c]"> — health check</span>
                        </li>
                    </ul>
                </main>

                <footer className="absolute inset-x-0 bottom-6 flex items-center justify-center gap-4">
                    <img
                        src={laravel}
                        alt="Laravel"
                        title={`Laravel for Rust v${laravelVersion}`}
                        className="h-6 w-auto opacity-65"
                    />
                    <a
                        href={docs}
                        target="_blank"
                        className="font-medium text-zinc-450 underline decoration-zinc-500/30 underline-offset-4 transition hover:decoration-zinc-500 text-[11px]"
                    >
                        Documentation
                    </a>
                </footer>
            </div>
        </>
    );
}

/** Draws the WebGPU terrain, keeping the sky image for browsers without WebGPU. */
function Terrain() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [rendering, setRendering] = useState(false);

    useEffect(() => {
        let stop: (() => void) | undefined;
        let cancelled = false;

        import('../welcome/terrain')
            .then(({ renderTerrain }) => renderTerrain(canvas.current!))
            .then((dispose) => {
                if (cancelled) return dispose();
                stop = dispose;
                setRendering(true);
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
            stop?.();
        };
    }, []);

    return (
        <>
            {!rendering && (
                <div
                    className="absolute inset-0 bg-cover bg-top bg-no-repeat opacity-20"
                    style={{ backgroundImage: `url(${sky})` }}
                />
            )}
            <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
        </>
    );
}
