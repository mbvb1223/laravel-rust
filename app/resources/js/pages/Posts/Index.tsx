import { Link } from '@inertiajs/react';

interface Post {
    id: number;
    title: string;
    body: string;
}

interface Props {
    posts: Post[];
}

export default function Index({ posts }: Props) {
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <div className="flex items-center justify-between">
                <h1 className="text-2xl font-medium">Posts</h1>
                <Link href="/posts/create" className="underline">
                    New post
                </Link>
            </div>
            {posts.map((post) => (
                <article key={post.id}>
                    <h2 className="text-lg font-medium">{post.title}</h2>
                    <p className="text-[#706f6c]">{post.body}</p>
                </article>
            ))}
        </main>
    );
}
